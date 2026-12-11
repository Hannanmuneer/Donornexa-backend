// Admin extras (CEP 4.4): all hospitals with search/filter/sort/pagination,
// users CSV export and full audit-log CSV export.
const Hospital = require("../models/Hospital");
const User = require("../models/User");
const AuditLog = require("../models/AuditLog");
const { sendCSV } = require("../utils/csvExport");

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// GET /api/admin/hospitals?status=&search=&sortBy=&order=&page=&limit=
const getAllHospitals = async (req, res) => {
  try {
    const { status, search } = req.query;
    const page = Math.max(parseInt(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 10, 1), 50);

    const filter = {};

    if (["pending", "approved", "rejected"].includes(status)) {
      filter.verificationStatus = status;
    }

    if (typeof search === "string" && search.trim()) {
      const safe = escapeRegex(search.trim());
      filter.$or = [
        { hospitalName: { $regex: safe, $options: "i" } },
        { licenceNo: { $regex: safe, $options: "i" } }
      ];
    }

    const sortable = ["createdAt", "hospitalName", "trustScore", "verificationStatus"];
    const sortBy = sortable.includes(req.query.sortBy) ? req.query.sortBy : "createdAt";
    const order = req.query.order === "asc" ? 1 : -1;

    const [hospitals, totalHospitals] = await Promise.all([
      Hospital.find(filter)
        .populate("userId", "name email status")
        .populate("city", "name province")
        .select("-licenceFile")
        .sort({ [sortBy]: order })
        .skip((page - 1) * limit)
        .limit(limit),
      Hospital.countDocuments(filter)
    ]);

    return res.status(200).json({
      success: true,
      count: hospitals.length,
      totalHospitals,
      currentPage: page,
      totalPages: Math.ceil(totalHospitals / limit),
      hospitals
    });
  } catch (error) {
    console.error("Get All Hospitals Error:", error);
    return res.status(500).json({ success: false, message: "Unable to fetch hospitals" });
  }
};

// GET /api/admin/reports/users
const exportUsersCSV = async (req, res) => {
  try {
    const users = await User.find({ role: { $in: ["donor", "hospital"] } })
      .select("name email role status createdAt")
      .sort({ createdAt: -1 })
      .limit(10000)
      .lean();

    return sendCSV(
      res,
      users,
      [
        { label: "Name", value: (u) => u.name },
        { label: "Email", value: (u) => u.email },
        { label: "Role", value: (u) => u.role },
        { label: "Status", value: (u) => u.status },
        { label: "Registered", value: (u) => u.createdAt?.toISOString() }
      ],
      `users-${new Date().toISOString().slice(0, 10)}.csv`
    );
  } catch (error) {
    console.error("Export Users CSV Error:", error);
    return res.status(500).json({ success: false, message: "Unable to export users" });
  }
};

// GET /api/admin/reports/audit-logs
const exportAuditLogsCSV = async (req, res) => {
  try {
    const logs = await AuditLog.find()
      .populate("userId", "name email role")
      .sort({ createdAt: -1 })
      .limit(10000)
      .lean();

    return sendCSV(
      res,
      logs,
      [
        { label: "Time", value: (l) => l.createdAt?.toISOString() },
        { label: "User", value: (l) => l.userId?.email || "system" },
        { label: "Role", value: (l) => l.userId?.role || "" },
        { label: "Action", value: (l) => l.action },
        { label: "Entity", value: (l) => l.entityType },
        { label: "Entity ID", value: (l) => String(l.entityId) },
        { label: "Old Value", value: (l) => JSON.stringify(l.oldValue) },
        { label: "New Value", value: (l) => JSON.stringify(l.newValue) },
        { label: "IP", value: (l) => l.ipAddress }
      ],
      `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`
    );
  } catch (error) {
    console.error("Export Audit Logs CSV Error:", error);
    return res.status(500).json({ success: false, message: "Unable to export audit logs" });
  }
};

module.exports = { getAllHospitals, exportUsersCSV, exportAuditLogsCSV };
