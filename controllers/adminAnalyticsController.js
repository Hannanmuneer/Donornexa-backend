const BloodRequest = require("../models/BloodRequest");
const BloodInventory = require("../models/BloodInventory");

// Get Weekly Blood Request Analytics
const getWeeklyRequestAnalytics = async (req, res) => {
  try {
    const twelveWeeksAgo = new Date();
    twelveWeeksAgo.setDate(twelveWeeksAgo.getDate() - 84);

    const analytics = await BloodRequest.aggregate([
      {
        $match: {
          createdAt: { $gte: twelveWeeksAgo }
        }
      },
      {
        $group: {
          _id: {
            year: { $isoWeekYear: "$createdAt" },
            week: { $isoWeek: "$createdAt" }
          },
          totalRequests: { $sum: 1 },
          totalUnitsRequested: { $sum: "$unitsNeeded" }
        }
      },
      {
        $sort: {
          "_id.year": 1,
          "_id.week": 1
        }
      },
      {
        $project: {
          _id: 0,
          year: "$_id.year",
          week: "$_id.week",
          label: {
            $concat: [
              { $toString: "$_id.year" },
              "-W",
              {
                $cond: [
                  { $lt: ["$_id.week", 10] },
                  { $concat: ["0", { $toString: "$_id.week" }] },
                  { $toString: "$_id.week" }
                ]
              }
            ]
          },
          totalRequests: 1,
          totalUnitsRequested: 1
        }
      }
    ]);

    return res.status(200).json({
      success: true,
      message: "Weekly request analytics fetched successfully",
      analytics
    });

  } catch (error) {
    console.error("Weekly Request Analytics Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch weekly request analytics"
    });
  }
};

// Get Blood Group Demand vs Fulfilled Units
const getBloodGroupAnalytics = async (req, res) => {
  try {
    const [requestTotals, inventoryTotals] = await Promise.all([
      BloodRequest.aggregate([
        {
          $group: {
            _id: "$bloodGroup",
            totalUnitsRequested: { $sum: { $ifNull: ["$unitsNeeded", 0] } },
            totalUnitsFulfilled: { $sum: { $ifNull: ["$unitsFulfilled", 0] } },
            totalRequests: { $sum: 1 }
          }
        }
      ]),
      BloodInventory.aggregate([
        {
          $group: {
            _id: "$bloodGroup",
            totalUnitsAvailable: { $sum: { $ifNull: ["$unitsAvailable", 0] } }
          }
        }
      ])
    ]);

    const requestMap = new Map(requestTotals.map((item) => [item._id, item]));
    const inventoryMap = new Map(inventoryTotals.map((item) => [item._id, item]));
    const bloodGroups = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];

    const analytics = bloodGroups.map((bloodGroup) => {
      const requested = requestMap.get(bloodGroup) || {};
      const inventory = inventoryMap.get(bloodGroup) || {};
      return {
        bloodGroup,
        totalUnitsRequested: requested.totalUnitsRequested || 0,
        totalUnitsFulfilled: requested.totalUnitsFulfilled || 0,
        totalRequests: requested.totalRequests || 0,
        totalUnitsAvailable: inventory.totalUnitsAvailable || 0
      };
    });

    return res.status(200).json({
      success: true,
      message: "Blood group demand and inventory supply analytics fetched successfully",
      analytics
    });
  } catch (error) {
    console.error("Blood Group Analytics Error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to fetch blood group analytics"
    });
  }
};

// Get Overall Fulfillment Rate
const getFulfillmentAnalytics = async (req, res) => {
  try {
    const result = await BloodRequest.aggregate([
      {
        $group: {
          _id: null,
          totalRequests: { $sum: 1 },
          totalUnitsRequested: {
            $sum: { $ifNull: ["$unitsNeeded", 0] }
          },
          totalUnitsFulfilled: {
            $sum: { $ifNull: ["$unitsFulfilled", 0] }
          }
        }
      },
      {
        $project: {
          _id: 0,
          totalRequests: 1,
          totalUnitsRequested: 1,
          totalUnitsFulfilled: 1,
          fulfillmentRate: {
            $cond: [
              { $gt: ["$totalUnitsRequested", 0] },
              {
                $multiply: [
                  {
                    $divide: [
                      "$totalUnitsFulfilled",
                      "$totalUnitsRequested"
                    ]
                  },
                  100
                ]
              },
              0
            ]
          }
        }
      }
    ]);

    const analytics = result[0] || {
      totalRequests: 0,
      totalUnitsRequested: 0,
      totalUnitsFulfilled: 0,
      fulfillmentRate: 0
    };

    return res.status(200).json({
      success: true,
      message: "Fulfillment analytics fetched successfully",
      analytics
    });

  } catch (error) {
    console.error("Fulfillment Analytics Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch fulfillment analytics"
    });
  }
};

module.exports = {
  getWeeklyRequestAnalytics,
  getBloodGroupAnalytics,
  getFulfillmentAnalytics
};