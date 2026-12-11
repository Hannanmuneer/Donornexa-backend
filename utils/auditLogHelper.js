const AuditLog = require("../models/AuditLog");

// Create Audit Log
const createAuditLog = async ({
  userId,
  action,
  entityType,
  entityId,
  oldValue = null,
  newValue = null,
  ipAddress = ""
}) => {
  try {
    const auditLog = await AuditLog.create({
      userId,
      action,
      entityType,
      entityId,
      oldValue,
      newValue,
      ipAddress
    });

    console.log("Audit Log Created Successfully:", auditLog._id);

    return auditLog;
  } catch (error) {
    console.error("Audit Log Error:", error);
    throw error;
  }
};

module.exports = createAuditLog;