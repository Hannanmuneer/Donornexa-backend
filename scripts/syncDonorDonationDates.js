
require("dotenv").config();

const mongoose = require("mongoose");
const connectDB = require("../config/db");
const Donation = require("../models/Donation");
const Donor = require("../models/Donor");

const syncDonorDonationDates = async () => {
  try {
    await connectDB();

    const latestDonations = await Donation.aggregate([
      {
        $group: {
          _id: "$donorId",
          latestDonationDate: {
            $max: "$donatedOn"
          }
        }
      }
    ]);

    let updatedCount = 0;

    for (const record of latestDonations) {
      const result = await Donor.updateOne(
        { _id: record._id },
        {
          $set: {
            lastDonationDate: record.latestDonationDate
          }
        }
      );

      if (result.modifiedCount > 0) {
        updatedCount++;
      }
    }

    console.log("Donation date synchronization completed.");
    console.log("Donors with recorded donations:", latestDonations.length);
    console.log("Donor profiles updated:", updatedCount);

  } catch (error) {
    console.error("Donation Date Sync Error:", error.message);
    process.exitCode = 1;

  } finally {
    await mongoose.connection.close();
  }
};

syncDonorDonationDates();
