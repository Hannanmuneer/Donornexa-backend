require("dotenv").config();

const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const connectDB = require("../config/db");
const User = require("../models/User");

const createAdmin = async () => {
  try {
    // Check required environment variables
    const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;

    if (!ADMIN_NAME || !ADMIN_EMAIL || !ADMIN_PASSWORD) {
      throw new Error("Admin environment variables are missing.");
    }

    // Connect to MongoDB
    await connectDB();

    const email = ADMIN_EMAIL.toLowerCase().trim();

    // Check whether email already exists
    const existingUser = await User.findOne({ email });

    if (existingUser) {
      if (existingUser.role === "admin") {
        console.log("Admin account already exists.");
      } else {
        console.log("This email is already registered with another role.");
      }

      return;
    }

    // Hash admin password
    const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 12);

    // Create admin account
    const admin = await User.create({
      name: ADMIN_NAME,
      email,
      passwordHash,
      role: "admin"
    });

    console.log("Admin account created successfully!");
    console.log("Admin ID:", admin._id);
    console.log("Admin Email:", admin.email);

  } catch (error) {
    console.error("Admin Setup Error:", error.message);

  } finally {
    await mongoose.disconnect();
  }
};

createAdmin();