
const express = require("express");
const router = express.Router();
const multer = require("multer");

const {
  protect,
  authorizeRoles
} = require("../middleware/authMiddleware");

// Import upload middleware
const {
  upload,
  verifyImageContent
} = require("../middleware/uploadMiddleware");

// Import Donor Controller
const {
  createDonorProfile,
  getDonorProfile,
  updateDonorProfile,
  updateDonorAvailability,
  uploadDonorPhoto
} = require("../controllers/donorController");

// Import Blood Request Controller
const {
  getActiveBloodRequests,
  getMatchingBloodRequests
} = require("../controllers/bloodRequestController");

// Handle Multer Upload Errors
const handlePhotoUpload = (req, res, next) => {
  upload.single("photo")(req, res, (error) => {
    if (error) {
      if (error instanceof multer.MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") {
          return res.status(413).json({
            success: false,
            message: "Image size must not exceed 2 MB"
          });
        }
      }

      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    next();
  });
};

// Create Donor Profile
router.post(
  "/profile",
  protect,
  authorizeRoles("donor"),
  createDonorProfile
);

// Get Donor Profile
router.get(
  "/profile",
  protect,
  authorizeRoles("donor"),
  getDonorProfile
);

// Update Donor Profile
router.put(
  "/profile",
  protect,
  authorizeRoles("donor"),
  updateDonorProfile
);

// Update Donor Availability
router.patch(
  "/availability",
  protect,
  authorizeRoles("donor"),
  updateDonorAvailability
);

// Upload Donor Profile Photo
router.post(
  "/photo",
  protect,
  authorizeRoles("donor"),
  handlePhotoUpload,
  verifyImageContent,
  uploadDonorPhoto
);

// Get Active Blood Requests
router.get(
  "/blood-requests",
  protect,
  authorizeRoles("donor"),
  getActiveBloodRequests
);

// Get Matching Blood Requests
router.get(
  "/matching-blood-requests",
  protect,
  authorizeRoles("donor"),
  getMatchingBloodRequests
);

module.exports = router;
