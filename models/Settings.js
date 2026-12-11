
const mongoose = require("mongoose");

const settingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true
    },

    value: {
      type: mongoose.Schema.Types.Mixed,
      required: true
    },

    description: {
      type: String,
      default: ""
    },

    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null
    }
  },
  {
    timestamps: true
  }
);

const Settings = mongoose.model("Settings", settingsSchema);

module.exports = Settings;
