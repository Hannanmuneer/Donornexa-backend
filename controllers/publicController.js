const BloodRequest = require("../models/BloodRequest");
const User = require("../models/User");
const City = require("../models/City");
const Donation = require("../models/Donation");

// GET PUBLIC LANDING PAGE STATISTICS
const getPublicStatistics = async (req, res) => {
  try {
    const now = new Date();

    const [
      activeRequests,
      registeredDonors,
      fulfilledUnits
    ] = await Promise.all([
      BloodRequest.countDocuments({
        status: {
          $in: ["open", "partially_fulfilled"]
        },
        requiredBy: {
          $gt: now
        }
      }),

      User.countDocuments({
        role: "donor"
      }),

      Donation.aggregate([
        {
          $group: {
            _id: null,
            totalUnits: {
              $sum: "$units"
            }
          }
        }
      ])
    ]);

    return res.status(200).json({
      success: true,

      statistics: {
        activeRequests,
        registeredDonors,
        unitsFulfilled:
          fulfilledUnits[0]?.totalUnits || 0
      },

      generatedAt: now
    });

  } catch (error) {
    console.error(
      "Public Statistics Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Unable to load public statistics"
    });
  }
};


// GET PUBLIC ACTIVE EMERGENCY BOARD
const getPublicActiveEmergencies = async (req, res) => {
  try {
    const now = new Date();

    const requests = await BloodRequest.find({
      status: {
        $in: ["open", "partially_fulfilled"]
      },

      requiredBy: {
        $gt: now
      }
    })
      .select(
        "bloodGroup urgency requiredBy hospitalId"
      )
      .populate({
        path: "hospitalId",

        match: {
          verificationStatus: "approved"
        },

        select: "city",

        populate: {
          path: "city",
          select: "name province"
        }
      })
      .sort({
        requiredBy: 1
      })
      .lean();

    // Critical first, then Urgent, then Normal (alphabetical sort is wrong).
    const URGENCY_ORDER = { Critical: 0, Urgent: 1, Normal: 2 };

    requests.sort(
      (a, b) =>
        URGENCY_ORDER[a.urgency] - URGENCY_ORDER[b.urgency] ||
        new Date(a.requiredBy) - new Date(b.requiredBy)
    );

    // Do not include requests belonging to unverified hospitals.
    const activeEmergencies = requests
      .filter(request => request.hospitalId?.city)
      .map(request => ({
        requestId: request._id,

        bloodGroup: request.bloodGroup,

        city: request.hospitalId.city.name,

        province: request.hospitalId.city.province,

        urgency: request.urgency,

        countdownSeconds: Math.max(
          0,
          Math.floor(
            (
              new Date(request.requiredBy).getTime() -
              now.getTime()
            ) / 1000
          )
        )
      }));

    return res.status(200).json({
      success: true,

      count: activeEmergencies.length,

      emergencies: activeEmergencies,

      generatedAt: now
    });

  } catch (error) {
    console.error(
      "Public Emergency Board Error:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Unable to load active emergencies"
    });
  }
};


// GET ACTIVE CITIES (needed by donor and hospital registration forms)
const getPublicCities = async (req, res) => {
  try {
    const cities = await City.find({ isActive: true })
      .select("name province")
      .sort({ province: 1, name: 1 })
      .lean();

    return res.status(200).json({
      success: true,
      count: cities.length,
      cities
    });
  } catch (error) {
    console.error("Public Cities Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load cities"
    });
  }
};

module.exports = {
  getPublicCities,
  getPublicStatistics,
  getPublicActiveEmergencies
};