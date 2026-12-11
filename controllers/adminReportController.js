const BloodRequest = require("../models/BloodRequest");
const Donation = require("../models/Donation");
const BloodInventory = require("../models/BloodInventory");

const { sendCSV } = require("../utils/csvExport");

// Helper: safely get a populated or unpopulated reference value
const getReferenceName = (reference) => {
  if (!reference) return "";

  if (typeof reference === "object") {
    return (
      reference.name ||
      reference.hospitalName ||
      reference.fullName ||
      reference._id ||
      ""
    );
  }

  return reference;
};

// Export Blood Requests Report
const exportBloodRequestsCSV = async (req, res) => {
  try {
    const requests = await BloodRequest.find({})
      .populate("hospitalId", "hospitalName")
      .sort({ createdAt: -1 })
      .lean();

    const columns = [
      { label: "Request ID", value: (row) => row._id },
      {
        label: "Hospital",
        value: (row) => getReferenceName(row.hospitalId)
      },
      { label: "Blood Group", value: "bloodGroup" },
      { label: "Units Needed", value: "unitsNeeded" },
      { label: "Units Accepted", value: "unitsAccepted" },
      { label: "Units Fulfilled", value: "unitsFulfilled" },
      { label: "Urgency", value: "urgency" },
      { label: "Status", value: "status" },
      { label: "Required By", value: (row) =>
        row.requiredBy ? new Date(row.requiredBy).toISOString() : ""
      },
      { label: "Created At", value: (row) =>
        row.createdAt ? new Date(row.createdAt).toISOString() : ""
      }
    ];

    return sendCSV(
      res,
      requests,
      columns,
      "donornexa-blood-requests.csv"
    );

  } catch (error) {
    console.error("Export Blood Requests Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to export blood requests"
    });
  }
};

// Export Donations Report
const exportDonationsCSV = async (req, res) => {
  try {
    const donations = await Donation.find({})
      .populate({
        path: "donorId",
        select: "bloodGroup userId",
        populate: { path: "userId", select: "name email" }
      })
      .populate("hospitalId", "hospitalName")
      .sort({ createdAt: -1 })
      .lean();

    const columns = [
      { label: "Donation ID", value: (row) => row._id },
      {
        label: "Donor",
        value: (row) =>
          row.donorId?.userId?.name ||
          row.donorId?.userId?.email ||
          String(row.donorId?._id || "")
      },
      {
        label: "Hospital",
        value: (row) => getReferenceName(row.hospitalId)
      },
      { label: "Blood Group", value: (row) => row.donorId?.bloodGroup || "" },
      { label: "Units", value: "units" },
      { label: "Created At", value: (row) =>
        row.createdAt ? new Date(row.createdAt).toISOString() : ""
      }
    ];

    return sendCSV(
      res,
      donations,
      columns,
      "donornexa-donations.csv"
    );

  } catch (error) {
    console.error("Export Donations Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to export donations"
    });
  }
};

// Export Blood Inventory Report
const exportInventoryCSV = async (req, res) => {
  try {
    const inventory = await BloodInventory.find({})
      .populate("hospitalId", "hospitalName")
      .sort({ createdAt: -1 })
      .lean();

    const columns = [
      { label: "Inventory ID", value: (row) => row._id },
      {
        label: "Hospital",
        value: (row) => getReferenceName(row.hospitalId)
      },
      { label: "Blood Group", value: "bloodGroup" },
      { label: "Units Available", value: "unitsAvailable" },
      { label: "Created At", value: (row) =>
        row.createdAt ? new Date(row.createdAt).toISOString() : ""
      },
      { label: "Updated At", value: (row) =>
        row.updatedAt ? new Date(row.updatedAt).toISOString() : ""
      }
    ];

    return sendCSV(
      res,
      inventory,
      columns,
      "donornexa-blood-inventory.csv"
    );

  } catch (error) {
    console.error("Export Inventory Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to export blood inventory"
    });
  }
};

module.exports = {
  exportBloodRequestsCSV,
  exportDonationsCSV,
  exportInventoryCSV
};