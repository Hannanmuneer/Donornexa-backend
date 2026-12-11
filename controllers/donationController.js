
const mongoose = require("mongoose");

const Donation = require("../models/Donation");
const RequestMatch = require("../models/RequestMatch");
const BloodRequest = require("../models/BloodRequest");
const Hospital = require("../models/Hospital");
const BloodInventory = require("../models/BloodInventory");
const Donor = require("../models/Donor");

const createAuditLog = require("../utils/auditLogHelper");
const createNotification = require("../utils/notificationHelper");

// Audit failures must not reverse a completed donation transaction.
const recordAudit = async (auditData) => {
  try {
    await createAuditLog(auditData);
    return true;
  } catch (error) {
    console.error(
      "Donation Audit Logging Failed:",
      error.message
    );

    return false;
  }
};

// Hospital verifies one donation against an accepted match.
const verifyDonation = async (req, res) => {
  let session;

  try {
    const { units } = req.body || {};
    const { matchId } = req.params;

    if (Number(units) !== 1) {
      return res.status(400).json({
        success: false,
        message:
          "Exactly 1 unit can be verified for an accepted match"
      });
    }

    if (!mongoose.isValidObjectId(matchId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid match ID"
      });
    }

    session = await mongoose.startSession();

    let donation;
    let auditEvents = [];

    await session.withTransaction(async () => {
      // 1. Find and verify hospital.
      const hospital = await Hospital.findOne({
        userId: req.user._id
      }).session(session);

      if (!hospital) {
        const error = new Error(
          "Hospital profile not found"
        );
        error.statusCode = 404;
        throw error;
      }

      if (hospital.verificationStatus !== "approved") {
        const error = new Error(
          "Only approved hospitals can verify donations"
        );
        error.statusCode = 403;
        throw error;
      }

      // 2. Find accepted match.
      const match = await RequestMatch.findOne({
        _id: matchId,
        status: "accepted"
      }).session(session);

      if (!match) {
        const error = new Error(
          "Accepted match not found or already processed"
        );
        error.statusCode = 404;
        throw error;
      }

      // 3. Verify request ownership.
      const existingRequest = await BloodRequest.findOne({
        _id: match.requestId,
        hospitalId: hospital._id
      }).session(session);

      if (!existingRequest) {
        const error = new Error(
          "Hospital blood request not found"
        );
        error.statusCode = 404;
        throw error;
      }

      if (
        !["open", "partially_fulfilled"].includes(
          existingRequest.status
        )
      ) {
        const error = new Error(
          "This blood request is not active"
        );
        error.statusCode = 400;
        throw error;
      }

      // 4. Prevent duplicate donation records.
      const existingDonation = await Donation.findOne({
        matchId: match._id
      }).session(session);

      if (existingDonation) {
        const error = new Error(
          "Donation has already been recorded"
        );
        error.statusCode = 409;
        throw error;
      }

      // 5. Find donor.
      const donor = await Donor.findById(
        match.donorId
      ).session(session);

      if (!donor) {
        const error = new Error(
          "Donor profile not found"
        );
        error.statusCode = 404;
        throw error;
      }

      // Capture old values for audit logs.
      const oldRequestState = {
        status: existingRequest.status,
        unitsAccepted: existingRequest.unitsAccepted,
        unitsFulfilled: existingRequest.unitsFulfilled
      };

      const oldMatchState = {
        status: match.status
      };

      const oldDonationDate = donor.lastDonationDate || null;

      // 6. Capture existing inventory before updating it.
      const existingInventory = await BloodInventory.findOne({
        hospitalId: hospital._id,
        bloodGroup: existingRequest.bloodGroup
      }).session(session);

      const oldInventoryState = {
        recordExisted: Boolean(existingInventory),
        unitsAvailable: existingInventory
          ? existingInventory.unitsAvailable
          : 0
      };

      // 7. Convert one accepted reservation into one fulfilled unit.
      const bloodRequest = await BloodRequest.findOneAndUpdate(
        {
          _id: existingRequest._id,
          hospitalId: hospital._id,

          status: {
            $in: ["open", "partially_fulfilled"]
          },

          $expr: {
            $and: [
              {
                $gte: [
                  { $ifNull: ["$unitsAccepted", 0] },
                  1
                ]
              },
              {
                $lt: [
                  { $ifNull: ["$unitsFulfilled", 0] },
                  "$unitsNeeded"
                ]
              }
            ]
          }
        },
        {
          $inc: {
            unitsAccepted: -1,
            unitsFulfilled: 1
          }
        },
        {
          returnDocument: "after",
          session
        }
      );

      if (!bloodRequest) {
        const error = new Error(
          "No valid reserved unit is available for this accepted match"
        );
        error.statusCode = 409;
        throw error;
      }

      bloodRequest.status =
        bloodRequest.unitsFulfilled >= bloodRequest.unitsNeeded
          ? "fulfilled"
          : "partially_fulfilled";

      await bloodRequest.save({ session });

      // 8. Create the donation record.
      const createdDonations = await Donation.create(
        [
          {
            matchId: match._id,
            donorId: donor._id,
            hospitalId: hospital._id,
            units: 1,
            verifiedBy: req.user._id
          }
        ],
        { session }
      );

      donation = createdDonations[0];

      // 9. Change match status only if it is still accepted.
      const updatedMatch = await RequestMatch.findOneAndUpdate(
        {
          _id: match._id,
          status: "accepted"
        },
        {
          $set: {
            status: "donated"
          }
        },
        {
          returnDocument: "after",
          session
        }
      );

      if (!updatedMatch) {
        const error = new Error(
          "Match was already processed"
        );
        error.statusCode = 409;
        throw error;
      }

      // 10. Update hospital inventory atomically.
      const updatedInventory =
        await BloodInventory.findOneAndUpdate(
          {
            hospitalId: hospital._id,
            bloodGroup: bloodRequest.bloodGroup
          },
          {
            $inc: {
              unitsAvailable: 1
            }
          },
          {
            returnDocument: "after",
            upsert: true,
            setDefaultsOnInsert: true,
            session
          }
        );

      // 11. Update donor's last recorded donation date.
      const updatedDonor = await Donor.findByIdAndUpdate(
        donor._id,
        {
          $set: {
            lastDonationDate: donation.donatedOn
          }
        },
        {
          returnDocument: "after",
          session
        }
      );

      if (!updatedDonor) {
        const error = new Error(
          "Unable to update donor record"
        );
        error.statusCode = 500;
        throw error;
      }

      // Prepare audit events. They are written after transaction commit.
      auditEvents = [
        {
          userId: req.user._id,
          action: "DONATION_VERIFIED",
          entityType: "Donation",
          entityId: donation._id,
          oldValue: null,
          newValue: {
            matchId: String(match._id),
            donorId: String(donor._id),
            hospitalId: String(hospital._id),
            units: 1,
            verifiedBy: String(req.user._id),
            donatedOn: donation.donatedOn
          },
          ipAddress: req.ip || ""
        },
        {
          userId: req.user._id,
          action: "BLOOD_REQUEST_FULFILLMENT_UPDATED",
          entityType: "BloodRequest",
          entityId: bloodRequest._id,
          oldValue: oldRequestState,
          newValue: {
            status: bloodRequest.status,
            unitsAccepted: bloodRequest.unitsAccepted,
            unitsFulfilled: bloodRequest.unitsFulfilled
          },
          ipAddress: req.ip || ""
        },
        {
          userId: req.user._id,
          action: "REQUEST_MATCH_DONATED",
          entityType: "RequestMatch",
          entityId: updatedMatch._id,
          oldValue: oldMatchState,
          newValue: {
            status: updatedMatch.status
          },
          ipAddress: req.ip || ""
        },
        {
          userId: req.user._id,
          action: "BLOOD_INVENTORY_UPDATED",
          entityType: "BloodInventory",
          entityId: updatedInventory._id,
          oldValue: oldInventoryState,
          newValue: {
            hospitalId: String(hospital._id),
            bloodGroup: bloodRequest.bloodGroup,
            unitsAvailable: updatedInventory.unitsAvailable
          },
          ipAddress: req.ip || ""
        },
        {
          userId: req.user._id,
          action: "DONOR_LAST_DONATION_UPDATED",
          entityType: "Donor",
          entityId: donor._id,
          oldValue: {
            lastDonationDate: oldDonationDate
          },
          newValue: {
            lastDonationDate: updatedDonor.lastDonationDate
          },
          ipAddress: req.ip || ""
        }
      ];
    });

    // Transaction has committed successfully.
    // Audit failures must not report the donation as failed.
    let auditLogCreated = 0;
    let auditLogFailures = 0;

    for (const auditEvent of auditEvents) {
      const created = await recordAudit(auditEvent);

      if (created) {
        auditLogCreated++;
      } else {
        auditLogFailures++;
      }
    }

    // Thank the donor (best effort, never fails the donation).
    try {
      const donorDoc = await Donor.findById(donation.donorId)
        .select("userId")
        .lean();

      if (donorDoc) {
        await createNotification({
          userId: donorDoc.userId,
          matchId: donation.matchId,
          type: "donation_completed",
          title: "Donation Recorded",
          message: "Thank you! Your blood donation was verified by the hospital."
        });
      }
    } catch (notificationError) {
      console.error("Donation notification failed:", notificationError.message);
    }

    return res.status(201).json({
      success: true,
      message: "Donation verified successfully",
      donation,
      auditLogCreated,
      auditLogFailures
    });

  } catch (error) {
    console.error("Verify Donation Error:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Donation has already been recorded"
      });
    }

    return res.status(error.statusCode || 500).json({
      success: false,
      message: error.statusCode
        ? error.message
        : "Unable to verify donation"
    });

  } finally {
    if (session) {
      await session.endSession();
    }
  }
};

// Get donation history for logged-in donor.
const getDonorDonationHistory = async (req, res) => {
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

    const donations = await Donation.find({
      donorId: donor._id
    })
      .populate({
        path: "hospitalId",
        select: "hospitalName"
      })
      .populate({
        path: "matchId",
        select: "requestId status",
        populate: {
          path: "requestId",
          select: "bloodGroup urgency ward"
        }
      })
      .sort({
        donatedOn: -1
      });

    // Badges are earned at the 1st, 5th, 10th and 25th donation.
    const BADGES = [
      { count: 1, name: "First Donation" },
      { count: 5, name: "5th Donation" },
      { count: 10, name: "10th Donation" },
      { count: 25, name: "25th Donation" }
    ];

    const totalDonations = donations.length;

    return res.status(200).json({
      success: true,
      count: totalDonations,
      totalDonations,
      badges: BADGES.map((badge) => ({
        ...badge,
        earned: totalDonations >= badge.count
      })),
      donations
    });

  } catch (error) {
    console.error(
      "Donor Donation History Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Unable to fetch donation history"
    });
  }
};

// Get donation history for logged-in hospital.
const getHospitalDonationHistory = async (req, res) => {
  try {
    const hospital = await Hospital.findOne({
      userId: req.user._id
    });

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found"
      });
    }

    const donations = await Donation.find({
      hospitalId: hospital._id
    })
      .populate({
        path: "donorId",
        select: "bloodGroup"
      })
      .populate({
        path: "matchId",
        select: "requestId status",
        populate: {
          path: "requestId",
          select: "bloodGroup urgency ward"
        }
      })
      .sort({
        donatedOn: -1
      });

    return res.status(200).json({
      success: true,
      count: donations.length,
      donations
    });

  } catch (error) {
    console.error(
      "Hospital Donation History Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Unable to fetch donation history"
    });
  }
};

module.exports = {
  verifyDonation,
  getDonorDonationHistory,
  getHospitalDonationHistory
};
