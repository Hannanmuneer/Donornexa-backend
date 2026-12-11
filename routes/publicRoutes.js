const express = require("express");

const router = express.Router();

const {
  getPublicStatistics,
  getPublicActiveEmergencies,
  getPublicCities
} = require("../controllers/publicController");

// Public landing page statistics
router.get(
  "/stats",
  getPublicStatistics
);

// Public active emergency board
router.get(
  "/active-emergencies",
  getPublicActiveEmergencies
);

// Active cities for registration forms
router.get("/cities", getPublicCities);

// Alias that matches the CEP wording
router.get("/emergencies", getPublicActiveEmergencies);

module.exports = router;