const Hospital = require("../models/Hospital");
const City = require("../models/City");
const path = require("path");
const fs = require("fs");
const createAuditLog = require("../utils/auditLogHelper");

const UPLOADS_DIR = path.resolve(__dirname, "../uploads");

// Safely resolve a stored upload path
const getStoredUploadPath = (storedPath) => {
  if (
    typeof storedPath !== "string" ||
    !storedPath.startsWith("/uploads/")
  ) {
    return null;
  }

  const fileName = path.basename(storedPath);
  const filePath = path.resolve(UPLOADS_DIR, fileName);

  if (path.dirname(filePath) !== UPLOADS_DIR) {
    return null;
  }

  return filePath;
};

// Safely delete an uploaded file
const deleteUploadedFile = (storedPath) => {
  const filePath = getStoredUploadPath(storedPath);

  if (!filePath) return;

  fs.unlink(filePath, (error) => {
    if (error && error.code !== "ENOENT") {
      console.error("Uploaded file deletion failed:", error.message);
    }
  });
};

// Create Hospital Profile
const createHospitalProfile = async (req, res) => {
  try {
    const {
      hospitalName,
      licenceNo,
      city,
      address,
      phone
    } = req.body;

    if (
      !hospitalName ||
      !licenceNo ||
      !city ||
      !address ||
      !phone
    ) {
      return res.status(400).json({
        success: false,
        message: "Hospital name, licence number, city, address and phone are required"
      });
    }

    const existingHospital = await Hospital.findOne({
      userId: req.user._id
    });

    if (existingHospital) {
      return res.status(409).json({
        success: false,
        message: "Hospital profile already exists"
      });
    }

    const existingLicence = await Hospital.findOne({
      licenceNo: licenceNo.trim()
    });

    if (existingLicence) {
      return res.status(409).json({
        success: false,
        message: "This licence number is already registered"
      });
    }

    const cityExists = await City.findOne({
      _id: city,
      isActive: true
    });

    if (!cityExists) {
      return res.status(400).json({
        success: false,
        message: "Invalid or inactive city"
      });
    }

    const hospital = await Hospital.create({
      userId: req.user._id,
      hospitalName: hospitalName.trim(),
      licenceNo: licenceNo.trim(),
      city,
      address: address.trim(),
      phone: phone.trim(),
      licenceFile: null,
      verificationStatus: "pending"
    });

    await createAuditLog({
      userId: req.user._id,
      action: "HOSPITAL_PROFILE_CREATED",
      entityType: "Hospital",
      entityId: hospital._id,
      oldValue: null,
      newValue: {
        hospitalName: hospital.hospitalName,
        licenceNo: hospital.licenceNo,
        city: hospital.city,
        verificationStatus: hospital.verificationStatus
      },
      ipAddress: req.ip
    });

    const responseHospital = await Hospital.findById(hospital._id)
      .populate("city", "name province")
      .select("-licenceFile");

    return res.status(201).json({
      success: true,
      message: "Hospital profile created successfully. Please upload your licence PDF for verification.",
      hospital: responseHospital,
      licenceUploaded: false
    });

  } catch (error) {
    console.error("Create Hospital Profile Error:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Hospital profile or licence number already exists"
      });
    }

    return res.status(500).json({
      success: false,
      message: "Unable to create hospital profile"
    });
  }
};

// Get Hospital Profile
const getHospitalProfile = async (req, res) => {
  try {
    const hospital = await Hospital.findOne({
      userId: req.user._id
    })
      .populate("city", "name province")
      .select("-licenceFile");

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found"
      });
    }

    return res.status(200).json({
      success: true,
      message: "Hospital profile fetched successfully",
      hospital,
      licenceUploaded: Boolean(
        await Hospital.exists({
          _id: hospital._id,
          licenceFile: { $nin: [null, ""] }
        })
      )
    });

  } catch (error) {
    console.error("Get Hospital Profile Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch hospital profile"
    });
  }
};

// Update Hospital Profile
const updateHospitalProfile = async (req, res) => {
  try {
    const {
      hospitalName,
      city,
      address,
      phone
    } = req.body;

    const hospital = await Hospital.findOne({
      userId: req.user._id
    });

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Hospital profile not found"
      });
    }

    // Capture old values BEFORE changing anything
    const oldValue = {
      hospitalName: hospital.hospitalName,
      city: hospital.city,
      address: hospital.address,
      phone: hospital.phone
    };

    if (hospitalName !== undefined) {
      if (
        typeof hospitalName !== "string" ||
        !hospitalName.trim()
      ) {
        return res.status(400).json({
          success: false,
          message: "Hospital name cannot be empty"
        });
      }

      hospital.hospitalName = hospitalName.trim();
    }

    if (address !== undefined) {
      if (
        typeof address !== "string" ||
        !address.trim()
      ) {
        return res.status(400).json({
          success: false,
          message: "Address cannot be empty"
        });
      }

      hospital.address = address.trim();
    }

    if (phone !== undefined) {
      if (
        typeof phone !== "string" ||
        !phone.trim()
      ) {
        return res.status(400).json({
          success: false,
          message: "Phone number cannot be empty"
        });
      }

      hospital.phone = phone.trim();
    }

    if (city !== undefined) {
      const cityExists = await City.findOne({
        _id: city,
        isActive: true
      });

      if (!cityExists) {
        return res.status(400).json({
          success: false,
          message: "Invalid or inactive city"
        });
      }

      hospital.city = city;
    }

    await hospital.save();

    const newValue = {
      hospitalName: hospital.hospitalName,
      city: hospital.city,
      address: hospital.address,
      phone: hospital.phone
    };

    await createAuditLog({
      userId: req.user._id,
      action: "HOSPITAL_PROFILE_UPDATED",
      entityType: "Hospital",
      entityId: hospital._id,
      oldValue,
      newValue,
      ipAddress: req.ip
    });

    const updatedHospital = await Hospital.findById(hospital._id)
      .populate("city", "name province")
      .select("-licenceFile");

    return res.status(200).json({
      success: true,
      message: "Hospital profile updated successfully",
      hospital: updatedHospital
    });

  } catch (error) {
    console.error("Update Hospital Profile Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update hospital profile"
    });
  }
};

// Upload Hospital Licence PDF
const uploadHospitalLicence = async (req, res) => {
  let uploadedFilePath = req.file
    ? `/uploads/${req.file.filename}`
    : null;

  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Please select a valid PDF licence file"
      });
    }

    const hospital = await Hospital.findOne({
      userId: req.user._id
    });

    if (!hospital) {
      deleteUploadedFile(uploadedFilePath);

      return res.status(404).json({
        success: false,
        message: "Hospital profile not found. Create your profile first."
      });
    }

    if (hospital.verificationStatus === "approved") {
      deleteUploadedFile(uploadedFilePath);

      return res.status(400).json({
        success: false,
        message: "Your hospital is already approved. Contact admin if you need to replace your licence."
      });
    }

    const oldLicenceFile = hospital.licenceFile;
    const oldVerificationStatus = hospital.verificationStatus;

    hospital.licenceFile = uploadedFilePath;

    // Rejected profiles return to pending after a new licence upload
    if (hospital.verificationStatus === "rejected") {
      hospital.verificationStatus = "pending";
    }

    await hospital.save();

    // Database now owns this uploaded file.
    // Do not delete it if a later audit operation fails.
    uploadedFilePath = null;

    await createAuditLog({
      userId: req.user._id,
      action: "HOSPITAL_LICENCE_UPLOADED",
      entityType: "Hospital",
      entityId: hospital._id,
      oldValue: {
        licenceUploaded: Boolean(oldLicenceFile),
        verificationStatus: oldVerificationStatus
      },
      newValue: {
        licenceUploaded: true,
        verificationStatus: hospital.verificationStatus
      },
      ipAddress: req.ip
    });

    // Delete the previous file only after successful replacement
    if (oldLicenceFile) {
      deleteUploadedFile(oldLicenceFile);
    }

    return res.status(200).json({
      success: true,
      message: "Hospital licence uploaded successfully. Your profile is awaiting admin verification.",
      licenceUploaded: true,
      verificationStatus: hospital.verificationStatus
    });

  } catch (error) {
    // Delete only if the new file was NOT saved in the database
    if (uploadedFilePath) {
      deleteUploadedFile(uploadedFilePath);
    }

    console.error("Hospital Licence Upload Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to upload hospital licence"
    });
  }
};

module.exports = {
  createHospitalProfile,
  getHospitalProfile,
  updateHospitalProfile,
  uploadHospitalLicence
};