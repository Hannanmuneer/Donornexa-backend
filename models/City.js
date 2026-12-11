
const mongoose = require("mongoose");

const citySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true
    },

    province: {
      type: String,
      required: true,
      trim: true
    },

    isActive: {
      type: Boolean,
      default: true
    }
  },
  {
    timestamps: true
  }
);

// Same city name can exist in different provinces.
citySchema.index(
  { name: 1, province: 1 },
  { unique: true }
);

const City = mongoose.model("City", citySchema);

module.exports = City;
