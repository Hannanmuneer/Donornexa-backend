require("dotenv").config();

const mongoose = require("mongoose");
const City = require("./models/City");

const cities = [
  { name: "Karachi", province: "Sindh" },
  { name: "Hyderabad", province: "Sindh" },
  { name: "Jamshoro", province: "Sindh" },
  { name: "Sukkur", province: "Sindh" },
  { name: "Larkana", province: "Sindh" },
  { name: "Nawabshah", province: "Sindh" },
  { name: "Mirpurkhas", province: "Sindh" },
  { name: "Lahore", province: "Punjab" },
  { name: "Islamabad", province: "Islamabad" },
  { name: "Peshawar", province: "Khyber Pakhtunkhwa" },
  { name: "Quetta", province: "Balochistan" },
];

const seedCities = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI);

    console.log("MongoDB Connected!");

    for (const city of cities) {
      await City.findOneAndUpdate(
        {
          name: city.name,
          province: city.province,
        },
        {
          $set: {
            isActive: true,
          },
          $setOnInsert: {
            name: city.name,
            province: city.province,
          },
        },
        {
          upsert: true,
          returnDocument: "after",
        },
      );
    }

    console.log("Cities Seeded Successfully!");
  } catch (error) {
    console.error("City Seeding Error:", error.message);
  } finally {
    await mongoose.connection.close();
  }
};

seedCities();
