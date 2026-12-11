
const express = require("express");
const router = express.Router();

const {
  protect,
  authorizeRoles
} = require("../middleware/authMiddleware");

const {
  getMyNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead
} = require("../controllers/notificationController");

// All notification routes require authentication
router.use(protect);

// Donor and Hospital can access their own notifications
router.get(
  "/",
  authorizeRoles("donor", "hospital"),
  getMyNotifications
);

// Mark All Notifications as Read
router.patch(
  "/read-all",
  authorizeRoles("donor", "hospital"),
  markAllNotificationsAsRead
);

// Mark Single Notification as Read
router.patch(
  "/:notificationId/read",
  authorizeRoles("donor", "hospital"),
  markNotificationAsRead
);

module.exports = router;
