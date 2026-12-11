// Creates the MongoDB VIEW v_eligible_donors (equivalent of the SQL view in CEP 7d).
// Run once:  npm run create:views
require("dotenv").config();

const mongoose = require("mongoose");
const connectDB = require("../config/db");

const VIEW_NAME = "v_eligible_donors";
const COOLDOWN_DAYS = 90; // views cannot read Settings; admin value is applied in the API.

const pipeline = [
  {
    $match: {
      $expr: {
        $and: [
          { $eq: ["$availability", true] },
          { $gte: ["$weight", 50] },
          { $lte: ["$dateOfBirth", { $dateSubtract: { startDate: "$$NOW", unit: "year", amount: 18 } }] },
          { $gt: ["$dateOfBirth", { $dateSubtract: { startDate: "$$NOW", unit: "year", amount: 61 } }] },
          {
            $or: [
              { $eq: [{ $ifNull: ["$lastDonationDate", null] }, null] },
              {
                $lte: [
                  "$lastDonationDate",
                  { $dateSubtract: { startDate: "$$NOW", unit: "day", amount: COOLDOWN_DAYS } }
                ]
              }
            ]
          }
        ]
      }
    }
  },
  { $lookup: { from: "users", localField: "userId", foreignField: "_id", as: "user" } },
  { $unwind: "$user" },
  { $match: { "user.status": "active" } },
  { $lookup: { from: "cities", localField: "city", foreignField: "_id", as: "cityDoc" } },
  { $unwind: "$cityDoc" },
  {
    $project: {
      _id: 1,
      bloodGroup: 1,
      weight: 1,
      lastDonationDate: 1,
      donorName: "$user.name",
      city: "$cityDoc.name",
      province: "$cityDoc.province"
    }
  }
];

(async () => {
  try {
    await connectDB();
    const db = mongoose.connection.db;

    const existing = await db.listCollections({ name: VIEW_NAME }).toArray();
    if (existing.length > 0) await db.dropCollection(VIEW_NAME);

    await db.createCollection(VIEW_NAME, { viewOn: "donors", pipeline });
    console.log(`View ${VIEW_NAME} created. Try: db.${VIEW_NAME}.find()`);
  } catch (error) {
    console.error("View creation failed:", error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
})();
