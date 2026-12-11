
const Hospital = require("../models/Hospital");
const User = require("../models/User");
const BloodRequest = require("../models/BloodRequest");
const Donation = require("../models/Donation");
const BloodInventory = require("../models/BloodInventory");
const AuditLog = require("../models/AuditLog");
const createAuditLog = require("../utils/auditLogHelper");
const Settings = require("../models/Settings");

// Get Admin Dashboard Statistics
const getDashboardStats = async (req, res) => {
  try {
    const [
      totalDonors,
      totalHospitals,
      pendingHospitals,
      approvedHospitals,
      rejectedHospitals,
      totalBloodRequests,
      activeBloodRequests,
      fulfilledBloodRequests,
      cancelledBloodRequests,
      totalDonations,
      donationUnits,
      inventoryUnits,
    ] = await Promise.all([
      User.countDocuments({ role: "donor" }),
      Hospital.countDocuments(),
      Hospital.countDocuments({ verificationStatus: "pending" }),
      Hospital.countDocuments({ verificationStatus: "approved" }),
      Hospital.countDocuments({ verificationStatus: "rejected" }),
      BloodRequest.countDocuments(),
      BloodRequest.countDocuments({
        status: { $in: ["open", "partially_fulfilled"] },
      }),
      BloodRequest.countDocuments({ status: "fulfilled" }),
      BloodRequest.countDocuments({ status: "cancelled" }),
      Donation.countDocuments(),
      Donation.aggregate([
        {
          $group: {
            _id: null,
            total: { $sum: "$units" },
          },
        },
      ]),
      BloodInventory.aggregate([
        {
          $group: {
            _id: null,
            total: { $sum: "$unitsAvailable" },
          },
        },
      ]),
    ]);

    return res.status(200).json({
      success: true,
      message: "Admin dashboard statistics fetched successfully",
      stats: {
        donors: {
          total: totalDonors,
        },
        hospitals: {
          total: totalHospitals,
          pending: pendingHospitals,
          approved: approvedHospitals,
          rejected: rejectedHospitals,
        },
        bloodRequests: {
          total: totalBloodRequests,
          active: activeBloodRequests,
          fulfilled: fulfilledBloodRequests,
          cancelled: cancelledBloodRequests,
        },
        donations: {
          total: totalDonations,
          totalUnits: donationUnits[0]?.total || 0,
        },
        inventory: {
          totalUnits: inventoryUnits[0]?.total || 0,
        },
      },
    });
  } catch (error) {
    console.error("Admin Dashboard Stats Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch dashboard statistics",
    });
  }
};

// Get All Pending Hospitals
const getPendingHospitals = async (req, res) => {
  try {
    const hospitals = await Hospital.find({
      verificationStatus: "pending",
    })
      .populate("userId", "name email status")
      .populate("city", "name province")
      .select("-licenceFile")
      .sort({ createdAt: -1 });

    return res.status(200).json({
      success: true,
      count: hospitals.length,
      hospitals,
    });
  } catch (error) {
    console.error("Get Pending Hospitals Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch pending hospitals",
    });
  }
};

// Approve Hospital + Audit Log
const approveHospital = async (req, res) => {
  try {
    const { hospitalId } = req.params;

    const hospital = await Hospital.findOneAndUpdate(
      {
        _id: hospitalId,
        verificationStatus: "pending",
      },
      {
        verificationStatus: "approved",
      },
      {
        returnDocument: "after",
        runValidators: true,
      }
    )
      .populate("userId", "name email")
      .populate("city", "name province")
      .select("-licenceFile");

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Pending hospital not found",
      });
    }

    // Create Audit Log
    await createAuditLog({
      userId: req.user._id,
      action: "HOSPITAL_APPROVED",
      entityType: "Hospital",
      entityId: hospital._id,
      oldValue: {
        verificationStatus: "pending",
      },
      newValue: {
        verificationStatus: "approved",
      },
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: "Hospital approved successfully",
      hospital,
    });
  } catch (error) {
    console.error("Approve Hospital Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to approve hospital",
    });
  }
};

// Reject Hospital + Audit Log
const rejectHospital = async (req, res) => {
  try {
    const { hospitalId } = req.params;

    const hospital = await Hospital.findOneAndUpdate(
      {
        _id: hospitalId,
        verificationStatus: "pending",
      },
      {
        verificationStatus: "rejected",
      },
      {
        returnDocument: "after",
        runValidators: true,
      }
    )
      .populate("userId", "name email")
      .populate("city", "name province")
      .select("-licenceFile");

    if (!hospital) {
      return res.status(404).json({
        success: false,
        message: "Pending hospital not found",
      });
    }

    // Create Audit Log
    await createAuditLog({
      userId: req.user._id,
      action: "HOSPITAL_REJECTED",
      entityType: "Hospital",
      entityId: hospital._id,
      oldValue: {
        verificationStatus: "pending",
      },
      newValue: {
        verificationStatus: "rejected",
      },
      ipAddress: req.ip,
    });

    return res.status(200).json({
      success: true,
      message: "Hospital rejected successfully",
      hospital,
    });
  } catch (error) {
    console.error("Reject Hospital Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to reject hospital",
    });
  }
};

// Get Recent Admin Dashboard Activities
const getRecentActivities = async (req, res) => {
  try {
    const [bloodRequests, donations, hospitalVerifications] =
      await Promise.all([
        BloodRequest.find()
          .populate("hospitalId", "hospitalName")
          .sort({ createdAt: -1 })
          .limit(5),

        Donation.find()
          .populate("donorId", "bloodGroup")
          .populate("hospitalId", "hospitalName")
          .sort({ createdAt: -1 })
          .limit(5),

        Hospital.find({
          verificationStatus: { $in: ["approved", "rejected"] },
        })
          .populate("userId", "name email")
          .populate("city", "name province")
          .select("-licenceFile")
          .sort({ updatedAt: -1 })
          .limit(5),
      ]);

    return res.status(200).json({
      success: true,
      message: "Recent activities fetched successfully",
      activities: {
        bloodRequests,
        donations,
        hospitalVerifications,
      },
    });
  } catch (error) {
    console.error("Get Recent Activities Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch recent activities",
    });
  }
};

// Get All Users
const getAllUsers = async (req, res) => {
  try {
    const { role, status, search } = req.query;

    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 50);

    const filter = {
      role: { $in: ["donor", "hospital"] },
    };

    if (role && ["donor", "hospital"].includes(role)) {
      filter.role = role;
    }

    if (status && ["active", "blocked"].includes(status)) {
      filter.status = status;
    }

    if (search && search.trim()) {
      const safeSearch = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

      filter.$or = [
        { name: { $regex: safeSearch, $options: "i" } },
        { email: { $regex: safeSearch, $options: "i" } },
      ];
    }

    const [users, totalUsers] = await Promise.all([
      User.find(filter)
        .select("name email role status createdAt")
        .sort({
          [["name", "email", "role", "status", "createdAt"].includes(req.query.sortBy)
            ? req.query.sortBy
            : "createdAt"]: req.query.order === "asc" ? 1 : -1,
        })
        .skip((page - 1) * limit)
        .limit(limit),

      User.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: users.length,
      totalUsers,
      currentPage: page,
      totalPages: Math.ceil(totalUsers / limit),
      users,
    });
  } catch (error) {
    console.error("Get All Users Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch users",
    });
  }
};

// Block or Unblock User
const updateUserStatus = async (req, res) => {
  try {
    const { userId } = req.params;
    const { status } = req.body || {};

    if (!["active", "blocked"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Status must be active or blocked",
      });
    }

    if (!require("mongoose").isValidObjectId(userId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    const previousUser = await User.findOne({
      _id: userId,
      role: { $in: ["donor", "hospital"] },
    }).select("status");

    const user = await User.findOneAndUpdate(
      {
        _id: userId,
        role: { $in: ["donor", "hospital"] },
      },
      {
        status,
      },
      {
        returnDocument: "after",
        runValidators: true,
      }
    ).select("name email role status");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "Donor or hospital user not found",
      });
    }

    await createAuditLog({
      userId: req.user._id,
      action: status === "blocked" ? "USER_BLOCKED" : "USER_UNBLOCKED",
      entityType: "User",
      entityId: user._id,
      oldValue: { status: previousUser ? previousUser.status : null },
      newValue: { status },
      ipAddress: req.ip || "",
    });

    return res.status(200).json({
      success: true,
      message: `User ${status} successfully`,
      user,
    });
  } catch (error) {
    console.error("Update User Status Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update user status",
    });
  }
};

// Get All Blood Requests
const getAllBloodRequests = async (req, res) => {
  try {
    const { bloodGroup, urgency, status } = req.query;

    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 50);

    const filter = {};

    if (bloodGroup) filter.bloodGroup = bloodGroup;
    if (urgency) filter.urgency = urgency;
    if (status) filter.status = status;

    const [bloodRequests, totalRequests] = await Promise.all([
      BloodRequest.find(filter)
        .populate("hospitalId", "hospitalName verificationStatus")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),

      BloodRequest.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: bloodRequests.length,
      totalRequests,
      currentPage: page,
      totalPages: Math.ceil(totalRequests / limit),
      bloodRequests,
    });
  } catch (error) {
    console.error("Get All Blood Requests Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch blood requests",
    });
  }
};

// Get Single Blood Request
const getAdminBloodRequestDetails = async (req, res) => {
  try {
    const { requestId } = req.params;

    if (!require("mongoose").isValidObjectId(requestId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid blood request ID",
      });
    }

    const bloodRequest = await BloodRequest.findById(requestId).populate(
      "hospitalId",
      "hospitalName verificationStatus city address phone"
    );

    if (!bloodRequest) {
      return res.status(404).json({
        success: false,
        message: "Blood request not found",
      });
    }

    return res.status(200).json({
      success: true,
      bloodRequest,
    });
  } catch (error) {
    console.error("Get Blood Request Details Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch blood request details",
    });
  }
};

// Cancel Blood Request by Admin
const adminCancelBloodRequest = async (req, res) => {
  let session;

  try {
    const { requestId } = req.params;
    const mongoose = require("mongoose");
    const RequestMatch = require("../models/RequestMatch");

    if (!mongoose.isValidObjectId(requestId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid blood request ID",
      });
    }

    session = await mongoose.startSession();

    let updatedRequest;
    let oldStatus;
    let cancelledMatches = [];

    // Transaction: cancel request, release reserved units and close matches together.
    await session.withTransaction(async () => {
      const bloodRequest = await BloodRequest.findById(requestId).session(session);

      if (!bloodRequest) {
        const error = new Error("Blood request not found");
        error.statusCode = 404;
        throw error;
      }

      if (!["open", "partially_fulfilled"].includes(bloodRequest.status)) {
        const error = new Error("This blood request cannot be cancelled");
        error.statusCode = 400;
        throw error;
      }

      oldStatus = bloodRequest.status;

      const activeMatches = await RequestMatch.find({
        requestId: bloodRequest._id,
        status: { $in: ["notified", "accepted"] },
      }).session(session);

      updatedRequest = await BloodRequest.findOneAndUpdate(
        {
          _id: bloodRequest._id,
          status: { $in: ["open", "partially_fulfilled"] },
        },
        { $set: { status: "cancelled", unitsAccepted: 0 } },
        { returnDocument: "after", session }
      );

      if (!updatedRequest) {
        const error = new Error("This blood request was already updated");
        error.statusCode = 409;
        throw error;
      }

      if (activeMatches.length > 0) {
        await RequestMatch.updateMany(
          { _id: { $in: activeMatches.map((m) => m._id) } },
          { $set: { status: "cancelled", respondedAt: new Date() } },
          { session }
        );
      }

      cancelledMatches = activeMatches.map((m) => ({
        _id: m._id,
        oldStatus: m.status,
        donorId: m.donorId,
      }));
    });

    await createAuditLog({
      userId: req.user._id,
      action: "ADMIN_CANCELLED_BLOOD_REQUEST",
      entityType: "BloodRequest",
      entityId: updatedRequest._id,
      oldValue: { status: oldStatus },
      newValue: {
        status: "cancelled",
        cancelledMatches: cancelledMatches.length,
      },
      ipAddress: req.ip || "",
    });

    for (const match of cancelledMatches) {
      try {
        await createAuditLog({
          userId: req.user._id,
          action: "REQUEST_MATCH_CANCELLED_BY_ADMIN",
          entityType: "RequestMatch",
          entityId: match._id,
          oldValue: { status: match.oldStatus },
          newValue: { status: "cancelled" },
          ipAddress: req.ip || "",
        });
      } catch (auditError) {
        console.error("Match cancel audit failed:", auditError.message);
      }
    }

    return res.status(200).json({
      success: true,
      message: "Blood request cancelled successfully",
      cancelledMatches: cancelledMatches.length,
      bloodRequest: updatedRequest,
    });
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Admin Cancel Blood Request Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to cancel blood request",
    });
  } finally {
    if (session) {
      await session.endSession();
    }
  }
};

// Get All Hospitals Blood Inventory
const getAllBloodInventory = async (req, res) => {
  try {
    const { bloodGroup, hospitalId } = req.query;

    const validBloodGroups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

    if (bloodGroup && !validBloodGroups.includes(bloodGroup)) {
      return res.status(400).json({
        success: false,
        message: "Invalid blood group",
      });
    }

    if (hospitalId && !require("mongoose").isValidObjectId(hospitalId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid hospital ID",
      });
    }

    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 50);

    const filter = {};

    if (bloodGroup) filter.bloodGroup = bloodGroup;
    if (hospitalId) filter.hospitalId = hospitalId;

    const [inventory, totalRecords] = await Promise.all([
      BloodInventory.find(filter)
        .populate("hospitalId", "hospitalName verificationStatus")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),

      BloodInventory.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: inventory.length,
      totalRecords,
      currentPage: page,
      totalPages: Math.ceil(totalRecords / limit),
      inventory,
    });
  } catch (error) {
    console.error("Get All Blood Inventory Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch blood inventory",
    });
  }
};

// Get All Donations
const getAllDonations = async (req, res) => {
  try {
    const { hospitalId, donorId } = req.query;

    if (hospitalId && !require("mongoose").isValidObjectId(hospitalId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid hospital ID",
      });
    }

    if (donorId && !require("mongoose").isValidObjectId(donorId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid donor ID",
      });
    }

    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 50);

    const filter = {};

    if (hospitalId) filter.hospitalId = hospitalId;
    if (donorId) filter.donorId = donorId;

    const [donations, totalDonations] = await Promise.all([
      Donation.find(filter)
        .populate("donorId", "bloodGroup")
        .populate("hospitalId", "hospitalName verificationStatus")
        .populate("verifiedBy", "name email")
        .populate({
          path: "matchId",
          populate: {
            path: "requestId",
            select: "bloodGroup urgency ward status",
          },
        })
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),

      Donation.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: donations.length,
      totalDonations,
      currentPage: page,
      totalPages: Math.ceil(totalDonations / limit),
      donations,
    });
  } catch (error) {
    console.error("Get All Donations Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch donations",
    });
  }
};

// Get All Audit Logs
const getAllAuditLogs = async (req, res) => {
  try {
    const { action, entityType, userId } = req.query;

    if (userId && !require("mongoose").isValidObjectId(userId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid user ID",
      });
    }

    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 50);

    const filter = {};

    if (action) filter.action = action;
    if (entityType) filter.entityType = entityType;
    if (userId) filter.userId = userId;

    const [logs, totalLogs] = await Promise.all([
      AuditLog.find(filter)
        .populate("userId", "name email role")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit),

      AuditLog.countDocuments(filter),
    ]);

    return res.status(200).json({
      success: true,
      count: logs.length,
      totalLogs,
      currentPage: page,
      totalPages: Math.ceil(totalLogs / limit),
      auditLogs: logs,
    });
  } catch (error) {
    console.error("Get All Audit Logs Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch audit logs",
    });
  }
};
// Get System Settings
const getSystemSettings = async (req, res) => {
  try {
    const [cooldownSetting, topNSetting] = await Promise.all([
      Settings.findOne({ key: "donationCooldownDays" }),
      Settings.findOne({ key: "topNotificationCount" })
    ]);

    return res.status(200).json({
      success: true,
      settings: {
        donationCooldownDays: cooldownSetting
          ? cooldownSetting.value
          : 90,

        topNotificationCount: topNSetting
          ? topNSetting.value
          : 10
      }
    });

  } catch (error) {
    console.error("Get System Settings Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch system settings"
    });
  }
};


// Update System Settings
const updateSystemSettings = async (req, res) => {
  try {
    const {
      donationCooldownDays,
      topNotificationCount
    } = req.body || {};

    const allowedFields = [
      "donationCooldownDays",
      "topNotificationCount"
    ];

    const receivedFields = Object.keys(req.body || {});

    // Reject empty or unsupported settings
    if (
      receivedFields.length === 0 ||
      receivedFields.some(field => !allowedFields.includes(field))
    ) {
      return res.status(400).json({
        success: false,
        message: "Provide at least one valid system setting"
      });
    }

    // Validate Cooldown if Provided
    if (
      donationCooldownDays !== undefined &&
      (
        !Number.isInteger(donationCooldownDays) ||
        donationCooldownDays < 1 ||
        donationCooldownDays > 365
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Cooldown must be a whole number between 1 and 365 days"
      });
    }

    // Validate Top-N if Provided
    if (
      topNotificationCount !== undefined &&
      (
        !Number.isInteger(topNotificationCount) ||
        topNotificationCount < 1 ||
        topNotificationCount > 100
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Top notification count must be a whole number between 1 and 100"
      });
    }

    const updatedValues = {};

    // Update Cooldown Setting
    if (donationCooldownDays !== undefined) {
      const oldSetting = await Settings.findOne({
        key: "donationCooldownDays"
      });

      const updatedSetting = await Settings.findOneAndUpdate(
        { key: "donationCooldownDays" },
        {
          $set: {
            value: donationCooldownDays,
            description:
              "Minimum software waiting period between recorded donations",
            updatedBy: req.user._id
          }
        },
        {
          returnDocument: "after",
          upsert: true,
          runValidators: true,
          setDefaultsOnInsert: true
        }
      );

      updatedValues.donationCooldownDays = updatedSetting.value;

      await createAuditLog({
        userId: req.user._id,
        action: "SYSTEM_SETTING_UPDATED",
        entityType: "Settings",
        entityId: updatedSetting._id,
        oldValue: {
          donationCooldownDays: oldSetting
            ? oldSetting.value
            : 90
        },
        newValue: {
          donationCooldownDays: updatedSetting.value
        },
        ipAddress: req.ip
      });
    }

    // Update Top-N Notification Setting
    if (topNotificationCount !== undefined) {
      const oldSetting = await Settings.findOne({
        key: "topNotificationCount"
      });

      const updatedSetting = await Settings.findOneAndUpdate(
        { key: "topNotificationCount" },
        {
          $set: {
            value: topNotificationCount,
            description:
              "Maximum number of highest-ranked donors to notify for normal blood requests",
            updatedBy: req.user._id
          }
        },
        {
          returnDocument: "after",
          upsert: true,
          runValidators: true,
          setDefaultsOnInsert: true
        }
      );

      updatedValues.topNotificationCount = updatedSetting.value;

      await createAuditLog({
        userId: req.user._id,
        action: "SYSTEM_SETTING_UPDATED",
        entityType: "Settings",
        entityId: updatedSetting._id,
        oldValue: {
          topNotificationCount: oldSetting
            ? oldSetting.value
            : 10
        },
        newValue: {
          topNotificationCount: updatedSetting.value
        },
        ipAddress: req.ip
      });
    }

    return res.status(200).json({
      success: true,
      message: "System settings updated successfully",
      settings: updatedValues
    });

  } catch (error) {
    console.error("Update System Settings Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update system settings"
    });
  }
};


module.exports = {
  getDashboardStats,
  getRecentActivities,
  getAllUsers,
  updateUserStatus,
  getAllBloodRequests,
  getAdminBloodRequestDetails,
  adminCancelBloodRequest,
  getAllBloodInventory,
  getAllDonations,
  getAllAuditLogs,
  getPendingHospitals,
  approveHospital,
  rejectHospital,
  getSystemSettings,
  updateSystemSettings
};