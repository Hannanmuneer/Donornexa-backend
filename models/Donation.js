
const mongoose = require("mongoose");

const donationSchema = new mongoose.Schema(
  {
    matchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "RequestMatch",
      required: true,
      unique: true
    },

    donorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Donor",
      required: true
    },

    hospitalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Hospital",
      required: true
    },

    units: {
      type: Number,
      required: true,
      min: 1
    },

    donatedOn: {
      type: Date,
      required: true,
      default: Date.now
    },

    verifiedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true
    }
  },
  {
    timestamps: true
  }
);

donationSchema.index({ donorId: 1, donatedOn: -1 });
donationSchema.index({ hospitalId: 1, donatedOn: -1 });

const Donation = mongoose.model("Donation", donationSchema);

module.exports = Donation;
