
const mongoose = require("mongoose");

const BloodRequest = require("../models/BloodRequest");
const RequestMatch = require("../models/RequestMatch");
const Hospital = require("../models/Hospital");

const createNotification = require("./notificationHelper");
const createAuditLog = require("./auditLogHelper");

const DEFAULT_RESPONSE_HOURS = 24;

// Audit failures must not interrupt expiry processing.
const recordAudit = async (auditData) => {
  try {
    await createAuditLog(auditData);
    return true;
  } catch (error) {
    console.error(
      "Expiry Audit Log Error:",
      error.message
    );

    return false;
  }
};

// Notification failures must not interrupt expiry processing.
const notifyUser = async (notificationData) => {
  try {
    await createNotification(notificationData);
    return true;
  } catch (error) {
    console.error(
      "Expiry Notification Error:",
      error.message
    );

    return false;
  }
};

// Expire requests after their required date has passed.
// Pending matches become no_response.
// Accepted matches become cancelled and their reservations are released.
const processExpiredRequests = async () => {
  const currentDate = new Date();

  const expiredRequests = await BloodRequest.find({
    status: {
      $in: ["open", "partially_fulfilled"]
    },
    requiredBy: {
      $lte: currentDate
    }
  }).select("_id hospitalId status");

  let expiredCount = 0;
  let closedMatchCount = 0;
  let releasedReservationCount = 0;

  for (const request of expiredRequests) {
    const session = await mongoose.startSession();

    let auditEvents = [];
    let notificationData = null;
    let transactionResult = null;

    try {
      await session.withTransaction(async () => {
        // Recheck request inside the transaction.
        const currentRequest = await BloodRequest.findOne({
          _id: request._id,
          status: {
            $in: ["open", "partially_fulfilled"]
          },
          requiredBy: {
            $lte: currentDate
          }
        }).session(session);

        if (!currentRequest) {
          return;
        }

        const oldRequestStatus = currentRequest.status;

        // Find matches that still hold a reservation or await response.
        const affectedMatches = await RequestMatch.find({
          requestId: currentRequest._id,
          status: {
            $in: ["notified", "accepted"]
          }
        })
          .select("_id donorId status")
          .session(session);

        const acceptedMatches = affectedMatches.filter(
          (match) => match.status === "accepted"
        );

        const notifiedMatches = affectedMatches.filter(
          (match) => match.status === "notified"
        );

        const acceptedCount = acceptedMatches.length;

        // Do not allow reservation counters to become negative.
        if (
          currentRequest.unitsAccepted < acceptedCount
        ) {
          const error = new Error(
            `Reservation mismatch for request ${currentRequest._id}`
          );

          error.statusCode = 409;
          throw error;
        }

        // Expire request and release accepted reservations.
        const updatedRequest = await BloodRequest.findOneAndUpdate(
          {
            _id: currentRequest._id,
            status: {
              $in: ["open", "partially_fulfilled"]
            },
            unitsAccepted: {
              $gte: acceptedCount
            }
          },
          {
            $set: {
              status: "expired"
            },
            $inc: {
              unitsAccepted: -acceptedCount
            }
          },
          {
            returnDocument: "after",
            session
          }
        );

        if (!updatedRequest) {
          const error = new Error(
            "Unable to update expired request"
          );

          error.statusCode = 409;
          throw error;
        }

        // Close pending and accepted matches.
        const matchUpdates = [];

        for (const match of notifiedMatches) {
          matchUpdates.push({
            updateOne: {
              filter: {
                _id: match._id,
                status: "notified"
              },
              update: {
                $set: {
                  status: "no_response",
                  respondedAt: currentDate
                }
              }
            }
          });
        }

        for (const match of acceptedMatches) {
          matchUpdates.push({
            updateOne: {
              filter: {
                _id: match._id,
                status: "accepted"
              },
              update: {
                $set: {
                  status: "cancelled",
                  respondedAt: currentDate
                }
              }
            }
          });
        }

        if (matchUpdates.length > 0) {
          const matchResult = await RequestMatch.bulkWrite(
            matchUpdates,
            { session }
          );

          const modifiedCount = matchResult.modifiedCount || 0;

          if (modifiedCount !== matchUpdates.length) {
            const error = new Error(
              "Some request matches could not be closed"
            );

            error.statusCode = 409;
            throw error;
          }
        }

        auditEvents = [
          {
            userId: null,
            action: "BLOOD_REQUEST_EXPIRED",
            entityType: "BloodRequest",
            entityId: currentRequest._id,
            oldValue: {
              status: oldRequestStatus,
              unitsAccepted: currentRequest.unitsAccepted
            },
            newValue: {
              status: "expired",
              unitsAccepted: updatedRequest.unitsAccepted
            }
          }
        ];

        for (const match of notifiedMatches) {
          auditEvents.push({
            userId: null,
            action: "MATCH_CLOSED_AFTER_REQUEST_EXPIRY",
            entityType: "RequestMatch",
            entityId: match._id,
            oldValue: {
              status: "notified"
            },
            newValue: {
              status: "no_response"
            }
          });
        }

        for (const match of acceptedMatches) {
          auditEvents.push({
            userId: null,
            action: "ACCEPTED_MATCH_CANCELLED_AFTER_EXPIRY",
            entityType: "RequestMatch",
            entityId: match._id,
            oldValue: {
              status: "accepted"
            },
            newValue: {
              status: "cancelled"
            }
          });
        }

        notificationData = {
          hospitalId: currentRequest.hospitalId,
          requestId: currentRequest._id
        };

        transactionResult = {
          acceptedCount,
          closedCount: affectedMatches.length
        };
      });

      if (!transactionResult) {
        continue;
      }

      expiredCount++;

      closedMatchCount += transactionResult.closedCount;

      releasedReservationCount +=
        transactionResult.acceptedCount;

      // Write audit logs after transaction commit.
      for (const auditEvent of auditEvents) {
        await recordAudit(auditEvent);
      }

      // Notify hospital after successful expiry.
      if (notificationData) {
        try {
          const hospital = await Hospital.findById(
            notificationData.hospitalId
          ).select("userId");

          if (hospital?.userId) {
            await notifyUser({
              userId: hospital.userId,
              requestId: notificationData.requestId,
              type: "request_expired",
              title: "Blood Request Expired",
              message:
                "Your blood request has expired because its required date and time have passed."
            });
          }
        } catch (error) {
          console.error(
            "Hospital Expiry Notification Error:",
            error.message
          );
        }
      }

    } catch (error) {
      console.error(
        `Failed to expire request ${request._id}:`,
        error.message
      );
    } finally {
      await session.endSession();
    }
  }

  return {
    expiredCount,
    closedMatchCount,
    releasedReservationCount
  };
};

// Mark donor matches as no_response after the response deadline.
// Only active requests are considered.
const processNoResponseMatches = async () => {
  const currentDate = new Date();

  const responseDeadline = new Date(
    currentDate.getTime() -
      DEFAULT_RESPONSE_HOURS * 60 * 60 * 1000
  );

  const pendingMatches = await RequestMatch.find({
    status: "notified",
    notifiedAt: {
      $lte: responseDeadline
    }
  }).select("_id requestId status");

  let noResponseCount = 0;

  for (const match of pendingMatches) {
    const session = await mongoose.startSession();

    let updatedMatch = null;

    try {
      await session.withTransaction(async () => {
        // Make sure the related request is still active.
        const activeRequest = await BloodRequest.findOne({
          _id: match.requestId,
          status: {
            $in: ["open", "partially_fulfilled"]
          },
          requiredBy: {
            $gt: currentDate
          }
        }).session(session);

        if (!activeRequest) {
          return;
        }

        updatedMatch = await RequestMatch.findOneAndUpdate(
          {
            _id: match._id,
            status: "notified",
            notifiedAt: {
              $lte: responseDeadline
            }
          },
          {
            $set: {
              status: "no_response",
              respondedAt: currentDate
            }
          },
          {
            returnDocument: "after",
            session
          }
        );
      });

      if (!updatedMatch) {
        continue;
      }

      noResponseCount++;

      await recordAudit({
        userId: null,
        action: "DONOR_MATCH_NO_RESPONSE",
        entityType: "RequestMatch",
        entityId: match._id,
        oldValue: {
          status: "notified"
        },
        newValue: {
          status: "no_response"
        }
      });

    } catch (error) {
      console.error(
        `No-response processing failed for match ${match._id}:`,
        error.message
      );
    } finally {
      await session.endSession();
    }
  }

  return noResponseCount;
};

// Run all background expiry tasks.
const runRequestExpiryTasks = async () => {
  try {
    const expiryResult = await processExpiredRequests();

    const noResponseCount =
      await processNoResponseMatches();

    if (
      expiryResult.expiredCount > 0 ||
      noResponseCount > 0
    ) {
      console.log(
        "Expiry Service:",
        `${expiryResult.expiredCount} requests expired,`,
        `${expiryResult.closedMatchCount} matches closed,`,
        `${expiryResult.releasedReservationCount} reservations released,`,
        `${noResponseCount} matches marked no_response.`
      );
    }

    return {
      ...expiryResult,
      noResponseCount
    };

  } catch (error) {
    console.error(
      "Request Expiry Service Error:",
      error.message
    );

    return {
      expiredCount: 0,
      closedMatchCount: 0,
      releasedReservationCount: 0,
      noResponseCount: 0,
      error: error.message
    };
  }
};

module.exports = {
  processExpiredRequests,
  processNoResponseMatches,
  runRequestExpiryTasks
};
