
const express = require("express");
const router = express.Router();

const {
  protect,
  authorizeRoles
} = require("../middleware/authMiddleware");

const {
  createRequestMatches,
  getMyMatches,
  respondToMatch
} = require("../controllers/requestMatchController");

const {
  getRequestMatches,
  revealDonorContact
} = require("../controllers/hospitalMatchController");

// Hospital generates matches for its own blood request
router.post(
  "/request/:requestId",
  protect,
  authorizeRoles("hospital"),
  createRequestMatches
);

// Hospital views ranked matched donors (phone masked)
router.get(
  "/request/:requestId",
  protect,
  authorizeRoles("hospital"),
  getRequestMatches
);

// Hospital reveals donor contact after acceptance (audited)
router.get(
  "/:matchId/contact",
  protect,
  authorizeRoles("hospital"),
  revealDonorContact
);

// Donor views their own matches
router.get(
  "/my-matches",
  protect,
  authorizeRoles("donor"),
  getMyMatches
);

// Donor accepts or declines a match
router.patch(
  "/:matchId/respond",
  protect,
  authorizeRoles("donor"),
  respondToMatch
);

module.exports = router;
