const mongoose = require("mongoose");
const City = require("../models/City");
const createAuditLog = require("../utils/auditLogHelper");

// Get All Cities with Search, Filters and Pagination
const getAllCities = async (req, res) => {
  try {
    const {
      search = "",
      province = "",
      status = "",
      page = 1,
      limit = 10
    } = req.query;

    const currentPage = Math.max(parseInt(page, 10) || 1, 1);
    const pageLimit = Math.min(
      Math.max(parseInt(limit, 10) || 10, 1),
      100
    );

    const filter = {};

    if (search.trim()) {
      filter.name = {
        $regex: search.trim(),
        $options: "i"
      };
    }

    if (province.trim()) {
      filter.province = {
        $regex: province.trim(),
        $options: "i"
      };
    }

    if (status === "active") {
      filter.isActive = true;
    } else if (status === "inactive") {
      filter.isActive = false;
    }

    const skip = (currentPage - 1) * pageLimit;

    const [cities, totalCities] = await Promise.all([
      City.find(filter)
        .sort({ province: 1, name: 1 })
        .skip(skip)
        .limit(pageLimit),

      City.countDocuments(filter)
    ]);

    return res.status(200).json({
      success: true,
      message: "Cities fetched successfully",
      cities,
      pagination: {
        currentPage,
        limit: pageLimit,
        totalCities,
        totalPages: Math.ceil(totalCities / pageLimit)
      }
    });

  } catch (error) {
    console.error("Get All Cities Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to fetch cities"
    });
  }
};

// Create City
const createCity = async (req, res) => {
  try {
    const { name, province } = req.body;

    if (
      typeof name !== "string" ||
      !name.trim() ||
      typeof province !== "string" ||
      !province.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "City name and province are required"
      });
    }

    const cleanName = name.trim();
    const cleanProvince = province.trim();

    const existingCity = await City.findOne({
      name: {
        $regex: `^${cleanName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
        $options: "i"
      },
      province: {
        $regex: `^${cleanProvince.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
        $options: "i"
      }
    });

    if (existingCity) {
      return res.status(409).json({
        success: false,
        message: "This city already exists in the selected province"
      });
    }

    const city = await City.create({
      name: cleanName,
      province: cleanProvince,
      isActive: true
    });

    await createAuditLog({
      userId: req.user._id,
      action: "CITY_CREATED",
      entityType: "City",
      entityId: city._id,
      oldValue: null,
      newValue: {
        name: city.name,
        province: city.province,
        isActive: city.isActive
      },
      ipAddress: req.ip
    });

    return res.status(201).json({
      success: true,
      message: "City created successfully",
      city
    });

  } catch (error) {
    console.error("Create City Error:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "This city already exists in the selected province"
      });
    }

    return res.status(500).json({
      success: false,
      message: "Unable to create city"
    });
  }
};

// Update City
const updateCity = async (req, res) => {
  try {
    const { cityId } = req.params;
    const { name, province } = req.body;

    if (!mongoose.isValidObjectId(cityId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid city ID"
      });
    }

    if (name === undefined && province === undefined) {
      return res.status(400).json({
        success: false,
        message: "Provide city name or province to update"
      });
    }

    if (
      name !== undefined &&
      (typeof name !== "string" || !name.trim())
    ) {
      return res.status(400).json({
        success: false,
        message: "City name cannot be empty"
      });
    }

    if (
      province !== undefined &&
      (typeof province !== "string" || !province.trim())
    ) {
      return res.status(400).json({
        success: false,
        message: "Province cannot be empty"
      });
    }

    const city = await City.findById(cityId);

    if (!city) {
      return res.status(404).json({
        success: false,
        message: "City not found"
      });
    }

    const oldValue = {
      name: city.name,
      province: city.province,
      isActive: city.isActive
    };

    const updatedName =
      name !== undefined ? name.trim() : city.name;

    const updatedProvince =
      province !== undefined ? province.trim() : city.province;

    const duplicateCity = await City.findOne({
      _id: { $ne: city._id },
      name: {
        $regex: `^${updatedName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
        $options: "i"
      },
      province: {
        $regex: `^${updatedProvince.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
        $options: "i"
      }
    });

    if (duplicateCity) {
      return res.status(409).json({
        success: false,
        message: "Another city with this name already exists in this province"
      });
    }

    city.name = updatedName;
    city.province = updatedProvince;

    await city.save();

    await createAuditLog({
      userId: req.user._id,
      action: "CITY_UPDATED",
      entityType: "City",
      entityId: city._id,
      oldValue,
      newValue: {
        name: city.name,
        province: city.province,
        isActive: city.isActive
      },
      ipAddress: req.ip
    });

    return res.status(200).json({
      success: true,
      message: "City updated successfully",
      city
    });

  } catch (error) {
    console.error("Update City Error:", error);

    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "A city with this name already exists in this province"
      });
    }

    return res.status(500).json({
      success: false,
      message: "Unable to update city"
    });
  }
};

// Activate / Deactivate City
const updateCityStatus = async (req, res) => {
  try {
    const { cityId } = req.params;
    const { isActive } = req.body;

    if (!mongoose.isValidObjectId(cityId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid city ID"
      });
    }

    if (typeof isActive !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "isActive must be true or false"
      });
    }

    const city = await City.findById(cityId);

    if (!city) {
      return res.status(404).json({
        success: false,
        message: "City not found"
      });
    }

    const oldValue = {
      isActive: city.isActive
    };

    if (city.isActive === isActive) {
      return res.status(200).json({
        success: true,
        message: `City is already ${isActive ? "active" : "inactive"}`,
        city
      });
    }

    city.isActive = isActive;

    await city.save();

    await createAuditLog({
      userId: req.user._id,
      action: isActive ? "CITY_ACTIVATED" : "CITY_DEACTIVATED",
      entityType: "City",
      entityId: city._id,
      oldValue,
      newValue: {
        isActive: city.isActive
      },
      ipAddress: req.ip
    });

    return res.status(200).json({
      success: true,
      message: `City ${isActive ? "activated" : "deactivated"} successfully`,
      city
    });

  } catch (error) {
    console.error("Update City Status Error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to update city status"
    });
  }
};

module.exports = {
  getAllCities,
  createCity,
  updateCity,
  updateCityStatus
};