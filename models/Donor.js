
const mongoose = require("mongoose");

const donorSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true
    },

    bloodGroup: {
      type: String,
      enum: ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"],
      required: true
    },

    dateOfBirth: {
      type: Date,
      required: true
    },

    weight: {
      type: Number,
      required: true,
      min: [50, "Donor weight must be at least 50 kg"]
    },

    // National ID, format #####-#######-#
    cnic: {
      type: String,
      trim: true,
      match: [/^\d{5}-\d{7}-\d$/, "CNIC must be in #####-#######-# format"],
      unique: true,
      sparse: true
    },

    city: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "City",
      required: true
    },

    phone: {
      type: String,
      required: true,
      trim: true,
      match: [/^03\d{2}-\d{7}$/, "Mobile must be in 03XX-XXXXXXX format"]
    },

    lastDonationDate: {
      type: Date,
      default: null
    },

    availability: {
      type: Boolean,
      default: true
    },

    photo: {
      type: String,
      default: null
    }
  },
  {
    timestamps: true
  }
);

// Indexes: donor-pool search (group + city + availability) and cool-down filter.
donorSchema.index({ bloodGroup: 1, city: 1, availability: 1 });
donorSchema.index({ lastDonationDate: 1 });

const Donor = mongoose.model("Donor", donorSchema);

module.exports = Donor;
