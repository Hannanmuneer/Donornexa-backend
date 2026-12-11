
const express = require("express");
const router = express.Router();

const {
  protect,
  authorizeRoles
} = require("../middleware/authMiddleware");

const {
  createBloodRequest,
  getMyBloodRequests,
  getSingleBloodRequest,
  updateBloodRequest,
  cancelBloodRequest
} = require("../controllers/bloodRequestController");

// Create Blood Request
router.post(
  "/",
  protect,
  authorizeRoles("hospital"),
  createBloodRequest
);

// Get My Blood Requests
router.get(
  "/my-requests",
  protect,
  authorizeRoles("hospital"),
  getMyBloodRequests
);

// Get Single Blood Request
router.get(
  "/:requestId",
  protect,
  authorizeRoles("hospital"),
  getSingleBloodRequest
);

// Update Blood Request
router.put(
  "/:requestId",
  protect,
  authorizeRoles("hospital"),
  updateBloodRequest
);

// Cancel Blood Request
router.put(
  "/:requestId/cancel",
  protect,
  authorizeRoles("hospital"),
  cancelBloodRequest
);

module.exports = router;
