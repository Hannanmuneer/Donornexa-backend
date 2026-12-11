
const mongoose = require("mongoose");

const RequestMatch = require("../models/RequestMatch");
const BloodRequest = require("../models/BloodRequest");
const Donor = require("../models/Donor");
const User = require("../models/User");
const Hospital = require("../models/Hospital");
const City = require("../models/City");
const Settings = require("../models/Settings");

const createNotification = require("../utils/notificationHelper");
const createAuditLog = require("../utils/auditLogHelper");

const {
  checkDonorEligibility
} = require("../utils/donorEligibility");

const {
  getCompatibleDonorGroups,
  getCompatibleRecipientGroups
} = require("../utils/bloodCompatibility");

const DEFAULT_COOLDOWN_DAYS = 90;
const DEFAULT_TOP_N = 10;
const MAX_DONATION_SCORE_DAYS = 180;
const CRITICAL_POOL_MULTIPLIER = 2;

const ACTIVE_REQUEST_STATUSES = [
  "open",
  "partially_fulfilled"
];


// AUDIT HELPER

const recordAudit = async auditData => {
  try {
    await createAuditLog(auditData);
    return true;
  } catch (error) {
    console.error(
      "Request Match Audit Logging Failed:",
      error.message
    );

    return false;
  }
};


// NUMERIC SETTINGS HELPER

const getNumericSetting = async (
  key,
  fallback,
  min,
  max
) => {
  const setting = await Settings.findOne({ key });

  const value = Number(setting?.value ?? fallback);

  if (
    !Number.isInteger(value) ||
    value < min ||
    value > max
  ) {
    return fallback;
  }

  return value;
};


// RANKING HELPER

const calculateDonorScore = (
  donor,
  responseStats,
  exactGroupMatch
) => {
  const exactGroupBonus = exactGroupMatch ? 40 : 0;
  const sameCityBonus = donor.sameCity ? 30 : 0;

  let daysSinceLastDonation = 0;

  if (donor.lastDonationDate) {
    const lastDonationTime = new Date(
      donor.lastDonationDate
    ).getTime();

    if (Number.isFinite(lastDonationTime)) {
      daysSinceLastDonation = Math.max(
        0,
        Math.floor(
          (Date.now() - lastDonationTime) /
            (1000 * 60 * 60 * 24)
        )
      );
    }
  }

  const cappedDays = Math.min(
    daysSinceLastDonation,
    MAX_DONATION_SCORE_DAYS
  );

  const donationDaysScore =
    (cappedDays / MAX_DONATION_SCORE_DAYS) * 20;

  const stats = responseStats.get(String(donor._id)) || {
    total: 0,
    responded: 0
  };

  const responseRate =
    stats.total > 0
      ? stats.responded / stats.total
      : 0;

  const responseRateScore = responseRate * 10;

  const totalScore = Math.round(
    exactGroupBonus +
      sameCityBonus +
      donationDaysScore +
      responseRateScore
  );

  return {
    score: Math.min(100, totalScore),

    breakdown: {
      exactGroupBonus,
      sameCityBonus,

      donationDaysScore: Number(
        donationDaysScore.toFixed(2)
      ),

      responseRateScore: Number(
        responseRateScore.toFixed(2)
      ),

      responseRate: Number(
        (responseRate * 100).toFixed(2)
      ),

      daysSinceLastDonation
    }
  };
};


// CHECK REQUEST ACTIVE STATUS

const isRequestActive = async requestId => {
  const request = await BloodRequest.findOne({
    _id: requestId,
    status: {
      $in: ACTIVE_REQUEST_STATUSES
    },
    requiredBy: {
      $gt: new Date()
    }
  }).select("_id");

  return Boolean(request);
};


// NO DONORS RESPONSE

const sendNoDonorsResponse = (
  res,
  {
    preliminaryDonors = 0,
    eligibilityExcludedDonors = 0,
    alreadyMatchedDonors = 0,
    cooldownDays,
    topN,
    isCritical,
    compatibleBloodGroups
  }
) => {
  return res.status(200).json({
    success: true,
    message: "No eligible donors found for this request",

    totalCandidateDonors: 0,
    preliminaryDonors,
    eligibilityExcludedDonors,
    alreadyMatchedDonors,

    selectedDonors: 0,
    createdCount: 0,
    notificationCount: 0,
    notificationFailures: 0,
    auditLogFailures: 0,

    rankedResults: [],
    compatibleBloodGroups,

    appliedCooldownDays: cooldownDays,
    configuredTopN: topN,

    effectiveNotificationLimit: isCritical
      ? topN * CRITICAL_POOL_MULTIPLIER
      : topN,

    criticalPoolWidened: isCritical,

    eligibilityNotice:
      "These are preliminary software filters only. Final donor suitability must be verified by qualified blood-bank staff."
  });
};


// CREATE MATCHES FOR A BLOOD REQUEST

const createRequestMatches = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.requestId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid blood request ID"
      });
    }

    const hospital = await Hospital.findOne({
      userId: req.user._id
    });

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found"
      });
    }

    if (hospital.verificationStatus !== "approved") {
      return res.status(403).json({
        success: false,
        message: "Only approved hospitals can generate matches"
      });
    }

    const bloodRequest = await BloodRequest.findOne({
      _id: req.params.requestId,
      hospitalId: hospital._id
    });

    if (!bloodRequest) {
      return res.status(404).json({
        success: false,
        message: "Blood request not found"
      });
    }

    if (
      !ACTIVE_REQUEST_STATUSES.includes(
        bloodRequest.status
      ) ||
      bloodRequest.requiredBy <= new Date()
    ) {
      return res.status(400).json({
        success: false,
        message: "This blood request is not active"
      });
    }

    const cooldownDays = await getNumericSetting(
      "donationCooldownDays",
      DEFAULT_COOLDOWN_DAYS,
      1,
      365
    );

    const topN = await getNumericSetting(
      "topNotificationCount",
      DEFAULT_TOP_N,
      1,
      100
    );

    const isCritical =
      bloodRequest.urgency === "Critical";

    const compatibleBloodGroups =
      getCompatibleDonorGroups(bloodRequest.bloodGroup);

    if (
      !Array.isArray(compatibleBloodGroups) ||
      compatibleBloodGroups.length === 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid blood group compatibility configuration"
      });
    }

    const hospitalCity = await City.findById(
      hospital.city
    );

    if (!hospitalCity) {
      return res.status(404).json({
        success: false,
        message: "Hospital city not found"
      });
    }

    // Normal and Urgent requests use same-city donors.
    // Critical requests expand the preliminary search
    // to active cities in the same province.

    let cityIds = [hospital.city];

    if (isCritical) {
      const provinceCities = await City.find({
        province: hospitalCity.province,
        isActive: true
      }).select("_id");

      cityIds = provinceCities.map(city => city._id);
    }

    const cooldownDate = new Date();

    cooldownDate.setDate(
      cooldownDate.getDate() - cooldownDays
    );

    // Preliminary software filters only.
    const preliminaryDonors = await Donor.find({
      bloodGroup: {
        $in: compatibleBloodGroups
      },

      city: {
        $in: cityIds
      },

      availability: true,

      $or: [
        {
          lastDonationDate: null
        },
        {
          lastDonationDate: {
            $exists: false
          }
        },
        {
          lastDonationDate: {
            $lte: cooldownDate
          }
        }
      ]
    }).lean();

    if (preliminaryDonors.length === 0) {
      return sendNoDonorsResponse(res, {
        cooldownDays,
        topN,
        isCritical,
        compatibleBloodGroups
      });
    }

    // Only active donor accounts are considered.

    const donorUsers = await User.find({
      _id: {
        $in: preliminaryDonors.map(
          donor => donor.userId
        )
      },

      role: "donor",
      status: "active"
    })
      .select("_id role status")
      .lean();

    const donorUsersMap = new Map(
      donorUsers.map(user => [
        String(user._id),
        user
      ])
    );

    // Apply preliminary donor eligibility filters.

    const eligibleDonors = [];

    let eligibilityExcludedDonors = 0;

    for (const donor of preliminaryDonors) {
      const donorUser = donorUsersMap.get(
        String(donor.userId)
      );

      const eligibility = checkDonorEligibility({
        donor,
        user: donorUser,
        cooldownDays
      });

      if (!eligibility.eligible) {
        eligibilityExcludedDonors++;
        continue;
      }

      eligibleDonors.push(donor);
    }

    if (eligibleDonors.length === 0) {
      return sendNoDonorsResponse(res, {
        preliminaryDonors: preliminaryDonors.length,
        eligibilityExcludedDonors,
        cooldownDays,
        topN,
        isCritical,
        compatibleBloodGroups
      });
    }

    // Calculate response statistics.
    // Cancelled matches are excluded because the donor
    // did not receive a normal opportunity to respond.

    const responseRecords = await RequestMatch.aggregate([
      {
        $match: {
          donorId: {
            $in: eligibleDonors.map(
              donor => donor._id
            )
          },

          status: {
            $ne: "cancelled"
          }
        }
      },

      {
        $group: {
          _id: "$donorId",

          total: {
            $sum: 1
          },

          responded: {
            $sum: {
              $cond: [
                {
                  $in: [
                    "$status",
                    [
                      "accepted",
                      "declined",
                      "donated"
                    ]
                  ]
                },
                1,
                0
              ]
            }
          }
        }
      }
    ]);

    const responseStats = new Map(
      responseRecords.map(record => [
        String(record._id),
        {
          total: record.total,
          responded: record.responded
        }
      ])
    );

    // Calculate donor ranking.

    const rankedDonors = eligibleDonors.map(donor => {
      const exactGroupMatch =
        donor.bloodGroup === bloodRequest.bloodGroup;

      const ranking = calculateDonorScore(
        {
          ...donor,

          sameCity:
            String(donor.city) ===
            String(hospital.city)
        },

        responseStats,
        exactGroupMatch
      );

      return {
        donor,
        ranking
      };
    });

    // Sort by score, response rate and donation date.

    rankedDonors.sort((a, b) => {
      if (b.ranking.score !== a.ranking.score) {
        return b.ranking.score - a.ranking.score;
      }

      if (
        b.ranking.breakdown.responseRate !==
        a.ranking.breakdown.responseRate
      ) {
        return (
          b.ranking.breakdown.responseRate -
          a.ranking.breakdown.responseRate
        );
      }

      return (
        b.ranking.breakdown.daysSinceLastDonation -
        a.ranking.breakdown.daysSinceLastDonation
      );
    });

    // Prevent duplicate matches.

    const existingMatches = await RequestMatch.find({
      requestId: bloodRequest._id,

      donorId: {
        $in: rankedDonors.map(
          item => item.donor._id
        )
      }
    }).select("donorId");

    const existingDonorIds = new Set(
      existingMatches.map(match =>
        String(match.donorId)
      )
    );

    const newRankedDonors = rankedDonors.filter(
      item =>
        !existingDonorIds.has(
          String(item.donor._id)
        )
    );

    const effectiveNotificationLimit = isCritical
      ? topN * CRITICAL_POOL_MULTIPLIER
      : topN;

    const selectedDonors = newRankedDonors
      .slice(0, effectiveNotificationLimit)
      .map((item, index) => ({
        ...item,
        rank: index + 1
      }));

    let createdCount = 0;
    let notificationCount = 0;
    let notificationFailures = 0;
    let auditLogFailures = 0;

    const rankedResults = [];

    // Create matches and notifications.

    for (const item of selectedDonors) {
      const {
        donor,
        ranking,
        rank
      } = item;

      // Stop processing if the request has expired
      // or has been cancelled during matching.

      const requestStillActive = await isRequestActive(
        bloodRequest._id
      );

      if (!requestStillActive) {
        break;
      }

      let match;

      try {
        match = await RequestMatch.create({
          requestId: bloodRequest._id,
          donorId: donor._id,

          matchScore: ranking.score,
          rank,

          rankingBreakdown: ranking.breakdown,

          notificationStatus: "pending",
          status: "notified"
        });

      } catch (error) {
        if (error.code === 11000) {
          continue;
        }

        throw error;
      }

      createdCount++;

      const auditCreated = await recordAudit({
        userId: req.user._id,
        action: "MATCH_CREATED",
        entityType: "RequestMatch",
        entityId: match._id,

        oldValue: null,

        newValue: {
          requestId: String(bloodRequest._id),
          donorId: String(donor._id),
          status: "notified",
          matchScore: ranking.score,
          rank
        },

        ipAddress: req.ip || ""
      });

      if (!auditCreated) {
        auditLogFailures++;
      }

      // Recheck before sending the notification.
      // If the request was cancelled after match creation,
      // mark this match cancelled instead.

      const activeBeforeNotification =
        await isRequestActive(bloodRequest._id);

      if (!activeBeforeNotification) {
        await RequestMatch.updateOne(
          {
            _id: match._id,
            status: "notified"
          },
          {
            $set: {
              status: "cancelled",
              respondedAt: new Date()
            }
          }
        );

        rankedResults.push({
          rank,
          matchScore: ranking.score,
          notificationStatus: "not_sent",
          matchStatus: "cancelled"
        });

        continue;
      }

      let notificationStatus = "sent";

      try {
        await createNotification({
          userId: donor.userId,
          requestId: bloodRequest._id,
          matchId: match._id,

          type: "match_found",
          title: "New Blood Request Match",

          message:
            `A new ${bloodRequest.bloodGroup} blood request is available. Please review the request details.`
        });

        notificationCount++;

      } catch (notificationError) {
        notificationStatus = "failed";
        notificationFailures++;

        console.error(
          "Match Notification Failed:",
          notificationError.message
        );
      }

      await RequestMatch.updateOne(
        {
          _id: match._id
        },
        {
          $set: {
            notificationStatus
          }
        }
      );

      rankedResults.push({
        rank,
        matchScore: ranking.score,
        rankingBreakdown: ranking.breakdown,
        notificationStatus,
        auditLogCreated: auditCreated
      });
    }

    return res.status(201).json({
      success: true,

      message: "Ranked request matching completed",

      totalCandidateDonors: eligibleDonors.length,
      preliminaryDonors: preliminaryDonors.length,
      eligibilityExcludedDonors,

      alreadyMatchedDonors: existingDonorIds.size,
      selectedDonors: selectedDonors.length,

      createdCount,
      notificationCount,
      notificationFailures,
      auditLogFailures,

      rankedResults,

      compatibleBloodGroups,

      appliedCooldownDays: cooldownDays,
      configuredTopN: topN,
      effectiveNotificationLimit,

      criticalPoolWidened: isCritical,

      rankingWeights: {
        exactGroupBonus: 40,
        sameCityBonus: 30,
        donationDaysMaximum: 20,
        responseRateMaximum: 10,
        donationDaysCap: MAX_DONATION_SCORE_DAYS
      },

      rankingPurpose:
        "Administrative notification priority only; not a medical suitability decision.",

      eligibilityNotice:
        "Age, weight, availability and donation cooldown are preliminary software filters. Qualified blood-bank staff must verify donor suitability and compatibility."
    });

  } catch (error) {
    console.error(
      "Create Request Matches Error:",
      error
    );

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode
        ? error.message
        : "Unable to create request matches"
    });
  }
};


// GET MATCHES FOR LOGGED-IN DONOR

const getMyMatches = async (req, res) => {
  try {
    const donor = await Donor.findOne({
      userId: req.user._id
    });

    if (!donor) {
      return res.status(404).json({
        success: false,
        message: "Donor profile not found"
      });
    }

    const matches = await RequestMatch.find({
      donorId: donor._id
    })
      .select(
        "-rank -rankingBreakdown -notificationStatus -matchScore"
      )
      .populate({
        path: "requestId",

        populate: {
          path: "hospitalId",
          select: "hospitalName city address phone"
        }
      })
      .sort({
        createdAt: -1
      })
      .lean();

        // Hospital address and phone are shown only on accepted/donated matches.
    // Each match gets its own copy, because lean() shares one hospital object
    // between all matches of the same hospital.
    for (const match of matches) {
      if (!match.requestId?.hospitalId) continue;

      const hospitalInfo = { ...match.requestId.hospitalId };

      if (!["accepted", "donated"].includes(match.status)) {
        delete hospitalInfo.address;
        delete hospitalInfo.phone;
      }

      match.requestId = { ...match.requestId, hospitalId: hospitalInfo };
    }

    return res.status(200).json({
      success: true,
      count: matches.length,
      matches
    });

  } catch (error) {
    console.error(
      "Get Donor Matches Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Unable to fetch donor matches"
    });
  }
};


// DONOR ACCEPTS OR DECLINES A MATCH

const respondToMatch = async (req, res) => {
  let session;

  try {
    const {
      status: bodyStatus,
      response: bodyResponse,
      declineReason
    } = req.body || {};

    const status = bodyStatus || bodyResponse;
    const { matchId } = req.params;

    if (!mongoose.isValidObjectId(matchId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid match ID"
      });
    }

    if (
      !["accepted", "declined"].includes(status)
    ) {
      return res.status(400).json({
        success: false,
        message: "Response must be accepted or declined"
      });
    }

    if (
      status === "declined" &&
      declineReason !== undefined &&
      (
        typeof declineReason !== "string" ||
        declineReason.length > 500
      )
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Decline reason must be a string of maximum 500 characters"
      });
    }

    const donor = await Donor.findOne({
      userId: req.user._id
    });

    if (!donor) {
      return res.status(404).json({
        success: false,
        message: "Donor profile not found"
      });
    }

    // A donor must still be eligible at the moment of accepting.
    if (status === "accepted") {
      const cooldownDays = await getNumericSetting(
        "donationCooldownDays",
        DEFAULT_COOLDOWN_DAYS,
        1,
        365
      );

      const eligibility = checkDonorEligibility({
        donor: donor.toObject(),
        user: req.user,
        cooldownDays
      });

      if (!eligibility.eligible) {
        return res.status(403).json({
          success: false,
          message: "You are not eligible to accept this request right now",
          reasons: eligibility.reasons
        });
      }
    }

    session = await mongoose.startSession();

    let updatedMatch;
    let previousMatchState;

    await session.withTransaction(async () => {
      const match = await RequestMatch.findOne({
        _id: matchId,
        donorId: donor._id
      }).session(session);

      if (!match) {
        const error = new Error("Match not found");
        error.statusCode = 404;
        throw error;
      }

      // Only a notified match can receive a response.
      // Cancelled, expired, declined, accepted and donated
      // matches cannot be accepted again.

      if (match.status !== "notified") {
        const error = new Error(
          match.status === "cancelled"
            ? "This request has been cancelled by the hospital"
            : "You have already responded to this match"
        );

        error.statusCode = 400;
        throw error;
      }

      previousMatchState = {
        status: match.status,
        declineReason: match.declineReason || ""
      };

      if (status === "accepted") {
        const now = new Date();

        // Reserve one unit only if the request is active
        // and still has unreserved units.

        const reservedRequest =
          await BloodRequest.findOneAndUpdate(
            {
              _id: match.requestId,

              status: {
                $in: ACTIVE_REQUEST_STATUSES
              },

              requiredBy: {
                $gt: now
              },

              // Donor group must be compatible with the recipient group.
              bloodGroup: {
                $in: getCompatibleRecipientGroups(donor.bloodGroup)
              },


              $expr: {
                $lt: [
                  {
                    $add: [
                      {
                        $ifNull: [
                          "$unitsFulfilled",
                          0
                        ]
                      },

                      {
                        $ifNull: [
                          "$unitsAccepted",
                          0
                        ]
                      }
                    ]
                  },

                  "$unitsNeeded"
                ]
              }
            },

            {
              $inc: {
                unitsAccepted: 1
              }
            },

            {
              new: true,
              session,
              runValidators: true
            }
          );

        if (!reservedRequest) {
          const error = new Error(
            "This request is no longer active or has no available units"
          );

          error.statusCode = 409;
          throw error;
        }
      }

      updatedMatch =
        await RequestMatch.findOneAndUpdate(
          {
            _id: match._id,
            donorId: donor._id,
            status: "notified"
          },

          {
            $set: {
              status,
              respondedAt: new Date(),

              declineReason:
                status === "declined"
                  ? (declineReason || "").trim()
                  : ""
            }
          },

          {
            new: true,
            session,
            runValidators: true
          }
        );

      if (!updatedMatch) {
        const error = new Error(
          "This match has already been responded to"
        );

        error.statusCode = 409;
        throw error;
      }
    });

    const auditAction =
      status === "accepted"
        ? "DONOR_MATCH_ACCEPTED"
        : "DONOR_MATCH_DECLINED";

    const auditCreated = await recordAudit({
      userId: req.user._id,
      action: auditAction,
      entityType: "RequestMatch",
      entityId: updatedMatch._id,

      oldValue: previousMatchState,

      newValue: {
        requestId: String(updatedMatch.requestId),
        donorId: String(donor._id),
        status: updatedMatch.status,
        declineReason: updatedMatch.declineReason || "",
        respondedAt: updatedMatch.respondedAt,
        unitReserved: status === "accepted"
      },

      ipAddress: req.ip || ""
    });

    // Tell the hospital (no donor personal data in the message).
    try {
      const requestDoc = await BloodRequest.findById(
        updatedMatch.requestId
      )
        .populate("hospitalId", "userId")
        .lean();

      if (requestDoc?.hospitalId?.userId) {
        await createNotification({
          userId: requestDoc.hospitalId.userId,
          requestId: requestDoc._id,
          matchId: updatedMatch._id,
          type: status === "accepted" ? "match_accepted" : "match_declined",
          title: status === "accepted" ? "Donor Accepted" : "Donor Declined",
          message:
            status === "accepted"
              ? `A donor accepted your ${requestDoc.bloodGroup} request. You can now reveal the donor contact.`
              : `A donor declined your ${requestDoc.bloodGroup} request.`
        });
      }
    } catch (notificationError) {
      console.error(
        "Hospital response notification failed:",
        notificationError.message
      );
    }

    return res.status(200).json({
      success: true,

      message: `Match ${status} successfully`,

      auditLogCreated: auditCreated,

      match: {
        _id: updatedMatch._id,
        requestId: updatedMatch.requestId,
        status: updatedMatch.status,
        declineReason: updatedMatch.declineReason,
        respondedAt: updatedMatch.respondedAt
      }
    });

  } catch (error) {
    console.error(
      "Respond to Match Error:",
      error
    );

    return res.status(error.statusCode || 500).json({
      success: false,

      message: error.statusCode
        ? error.message
        : "Unable to respond to match"
    });

  } finally {
    if (session) {
      await session.endSession();
    }
  }
};


module.exports = {
  createRequestMatches,
  getMyMatches,
  respondToMatch
};
