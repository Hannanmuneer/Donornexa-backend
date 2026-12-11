
const mongoose = require("mongoose");

const bloodInventorySchema = new mongoose.Schema(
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

    unitsAvailable: {
      type: Number,
      default: 0,
      min: 0
    }
  },
  {
    timestamps: true
  }
);

// One inventory record per hospital and blood group.
bloodInventorySchema.index(
  { hospitalId: 1, bloodGroup: 1 },
  { unique: true }
);

const BloodInventory = mongoose.model(
  "BloodInventory",
  bloodInventorySchema
);

module.exports = BloodInventory;
