
const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    },

    requestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BloodRequest",
      default: null
    },

    matchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "RequestMatch",
      default: null
    },

    type: {
      type: String,
      enum: [
        "new_request",
        "match_found",
        "match_accepted",
        "match_declined",
        "request_updated",
        "request_expired",
        "donation_completed",
        "hospital_verified",
        "request_cancelled"
      ],
      required: true
    },

    title: {
      type: String,
      required: true
    },

    message: {
      type: String,
      required: true
    },

    isRead: {
      type: Boolean,
      default: false
    }
  },
  {
    timestamps: true
  }
);

notificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });

const Notification = mongoose.model(
  "Notification",
  notificationSchema
);

module.exports = Notification;
