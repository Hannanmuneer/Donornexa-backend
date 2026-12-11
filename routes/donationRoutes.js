
const express = require("express");
const router = express.Router();

const {
  protect,
  authorizeRoles
} = require("../middleware/authMiddleware");

const {
  verifyDonation,
  getDonorDonationHistory,
  getHospitalDonationHistory
} = require("../controllers/donationController");

// Donor Donation History
router.get(
  "/my-history",
  protect,
  authorizeRoles("donor"),
  getDonorDonationHistory
);

// Hospital Donation History
router.get(
  "/hospital-history",
  protect,
  authorizeRoles("hospital"),
  getHospitalDonationHistory
);

// Hospital Verifies Donation
router.post(
  "/verify/:matchId",
  protect,
  authorizeRoles("hospital"),
  verifyDonation
);

module.exports = router;
