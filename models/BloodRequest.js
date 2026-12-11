
const mongoose = require("mongoose");

const bloodRequestSchema = new mongoose.Schema(
  {
    hospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Hospital",
      required: true
    },

    bloodGroup: {
      type: String,
      enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"],
      required: true
    },

    unitsNeeded: {
      type: Number,
      required: true,
      min: 1
    },

    // Units reserved by donors who accepted the request.
    unitsAccepted: {
      type: Number,
      default: 0,
      min: 0
    },

    // Units from donations verified by the hospital.
    unitsFulfilled: {
      type: Number,
      default: 0,
      min: 0
    },

    urgency: {
      type: String,
      enum: ["Critical", "Urgent", "Normal"],
      required: true
    },

    requiredBy: {
      type: Date,
      required: true
    },

    ward: {
      type: String,
      required: true
    },

    notes: {
      type: String,
      default: ""
    },

    status: {
      type: String,
      enum: [
        "open",
        "partially_fulfilled",
        "fulfilled",
        "cancelled",
        "expired"
      ],
      default: "open"
    }
  },
  {
    timestamps: true
  }
);

// Calculate units that are neither reserved nor fulfilled.
bloodRequestSchema.virtual("remainingUnits").get(function () {
  return Math.max(
    0,
    this.unitsNeeded - this.unitsAccepted - this.unitsFulfilled
  );
});

// Indexes: auto-expiry scan / public board, hospital lists, critical-limit count.
bloodRequestSchema.index({ status: 1, requiredBy: 1 });
bloodRequestSchema.index({ hospitalId: 1, createdAt: -1 });
bloodRequestSchema.index({ hospitalId: 1, urgency: 1, status: 1 });
bloodRequestSchema.index({ bloodGroup: 1, urgency: 1, status: 1 });

const BloodRequest = mongoose.model(
  "BloodRequest",
  bloodRequestSchema
);

module.exports = BloodRequest;
