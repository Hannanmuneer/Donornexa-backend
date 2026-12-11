const Hospital = require("../models/Hospital");
const path = require("path");
const fs = require("fs");

const UPLOADS_DIR = path.resolve(__dirname, "../uploads");

// Admin: View Hospital Licence PDF
const getHospitalLicence = async (req, res) => {
  try {
    const { hospitalId } = req.params;

    const hospital = await Hospital.findById(hospitalId)
      .select("+licenceFile");

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Hospital not found"
      });
    }

    if (!hospital.licenceFile) {
      return res.status(404).json({
        success: false,
        message: "Hospital licence has not been uploaded"
      });
    }

    // Only allow stored files inside /uploads/
    if (!hospital.licenceFile.startsWith("/uploads/")) {
      return res.status(400).json({
        success: false,
        message: "Invalid licence file path"
      });
    }

    const fileName = path.basename(hospital.licenceFile);

    const filePath = path.resolve(
      UPLOADS_DIR,
      fileName
    );

    // Prevent path traversal
    if (path.dirname(filePath) !== UPLOADS_DIR) {
      return res.status(400).json({
        success: false,
        message: "Invalid licence file path"
      });
    }

    if (!fs.existsSync(filePath)) {
      return res.status(404).json({
        success: false,
        message: "Licence PDF file not found on server"
      });
    }

    const fileStats = fs.statSync(filePath);

    if (!fileStats.isFile()) {
      return res.status(400).json({
        success: false,
        message: "Invalid licence file"
      });
    }

    res.setHeader("Content-Type", "application/pdf");

    res.setHeader(
      "Content-Disposition",
      `inline; filename="hospital-licence-${hospital._id}.pdf"`
    );

    res.setHeader("Cache-Control", "private, no-store");

    res.setHeader("X-Content-Type-Options", "nosniff");

    return res.sendFile(filePath, (error) => {
      if (error) {
        console.error("Hospital Licence PDF Error:", error);

        if (!res.headersSent) {
          res.status(error.statusCode || 500).json({
            success: false,
            message: "Unable to display hospital licence"
          });
        }
      }
    });

  } catch (error) {
    console.error("Get Hospital Licence Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve hospital licence"
    });
  }
};

module.exports = {
  getHospitalLicence
};