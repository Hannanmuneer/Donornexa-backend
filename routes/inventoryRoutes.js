
const express = require("express");
const router = express.Router();

const {
  protect,
  authorizeRoles
} = require("../middleware/authMiddleware");

const {
  getMyInventory,
  updateMyInventory
} = require("../controllers/inventoryController");

// Get logged-in hospital's blood inventory
router.get(
  "/",
  protect,
  authorizeRoles("hospital"),
  getMyInventory
);

// Manually set stock level for one blood group
router.put(
  "/",
  protect,
  authorizeRoles("hospital"),
  updateMyInventory
);

module.exports = router;
