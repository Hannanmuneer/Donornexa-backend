
const Donor = require("../models/Donor");
const City = require("../models/City");
const Settings = require("../models/Settings");
const mongoose = require("mongoose");
const createAuditLog = require("../utils/auditLogHelper");
const { checkDonorEligibility } = require("../utils/donorEligibility");
const { isValidMobile, isValidCnic } = require("../utils/validators");
const fs = require("fs");
const path = require("path");

// Create Donor Profile
const createDonorProfile = async (req, res) => {
  try {
   const {
  bloodGroup,
  dateOfBirth,
  weight,
  city,
  phone,
  cnic
} = req.body || {};

    if (req.user.role !== "donor") {
      return res.status(403).json({
        success: false,
        message: "Only donors can create donor profiles"
      });
    }

    if (!bloodGroup || !dateOfBirth || !weight || !city || !phone || !cnic) {
      return res.status(400).json({
        success: false,
        message: "Blood group, date of birth, weight, city, phone and CNIC are required"
      });
    }

    if (!isValidMobile(phone)) {
      return res.status(400).json({
        success: false,
        message: "Mobile number must be in 03XX-XXXXXXX format"
      });
    }

    if (!isValidCnic(cnic)) {
      return res.status(400).json({
        success: false,
        message: "CNIC must be in #####-#######-# format"
      });
    }

    if (!mongoose.isValidObjectId(city)) {
      return res.status(400).json({
        success: false,
        message: "Please select a valid active city"
      });
    }

    const validBloodGroups = [
      "A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"
    ];

    if (!validBloodGroups.includes(bloodGroup)) {
      return res.status(400).json({
        success: false,
        message: "Invalid blood group"
      });
    }

    const dob = new Date(dateOfBirth);

    if (Number.isNaN(dob.getTime()) || dob >= new Date()) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid date of birth"
      });
    }

    const today = new Date();
    let age = today.getFullYear() - dob.getFullYear();
    const monthDifference = today.getMonth() - dob.getMonth();

    if (
      monthDifference < 0 ||
      (monthDifference === 0 && today.getDate() < dob.getDate())
    ) {
      age--;
    }

    if (age < 18 || age > 60) {
      return res.status(400).json({
        success: false,
        message: "Donor age must be between 18 and 60 years"
      });
    }

    const donorWeight = Number(weight);

    if (!Number.isFinite(donorWeight) || donorWeight < 50) {
      return res.status(400).json({
        success: false,
        message: "Donor weight must be at least 50 kg"
      });
    }

    const existingCity = await City.findOne({
      _id: city,
      isActive: true
    });

    if (!existingCity) {
      return res.status(400).json({
        success: false,
        message: "Please select a valid active city"
      });
    }

    const existingDonor = await Donor.findOne({
      userId: req.user._id
    });

    if (existingDonor) {
      return res.status(409).json({
        success: false,
        message: "Donor profile already exists"
      });
    }

    const duplicateCnic = await Donor.findOne({ cnic: cnic.trim() });

    if (duplicateCnic) {
      return res.status(409).json({
        success: false,
        message: "This CNIC is already registered"
      });
    }

    const donor = await Donor.create({
      userId: req.user._id,
      bloodGroup,
      dateOfBirth: dob,
      weight: donorWeight,
      city,
      phone: phone.trim(),
      cnic: cnic.trim()
    });

    await createAuditLog({
      userId: req.user._id,
      action: "DONOR_PROFILE_CREATED",
      entityType: "Donor",
      entityId: donor._id,
      oldValue: null,
      newValue: { bloodGroup, city },
      ipAddress: req.ip || ""
    });

    return res.status(201).json({
      success: true,
      message: "Donor profile created successfully",
      donor
    });

  } catch (error) {
    console.error("Create Donor Profile Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create donor profile"
    });
  }
};

// Get Donor Profile
const getDonorProfile = async (req, res) => {
  try {
    const donor = await Donor.findOne({
      userId: req.user._id
    }).populate("city", "name province");

    if (!donor) {
      return res.status(404).json({
        success: false,
        message: "Donor profile not found"
      });
    }

    // Eligibility summary and automatic "eligible again on" date.
    const cooldownSetting = await Settings.findOne({
      key: "donationCooldownDays"
    }).lean();

    const cooldownDays = Number.isInteger(cooldownSetting?.value)
      ? cooldownSetting.value
      : 90;

    const eligibility = checkDonorEligibility({
      donor: donor.toObject(),
      user: req.user,
      cooldownDays
    });

    const eligibleAgainOn =
      eligibility.eligibleAgainDate &&
      eligibility.eligibleAgainDate > new Date()
        ? eligibility.eligibleAgainDate
        : null;

    return res.status(200).json({
      success: true,
      message: "Donor profile fetched successfully",
      donor,
      eligibility: {
        eligible: eligibility.eligible,
        reasons: eligibility.reasons,
        eligibleAgainOn,
        cooldownDays
      }
    });

  } catch (error) {
    console.error("Get Donor Profile Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch donor profile"
    });
  }
};

// Update Donor Profile
const updateDonorProfile = async (req, res) => {
  try {
    const {
      bloodGroup,
      dateOfBirth,
      weight,
      city,
      phone,
      cnic
    } = req.body || {};

    const donor = await Donor.findOne({
      userId: req.user._id
    });

    if (!donor) {
      return res.status(404).json({
        success: false,
        message: "Donor profile not found"
      });
    }

    const validBloodGroups = [
      "A+", "A-", "B+", "B-",
      "AB+", "AB-", "O+", "O-"
    ];

    if (bloodGroup && !validBloodGroups.includes(bloodGroup)) {
      return res.status(400).json({
        success: false,
        message: "Invalid blood group"
      });
    }

    if (dateOfBirth) {
      const dob = new Date(dateOfBirth);

      if (Number.isNaN(dob.getTime()) || dob >= new Date()) {
        return res.status(400).json({
          success: false,
          message: "Invalid date of birth"
        });
      }

      let age = new Date().getFullYear() - dob.getFullYear();
      const monthDifference = new Date().getMonth() - dob.getMonth();

      if (
        monthDifference < 0 ||
        (monthDifference === 0 &&
          new Date().getDate() < dob.getDate())
      ) {
        age--;
      }

      if (age < 18 || age > 60) {
        return res.status(400).json({
          success: false,
          message: "Donor age must be between 18 and 60 years"
        });
      }

      donor.dateOfBirth = dob;
    }

    if (weight !== undefined) {
      const donorWeight = Number(weight);

      if (!Number.isFinite(donorWeight) || donorWeight < 50) {
        return res.status(400).json({
          success: false,
          message: "Donor weight must be at least 50 kg"
        });
      }

      donor.weight = donorWeight;
    }

    if (bloodGroup) donor.bloodGroup = bloodGroup;

    if (city) {
      const existingCity = await City.findOne({
        _id: city,
        isActive: true
      });

      if (!existingCity) {
        return res.status(400).json({
          success: false,
          message: "Invalid active city"
        });
      }

      donor.city = city;
    }

    if (phone !== undefined) {
      if (!isValidMobile(phone)) {
        return res.status(400).json({
          success: false,
          message: "Mobile number must be in 03XX-XXXXXXX format"
        });
      }

      donor.phone = phone.trim();
    }

    if (cnic !== undefined) {
      if (!isValidCnic(cnic)) {
        return res.status(400).json({
          success: false,
          message: "CNIC must be in #####-#######-# format"
        });
      }

      const duplicateCnic = await Donor.findOne({
        cnic: cnic.trim(),
        _id: { $ne: donor._id }
      });

      if (duplicateCnic) {
        return res.status(409).json({
          success: false,
          message: "This CNIC is already registered"
        });
      }

      donor.cnic = cnic.trim();
    }

    await donor.save();

    await createAuditLog({
      userId: req.user._id,
      action: "DONOR_PROFILE_UPDATED",
      entityType: "Donor",
      entityId: donor._id,
      oldValue: null,
      newValue: { updatedFields: Object.keys(req.body || {}) },
      ipAddress: req.ip || ""
    });

    return res.status(200).json({
      success: true,
      message: "Donor profile updated successfully",
      donor
    });

  } catch (error) {
    console.error("Update Donor Profile Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update donor profile"
    });
  }
};

// Update Donor Availability
const updateDonorAvailability = async (req, res) => {
  try {
    const { availability } = req.body;

    if (typeof availability !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "Availability must be true or false"
      });
    }

    const donor = await Donor.findOne({
      userId: req.user._id
    });

    if (!donor) {
      return res.status(404).json({
        success: false,
        message: "Donor profile not found"
      });
    }

    donor.availability = availability;
    await donor.save();

    return res.status(200).json({
      success: true,
      message: `Donor availability turned ${availability ? "ON" : "OFF"} successfully`,
      availability: donor.availability
    });

  } catch (error) {
    console.error("Update Donor Availability Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to update donor availability"
    });
  }
};

// Upload Donor Profile Photo
const uploadDonorPhoto = async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please upload a profile photo"
      });
    }

    const donor = await Donor.findOne({
      userId: req.user._id
    });

    if (!donor) {
      fs.unlink(req.file.path, () => {});

      return res.status(404).json({
        success: false,
        message: "Donor profile not found"
      });
    }

    // Keep old photo path
    const oldPhoto = donor.photo;

    // Save new photo path
    donor.photo = `/uploads/${req.file.filename}`;

    await donor.save();

    // Delete old photo only after new photo is saved
    if (oldPhoto && oldPhoto.startsWith("/uploads/")) {
      const oldFileName = path.basename(oldPhoto);

      const oldFilePath = path.join(
        __dirname,
        "../uploads",
        oldFileName
      );

      fs.unlink(oldFilePath, (error) => {
        if (error && error.code !== "ENOENT") {
          console.error("Old Photo Deletion Error:", error.message);
        }
      });
    }

    return res.status(200).json({
      success: true,
      message: "Donor profile photo uploaded successfully",
      photo: donor.photo
    });

  } catch (error) {
    console.error("Upload Donor Photo Error:", error.message);

    if (req.file) {
      fs.unlink(req.file.path, () => {});
    }

    return res.status(500).json({
      success: false,
      message: "Unable to upload donor photo"
    });
  }
};

// Export Functions
module.exports = {
  createDonorProfile,
  getDonorProfile,
  updateDonorProfile,
  updateDonorAvailability,
  uploadDonorPhoto
};
