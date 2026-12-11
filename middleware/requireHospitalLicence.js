const mongoose = require("mongoose");
const Hospital = require("../models/Hospital");

const requireHospitalLicence = async (req, res, next) => {
  try {
    const { hospitalId } = req.params;

    if (!mongoose.isValidObjectId(hospitalId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid hospital ID"
      });
    }

    const hospital = await Hospital.findById(hospitalId)
      .select("+licenceFile");

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Hospital not found"
      });
    }

    if (hospital.verificationStatus !== "pending") {
      return res.status(400).json({
        success: false,
        message: "Only pending hospitals can be approved"
      });
    }

    if (!hospital.licenceFile) {
      return res.status(400).json({
        success: false,
        message: "Hospital must upload a licence PDF before approval"
      });
    }

    next();

  } catch (error) {
    console.error("Hospital Licence Verification Middleware Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to verify hospital licence"
    });
  }
};

module.exports = requireHospitalLicence;