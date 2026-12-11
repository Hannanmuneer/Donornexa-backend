const express = require("express");
const router = express.Router();

const {
  protect,
  authorizeRoles
} = require("../middleware/authMiddleware");

const requireHospitalLicence = require("../middleware/requireHospitalLicence");

const {
  getHospitalLicence
} = require("../controllers/adminHospitalLicenceController");

const {
  getAllCities,
  createCity,
  updateCity,
  updateCityStatus
} = require("../controllers/adminCityController");

const {
  exportBloodRequestsCSV,
  exportDonationsCSV,
  exportInventoryCSV
} = require("../controllers/adminReportController");

const {
  getAllHospitals,
  exportUsersCSV,
  exportAuditLogsCSV
} = require("../controllers/adminExtraController");

const {
  getWeeklyRequestAnalytics,
  getBloodGroupAnalytics,
  getFulfillmentAnalytics
} = require("../controllers/adminAnalyticsController");

const {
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
} = require("../controllers/adminController");

// Protect all admin routes
router.use(protect);
router.use(authorizeRoles("admin"));

// Dashboard
router.get("/dashboard", getDashboardStats);
router.get("/recent-activities", getRecentActivities);

// Analytics
router.get("/analytics/weekly-requests", getWeeklyRequestAnalytics);
router.get("/analytics/blood-groups", getBloodGroupAnalytics);
router.get("/analytics/fulfillment", getFulfillmentAnalytics);

// User Management
router.get("/users", getAllUsers);
router.patch("/users/:userId/status", updateUserStatus);

// Blood Request Management
router.get("/blood-requests", getAllBloodRequests);
router.get(
  "/blood-requests/:requestId",
  getAdminBloodRequestDetails
);
router.patch(
  "/blood-requests/:requestId/cancel",
  adminCancelBloodRequest
);

// Blood Inventory
router.get("/inventory", getAllBloodInventory);

// Donations
router.get("/donations", getAllDonations);

// Audit Logs
router.get("/audit-logs", getAllAuditLogs);

// Hospital Verification
router.get("/hospitals", getAllHospitals);
router.get("/hospitals/pending", getPendingHospitals);

router.get(
  "/hospitals/:hospitalId/licence",
  getHospitalLicence
);

router.put(
  "/hospitals/:hospitalId/approve",
  requireHospitalLicence,
  approveHospital
);

router.put(
  "/hospitals/:hospitalId/reject",
  rejectHospital
);

// City Management
router.get("/cities", getAllCities);
router.post("/cities", createCity);
router.put("/cities/:cityId", updateCity);
router.patch("/cities/:cityId/status", updateCityStatus);

// CSV Reports
router.get("/reports/blood-requests", exportBloodRequestsCSV);
router.get("/reports/donations", exportDonationsCSV);
router.get("/reports/inventory", exportInventoryCSV);
router.get("/reports/users", exportUsersCSV);
router.get("/reports/audit-logs", exportAuditLogsCSV);

// System Settings
router.get("/settings", getSystemSettings);
router.put("/settings", updateSystemSettings);

module.exports = router;