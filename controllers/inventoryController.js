
const BloodInventory = require("../models/BloodInventory");
const Hospital = require("../models/Hospital");

// Get Blood Inventory of Logged-in Hospital
const getMyInventory = async (req, res) => {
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

    const inventory = await BloodInventory.find({
      hospitalId: hospital._id
    }).sort({ bloodGroup: 1 });

    return res.status(200).json({
      success: true,
      count: inventory.length,
      inventory
    });

  } catch (error) {
    console.error("Get Hospital Inventory Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch hospital inventory"
    });
  }
};

// Manual stock adjustment by the hospital (CEP 4.3: update blood inventory).
// Body: { bloodGroup: "A+", unitsAvailable: 12 }
const updateMyInventory = async (req, res) => {
  try {
    const { bloodGroup, unitsAvailable } = req.body || {};
    const createAuditLog = require("../utils/auditLogHelper");
    const { BLOOD_GROUPS } = require("../utils/bloodCompatibility");

    if (!BLOOD_GROUPS.includes(bloodGroup)) {
      return res.status(400).json({ success: false, message: "Invalid blood group" });
    }

    if (!Number.isInteger(unitsAvailable) || unitsAvailable < 0 || unitsAvailable > 100000) {
      return res.status(400).json({
        success: false,
        message: "Units available must be a whole number of 0 or more"
      });
    }

    const hospital = await Hospital.findOne({ userId: req.user._id });

    if (!hospital) {
      return res.status(404).json({ success: false, message: "Hospital profile not found" });
    }

    if (hospital.verificationStatus !== "approved") {
      return res.status(403).json({
        success: false,
        message: "Only approved hospitals can update inventory"
      });
    }

    const before = await BloodInventory.findOneAndUpdate(
      { hospitalId: hospital._id, bloodGroup },
      { $set: { unitsAvailable } },
      { upsert: true, returnDocument: "before", setDefaultsOnInsert: true }
    );

    const inventory = await BloodInventory.findOne({
      hospitalId: hospital._id,
      bloodGroup
    });

    await createAuditLog({
      userId: req.user._id,
      action: "BLOOD_INVENTORY_MANUALLY_UPDATED",
      entityType: "BloodInventory",
      entityId: inventory._id,
      oldValue: { bloodGroup, unitsAvailable: before ? before.unitsAvailable : 0 },
      newValue: { bloodGroup, unitsAvailable },
      ipAddress: req.ip || ""
    });

    return res.status(200).json({
      success: true,
      message: "Inventory updated successfully",
      inventory
    });
  } catch (error) {
    console.error("Update Inventory Error:", error);
    return res.status(500).json({ success: false, message: "Unable to update inventory" });
  }
};

module.exports = {
  updateMyInventory,
  getMyInventory
};
