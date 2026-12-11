
const Notification = require("../models/Notification");

// Create a Notification
const createNotification = async ({
  userId,
  requestId = null,
  matchId = null,
  type,
  title,
  message
}) => {
  try {
    const notification = await Notification.create({
      userId,
      requestId,
      matchId,
      type,
      title,
      message
    });

    return notification;

  } catch (error) {
    console.error("Create Notification Error:", error);
    throw error;
  }
};

module.exports = createNotification;
