const Hospital = require("../models/Hospital");
const BloodRequest = require("../models/BloodRequest");

const MAX_OPEN_CRITICAL_REQUESTS = 3;

class CriticalRequestLimitError extends Error {
  constructor(message) {
    super(message);

    this.name = "CriticalRequestLimitError";
    this.statusCode = 409;
  }
}

// Update the hospital document inside the transaction.
// Concurrent Critical request transactions for the same hospital
// will conflict on this document and be retried by MongoDB.
const lockHospitalForCriticalRequest = async (
  hospitalId,
  session
) => {
  const hospital = await Hospital.findOneAndUpdate(
    {
      _id: hospitalId
    },
    {
      $inc: {
        criticalRequestLockVersion: 1
      }
    },
    {
      new: true,
      session
    }
  );

  if (!hospital) {
    throw new Error("HOSPITAL_NOT_FOUND");
  }

  return hospital;
};

// Count only active Critical requests.
const countOpenCriticalRequests = async ({
  hospitalId,
  session,
  excludeRequestId = null
}) => {
  const filter = {
    hospitalId,
    urgency: "Critical",
    status: {
      $in: ["open", "partially_fulfilled"]
    }
  };

  if (excludeRequestId) {
    filter._id = {
      $ne: excludeRequestId
    };
  }

  return BloodRequest.countDocuments(filter).session(session);
};

// Must be called after locking the hospital document
// and inside the same MongoDB transaction.
const assertCriticalRequestLimit = async ({
  hospitalId,
  session,
  excludeRequestId = null
}) => {
  const currentCount = await countOpenCriticalRequests({
    hospitalId,
    session,
    excludeRequestId
  });

  if (currentCount >= MAX_OPEN_CRITICAL_REQUESTS) {
    throw new CriticalRequestLimitError(
      `A hospital can have a maximum of ${MAX_OPEN_CRITICAL_REQUESTS} open Critical blood requests at a time`
    );
  }

  return {
    currentCount,
    maximumAllowed: MAX_OPEN_CRITICAL_REQUESTS,
    remainingSlots: MAX_OPEN_CRITICAL_REQUESTS - currentCount
  };
};

module.exports = {
  MAX_OPEN_CRITICAL_REQUESTS,
  CriticalRequestLimitError,
  lockHospitalForCriticalRequest,
  countOpenCriticalRequests,
  assertCriticalRequestLimit
};