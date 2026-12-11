
const mongoose = require("mongoose");

const BloodRequest = require("../models/BloodRequest");
const RequestMatch = require("../models/RequestMatch");
const Hospital = require("../models/Hospital");
const Donor = require("../models/Donor");

const createAuditLog = require("../utils/auditLogHelper");

const {
  getCompatibleRecipientGroups
} = require("../utils/bloodCompatibility");

const {
  MAX_OPEN_CRITICAL_REQUESTS,
  lockHospitalForCriticalRequest,
  assertCriticalRequestLimit
} = require("../utils/criticalRequestLimit");

const TRUST_SCORE_DEDUCTION = 5;

const ALLOWED_BLOOD_GROUPS = [
  "A+", "A-", "B+", "B-",
  "AB+", "AB-", "O+", "O-"
];

const ALLOWED_URGENCIES = [
  "Critical",
  "Urgent",
  "Normal"
];

const ACTIVE_REQUEST_STATUSES = [
  "open",
  "partially_fulfilled"
];


// COMMON HELPERS

const getErrorResponse = (error, res, defaultMessage) => {
  if (error.statusCode) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message
    });
  }

  console.error(defaultMessage, error);

  return res.status(500).json({
    success: false,
    message: defaultMessage
  });
};


// Audit failure must not turn an already committed operation
// into a failed API response.
const recordAuditSafely = async auditData => {
  try {
    await createAuditLog(auditData);
    return true;
  } catch (error) {
    console.error("Audit logging failed:", error.message);
    return false;
  }
};


const getRequestSnapshot = request => ({
  hospitalId: request.hospitalId,
  bloodGroup: request.bloodGroup,
  unitsNeeded: request.unitsNeeded,
  unitsAccepted: request.unitsAccepted,
  unitsFulfilled: request.unitsFulfilled,
  urgency: request.urgency,
  requiredBy: request.requiredBy,
  ward: request.ward,
  notes: request.notes,
  status: request.status
});


// CREATE BLOOD REQUEST

const createBloodRequest = async (req, res) => {
  let session;

  try {
    const {
      bloodGroup,
      unitsNeeded,
      urgency,
      requiredBy,
      ward,
      notes
    } = req.body || {};

    if (
      !bloodGroup ||
      unitsNeeded === undefined ||
      !urgency ||
      !requiredBy ||
      !ward
    ) {
      return res.status(400).json({
        success: false,
        message: "All required fields must be provided"
      });
    }

    if (!ALLOWED_BLOOD_GROUPS.includes(bloodGroup)) {
      return res.status(400).json({
        success: false,
        message: "Invalid blood group"
      });
    }

    const parsedUnits = Number(unitsNeeded);

    if (
      !Number.isInteger(parsedUnits) ||
      parsedUnits < 1 ||
      parsedUnits > 100
    ) {
      return res.status(400).json({
        success: false,
        message: "Units needed must be between 1 and 100"
      });
    }

    if (!ALLOWED_URGENCIES.includes(urgency)) {
      return res.status(400).json({
        success: false,
        message: "Invalid urgency level"
      });
    }

    const deadline = new Date(requiredBy);

    if (
      Number.isNaN(deadline.getTime()) ||
      deadline <= new Date()
    ) {
      return res.status(400).json({
        success: false,
        message: "Required date must be in the future"
      });
    }

    if (
      typeof ward !== "string" ||
      !ward.trim() ||
      ward.trim().length > 100
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid ward name is required"
      });
    }

    if (
      notes !== undefined &&
      (
        typeof notes !== "string" ||
        notes.length > 1000
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Notes must be a string of maximum 1000 characters"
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
        message: "Only approved hospitals can create blood requests"
      });
    }

    session = await mongoose.startSession();

    let bloodRequest;

    await session.withTransaction(async () => {
      if (urgency === "Critical") {
        await lockHospitalForCriticalRequest(
          hospital._id,
          session
        );

        await assertCriticalRequestLimit({
          hospitalId: hospital._id,
          session
        });
      }

      const createdRequests = await BloodRequest.create(
        [
          {
            hospitalId: hospital._id,
            bloodGroup,
            unitsNeeded: parsedUnits,
            urgency,
            requiredBy: deadline,
            ward: ward.trim(),
            notes: notes ? notes.trim() : ""
          }
        ],
        { session }
      );

      bloodRequest = createdRequests[0];
    });

    await recordAuditSafely({
      userId: req.user._id,
      action: "HOSPITAL_CREATED_BLOOD_REQUEST",
      entityType: "BloodRequest",
      entityId: bloodRequest._id,
      oldValue: null,
      newValue: getRequestSnapshot(bloodRequest),
      ipAddress: req.ip || ""
    });

    return res.status(201).json({
      success: true,
      message: "Blood request created successfully",
      bloodRequest
    });

  } catch (error) {
    if (error.name === "CriticalRequestLimitError") {
      return res.status(409).json({
        success: false,
        message: error.message,
        maximumOpenCriticalRequests:
          MAX_OPEN_CRITICAL_REQUESTS
      });
    }

    return getErrorResponse(
      error,
      res,
      "Unable to create blood request"
    );

  } finally {
    if (session) {
      await session.endSession();
    }
  }
};


// GET BLOOD REQUESTS CREATED BY LOGGED-IN HOSPITAL

const getMyBloodRequests = async (req, res) => {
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

    const bloodRequests = await BloodRequest.find({
      hospitalId: hospital._id
    }).sort({
      createdAt: -1
    });

    return res.status(200).json({
      success: true,
      count: bloodRequests.length,
      bloodRequests
    });

  } catch (error) {
    return getErrorResponse(
      error,
      res,
      "Unable to fetch blood requests"
    );
  }
};


// GET SINGLE BLOOD REQUEST

const getSingleBloodRequest = async (req, res) => {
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

    return res.status(200).json({
      success: true,
      bloodRequest
    });

  } catch (error) {
    return getErrorResponse(
      error,
      res,
      "Unable to fetch blood request"
    );
  }
};


// UPDATE BLOOD REQUEST

const updateBloodRequest = async (req, res) => {
  let session;

  try {
    const {
      bloodGroup,
      unitsNeeded,
      urgency,
      requiredBy,
      ward,
      notes
    } = req.body || {};

    const allowedFields = [
      "bloodGroup",
      "unitsNeeded",
      "urgency",
      "requiredBy",
      "ward",
      "notes"
    ];

    const providedFields = Object.keys(req.body || {});

    if (
      providedFields.length === 0 ||
      providedFields.some(
        field => !allowedFields.includes(field)
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Provide valid fields to update"
      });
    }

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
        message: "Only approved hospitals can update blood requests"
      });
    }

    if (
      bloodGroup !== undefined &&
      !ALLOWED_BLOOD_GROUPS.includes(bloodGroup)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid blood group"
      });
    }

    if (
      urgency !== undefined &&
      !ALLOWED_URGENCIES.includes(urgency)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid urgency level"
      });
    }

    let parsedUnits;

    if (unitsNeeded !== undefined) {
      parsedUnits = Number(unitsNeeded);

      if (
        !Number.isInteger(parsedUnits) ||
        parsedUnits < 1 ||
        parsedUnits > 100
      ) {
        return res.status(400).json({
          success: false,
          message: "Units needed must be between 1 and 100"
        });
      }
    }

    let deadline;

    if (requiredBy !== undefined) {
      deadline = new Date(requiredBy);

      if (
        Number.isNaN(deadline.getTime()) ||
        deadline <= new Date()
      ) {
        return res.status(400).json({
          success: false,
          message: "Required date must be in the future"
        });
      }
    }

    if (
      ward !== undefined &&
      (
        typeof ward !== "string" ||
        !ward.trim() ||
        ward.trim().length > 100
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid ward name is required"
      });
    }

    if (
      notes !== undefined &&
      (
        typeof notes !== "string" ||
        notes.length > 1000
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Notes must be a string of maximum 1000 characters"
      });
    }

    session = await mongoose.startSession();

    let updatedRequest;
    let oldSnapshot;
    let newSnapshot;

    await session.withTransaction(async () => {
      const bloodRequest = await BloodRequest.findOne({
        _id: req.params.requestId,
        hospitalId: hospital._id
      }).session(session);

      if (!bloodRequest) {
        const error = new Error("Blood request not found");
        error.statusCode = 404;
        throw error;
      }

      if (
        !ACTIVE_REQUEST_STATUSES.includes(
          bloodRequest.status
        )
      ) {
        const error = new Error(
          "This blood request cannot be updated"
        );

        error.statusCode = 400;
        throw error;
      }

      oldSnapshot = getRequestSnapshot(bloodRequest);

      const nextUrgency =
        urgency !== undefined
          ? urgency
          : bloodRequest.urgency;

      if (nextUrgency === "Critical") {
        await lockHospitalForCriticalRequest(
          hospital._id,
          session
        );

        await assertCriticalRequestLimit({
          hospitalId: hospital._id,
          session,
          excludeRequestId: bloodRequest._id
        });
      }

      if (parsedUnits !== undefined) {
        const alreadyCommittedUnits =
          bloodRequest.unitsAccepted +
          bloodRequest.unitsFulfilled;

        if (parsedUnits < alreadyCommittedUnits) {
          const error = new Error(
            "Units needed cannot be less than accepted plus fulfilled units"
          );

          error.statusCode = 400;
          throw error;
        }

        bloodRequest.unitsNeeded = parsedUnits;
      }

      if (bloodGroup !== undefined) {
        bloodRequest.bloodGroup = bloodGroup;
      }

      if (urgency !== undefined) {
        bloodRequest.urgency = urgency;
      }

      if (deadline !== undefined) {
        bloodRequest.requiredBy = deadline;
      }

      if (ward !== undefined) {
        bloodRequest.ward = ward.trim();
      }

      if (notes !== undefined) {
        bloodRequest.notes = notes.trim();
      }

      updatedRequest = await bloodRequest.save({
        session
      });

      newSnapshot = getRequestSnapshot(updatedRequest);
    });

    await recordAuditSafely({
      userId: req.user._id,
      action: "HOSPITAL_UPDATED_BLOOD_REQUEST",
      entityType: "BloodRequest",
      entityId: updatedRequest._id,
      oldValue: oldSnapshot,
      newValue: newSnapshot,
      ipAddress: req.ip || ""
    });

    return res.status(200).json({
      success: true,
      message: "Blood request updated successfully",
      bloodRequest: updatedRequest
    });

  } catch (error) {
    if (error.name === "CriticalRequestLimitError") {
      return res.status(409).json({
        success: false,
        message: error.message,
        maximumOpenCriticalRequests:
          MAX_OPEN_CRITICAL_REQUESTS
      });
    }

    return getErrorResponse(
      error,
      res,
      "Unable to update blood request"
    );

  } finally {
    if (session) {
      await session.endSession();
    }
  }
};


// CANCEL BLOOD REQUEST
// Pending and accepted matches are cancelled.
// Accepted reservations are released.
// Donated matches and fulfilled units are preserved.

const cancelBloodRequest = async (req, res) => {
  let session;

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
        message: "Only approved hospitals can cancel blood requests"
      });
    }

    session = await mongoose.startSession();

    let updatedRequest;
    let updatedHospital;
    let oldSnapshot;
    let oldTrustScore;
    let cancelledMatches = [];

    await session.withTransaction(async () => {
      const bloodRequest = await BloodRequest.findOne({
        _id: req.params.requestId,
        hospitalId: hospital._id
      }).session(session);

      if (!bloodRequest) {
        const error = new Error("Blood request not found");
        error.statusCode = 404;
        throw error;
      }

      if (
        !ACTIVE_REQUEST_STATUSES.includes(
          bloodRequest.status
        )
      ) {
        const error = new Error(
          "This blood request cannot be cancelled"
        );

        error.statusCode = 400;
        throw error;
      }

      oldSnapshot = getRequestSnapshot(bloodRequest);

      const currentHospital = await Hospital.findById(
        hospital._id
      ).session(session);

      if (!currentHospital) {
        throw new Error("HOSPITAL_NOT_FOUND");
      }

      oldTrustScore = currentHospital.trustScore ?? 100;

      // Find matches that still have an active reservation
      // or are waiting for a donor response.
      const activeMatches = await RequestMatch.find({
        requestId: bloodRequest._id,
        status: {
          $in: ["notified", "accepted"]
        }
      }).session(session);

      const acceptedMatchesCount = activeMatches.filter(
        match => match.status === "accepted"
      ).length;

      // Every accepted match represents one reserved unit.
      // Never allow the reservation count to become negative.
      if (
        bloodRequest.unitsAccepted < acceptedMatchesCount
      ) {
        const error = new Error(
          "Reserved units do not match accepted matches. Cancellation was not completed."
        );

        error.statusCode = 409;
        throw error;
      }

      const requestUpdate = {
        $set: {
          status: "cancelled"
        }
      };

      if (acceptedMatchesCount > 0) {
        requestUpdate.$inc = {
          unitsAccepted: -acceptedMatchesCount
        };
      }

      updatedRequest = await BloodRequest.findOneAndUpdate(
        {
          _id: bloodRequest._id,
          hospitalId: hospital._id,
          status: {
            $in: ACTIVE_REQUEST_STATUSES
          }
        },
        requestUpdate,
        {
          new: true,
          session,
          runValidators: true
        }
      );

      if (!updatedRequest) {
        const error = new Error(
          "This blood request has already been updated or cancelled"
        );

        error.statusCode = 409;
        throw error;
      }

      // Update only notified and accepted matches.
      // Already donated matches remain unchanged.
      if (activeMatches.length > 0) {
        const matchUpdate = await RequestMatch.updateMany(
          {
            _id: {
              $in: activeMatches.map(match => match._id)
            },
            status: {
              $in: ["notified", "accepted"]
            }
          },
          {
            $set: {
              status: "cancelled",
              respondedAt: new Date()
            }
          },
          {
            session,
            runValidators: true
          }
        );

        if (
          matchUpdate.modifiedCount !== activeMatches.length
        ) {
          throw new Error(
            "MATCH_CANCELLATION_CONFLICT"
          );
        }

        cancelledMatches = activeMatches.map(match => ({
          _id: match._id,
          donorId: match.donorId,
          oldStatus: match.status
        }));
      }

      // Deduct the hospital trust score once.
      updatedHospital = await Hospital.findOneAndUpdate(
        {
          _id: hospital._id
        },
        [
          {
            $set: {
              trustScore: {
                $max: [
                  {
                    $subtract: [
                      {
                        $ifNull: [
                          "$trustScore",
                          100
                        ]
                      },
                      TRUST_SCORE_DEDUCTION
                    ]
                  },
                  0
                ]
              }
            }
          }
        ],
        {
          new: true,
          session,
          updatePipeline: true
        }
      );

      if (!updatedHospital) {
        throw new Error("HOSPITAL_UPDATE_FAILED");
      }
    });

    // Audit after successful transaction.
    // Audit failure will not undo the committed cancellation.
    const auditResults = await Promise.all([
      recordAuditSafely({
        userId: req.user._id,
        action: "HOSPITAL_CANCELLED_BLOOD_REQUEST",
        entityType: "BloodRequest",
        entityId: updatedRequest._id,
        oldValue: {
          ...oldSnapshot,
          hospitalTrustScore: oldTrustScore
        },
        newValue: {
          ...getRequestSnapshot(updatedRequest),
          hospitalTrustScore: updatedHospital.trustScore,
          trustScoreDeduction: TRUST_SCORE_DEDUCTION,
          releasedReservedUnits: cancelledMatches.filter(
            match => match.oldStatus === "accepted"
          ).length,
          cancelledMatches: cancelledMatches.length
        },
        ipAddress: req.ip || ""
      }),

      ...cancelledMatches.map(match =>
        recordAuditSafely({
          userId: req.user._id,
          action: "REQUEST_MATCH_CANCELLED_BY_HOSPITAL",
          entityType: "RequestMatch",
          entityId: match._id,
          oldValue: {
            status: match.oldStatus,
            requestId: updatedRequest._id
          },
          newValue: {
            status: "cancelled",
            requestId: updatedRequest._id
          },
          ipAddress: req.ip || ""
        })
      )
    ]);

    const auditFailures = auditResults.filter(
      result => result === false
    ).length;

    return res.status(200).json({
      success: true,
      message: "Blood request cancelled successfully",
      bloodRequest: updatedRequest,
      trustScore: updatedHospital.trustScore,
      trustScoreDeduction: TRUST_SCORE_DEDUCTION,
      cancelledMatches: cancelledMatches.length,
      releasedReservedUnits: cancelledMatches.filter(
        match => match.oldStatus === "accepted"
      ).length,
      auditWarnings: auditFailures
    });

  } catch (error) {
    return getErrorResponse(
      error,
      res,
      "Unable to cancel blood request"
    );

  } finally {
    if (session) {
      await session.endSession();
    }
  }
};


// GET ACTIVE BLOOD REQUESTS FOR DONORS

const getActiveBloodRequests = async (req, res) => {
  try {
    const bloodRequests = await BloodRequest.find({
      status: {
        $in: ACTIVE_REQUEST_STATUSES
      },
      requiredBy: {
        $gt: new Date()
      }
    })
      .populate({
        path: "hospitalId",
        match: {
          verificationStatus: "approved"
        },
        select: "hospitalName city",
        populate: {
          path: "city",
          select: "name province"
        }
      })
      .sort({
        createdAt: -1
      });

    const activeRequests = bloodRequests.filter(
      request => request.hospitalId !== null
    );

    return res.status(200).json({
      success: true,
      count: activeRequests.length,
      bloodRequests: activeRequests
    });

  } catch (error) {
    return getErrorResponse(
      error,
      res,
      "Unable to fetch active blood requests"
    );
  }
};


// GET COMPATIBLE BLOOD REQUESTS FOR DONOR

const getMatchingBloodRequests = async (req, res) => {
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

    if (donor.availability !== true) {
      return res.status(200).json({
        success: true,
        count: 0,
        message: "You are currently unavailable for donations",
        bloodRequests: []
      });
    }

    // A donor's blood group is checked against recipient groups
    // that may be compatible according to the software reference map.
    const compatibleRecipientGroups =
      getCompatibleRecipientGroups(donor.bloodGroup);

    const bloodRequests = await BloodRequest.find({
      bloodGroup: {
        $in: compatibleRecipientGroups
      },
      status: {
        $in: ACTIVE_REQUEST_STATUSES
      },
      requiredBy: {
        $gt: new Date()
      }
    })
      .populate({
        path: "hospitalId",
        match: {
          verificationStatus: "approved",
          city: donor.city
        },
        select: "hospitalName city",
        populate: {
          path: "city",
          select: "name province"
        }
      })
      .sort({
        createdAt: -1
      });

    const matchingRequests = bloodRequests.filter(
      request => request.hospitalId !== null
    );

    return res.status(200).json({
      success: true,
      count: matchingRequests.length,
      message:
        "These are preliminary software matches. Final donor suitability and compatibility must be confirmed by qualified hospital staff.",
      bloodRequests: matchingRequests
    });

  } catch (error) {
    return getErrorResponse(
      error,
      res,
      "Unable to fetch matching blood requests"
    );
  }
};


module.exports = {
  createBloodRequest,
  getMyBloodRequests,
  getSingleBloodRequest,
  updateBloodRequest,
  cancelBloodRequest,
  getActiveBloodRequests,
  getMatchingBloodRequests
};
