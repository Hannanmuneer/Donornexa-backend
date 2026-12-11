const mongoose = require("mongoose");

const hospitalSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true
    },

    hospitalName: {
      type: String,
      required: true,
      trim: true
    },

    licenceNo: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },

    // Optional during profile creation.
    // Hospital uploads the PDF separately.
    licenceFile: {
      type: String,
      default: null
    },

    city: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "City",
      required: true
    },

    address: {
      type: String,
      required: true,
      trim: true
    },

    phone: {
      type: String,
      required: true,
      trim: true
    },

    verificationStatus: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending"
    },

    trustScore: {
      type: Number,
      default: 100,
      min: 0,
      max: 100
    },

    // Used to serialize concurrent Critical request creation.
    criticalRequestLockVersion: {
      type: Number,
      default: 0,
      select: false
    }
  },
  {
    timestamps: true
  }
);

// Admin verification queue and city lookups.
hospitalSchema.index({ verificationStatus: 1, createdAt: -1 });
hospitalSchema.index({ city: 1 });

module.exports = mongoose.model("Hospital", hospitalSchema);