
const mongoose = require("mongoose");

const rankingBreakdownSchema = new mongoose.Schema(
  {
    exactGroupBonus: {
      type: Number,
      default: 0,
      min: 0
    },

    sameCityBonus: {
      type: Number,
      default: 0,
      min: 0
    },

    donationDaysScore: {
      type: Number,
      default: 0,
      min: 0
    },

    responseRateScore: {
      type: Number,
      default: 0,
      min: 0
    },

    responseRate: {
      type: Number,
      default: 0,
      min: 0,
      max: 100
    },

    daysSinceLastDonation: {
      type: Number,
      default: 0,
      min: 0
    }
  },
  {
    _id: false
  }
);

const requestMatchSchema = new mongoose.Schema(
  {
    requestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "BloodRequest",
      required: true
    },

    donorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Donor",
      required: true
    },

    matchScore: {
      type: Number,
      required: true,
      min: 0,
      max: 100
    },

    rank: {
      type: Number,
      default: null,
      min: 1
    },

    rankingBreakdown: {
      type: rankingBreakdownSchema,
      default: undefined
    },

    notificationStatus: {
      type: String,
      enum: ["pending", "sent", "failed"],
      default: "pending"
    },

    status: {
      type: String,
      enum: [
        "notified",
        "accepted",
        "declined",
        "no_response",
        "donated",
        "cancelled"
      ],
      default: "notified"
    },

    declineReason: {
      type: String,
      default: ""
    },

    notifiedAt: {
      type: Date,
      default: Date.now
    },

    respondedAt: {
      type: Date,
      default: null
    },

    // First time the hospital viewed the donor's contact details.
    contactRevealedAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: true
  }
);

// Prevent duplicate matches for the same donor and request.
requestMatchSchema.index(
  {
    requestId: 1,
    donorId: 1
  },
  {
    unique: true
  }
);

requestMatchSchema.index({ donorId: 1, status: 1 });
requestMatchSchema.index({ requestId: 1, status: 1, rank: 1 });
requestMatchSchema.index({ status: 1, notifiedAt: 1 });

const RequestMatch = mongoose.model(
  "RequestMatch",
  requestMatchSchema
);

module.exports = RequestMatch;
