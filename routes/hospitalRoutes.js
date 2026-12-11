const express = require("express");
const router = express.Router();

const {
  protect,
  authorizeRoles
} = require("../middleware/authMiddleware");

const {
  uploadLicence,
  verifyPdfContent
} = require("../middleware/uploadMiddleware");

const {
  createHospitalProfile,
  getHospitalProfile,
  updateHospitalProfile,
  uploadHospitalLicence
} = require("../controllers/hospitalController");

const {
  searchEligibleDonors
} = require("../controllers/hospitalMatchController");

// Create Hospital Profile
// Licence PDF is uploaded separately after profile creation.
router.post(
  "/profile",
  protect,
  authorizeRoles("hospital"),
  createHospitalProfile
);

// Get Hospital Profile
router.get(
  "/profile",
  protect,
  authorizeRoles("hospital"),
  getHospitalProfile
);

// Update Hospital Profile
router.put(
  "/profile",
  protect,
  authorizeRoles("hospital"),
  updateHospitalProfile
);

// Live (debounced) eligible-donor search. Results are anonymised.
router.get(
  "/donors/search",
  protect,
  authorizeRoles("hospital"),
  searchEligibleDonors
);

// Upload Hospital Licence PDF
router.post(
  "/licence",
  protect,
  authorizeRoles("hospital"),

  // Multer upload with error handling
  (req, res, next) => {
    uploadLicence.single("licence")(req, res, (error) => {
      if (error) {
        if (error.code === "LIMIT_FILE_SIZE") {
          return res.status(413).json({
            success: false,
            message: "PDF size must not exceed 5 MB"
          });
        }

        return res.status(400).json({
          success: false,
          message: error.message || "Invalid licence upload"
        });
      }

      next();
    });
  },

  // Verify actual PDF file content
  verifyPdfContent,

  // Save licence against hospital profile
  uploadHospitalLicence
);

module.exports = router;