// Realistic demo data (CEP 7): 32 donors, 6 hospitals (5 approved + 1 pending),
// 22 blood requests with matches, donations and inventory.
//
//   npm run seed:demo          create demo data (skips if it already exists)
//   npm run seed:demo:reset    delete previous demo data, then create again
//
// Every demo account uses the @donornexa.test email domain.
require("dotenv").config();

const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const connectDB = require("../config/db");
const City = require("../models/City");
const User = require("../models/User");
const Donor = require("../models/Donor");
const Hospital = require("../models/Hospital");
const BloodRequest = require("../models/BloodRequest");
const RequestMatch = require("../models/RequestMatch");
const Donation = require("../models/Donation");
const BloodInventory = require("../models/BloodInventory");
const Notification = require("../models/Notification");
const AuditLog = require("../models/AuditLog");
const Settings = require("../models/Settings");
const {
  BLOOD_GROUPS,
  getCompatibleDonorGroups
} = require("../utils/bloodCompatibility");

const DOMAIN = "@donornexa.test";
const DONOR_PASSWORD = "Donor@1234";
const HOSPITAL_PASSWORD = "Hospital@1234";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const CITY_DEFS = [
  { name: "Karachi", province: "Sindh" },
  { name: "Hyderabad", province: "Sindh" },
  { name: "Jamshoro", province: "Sindh" },
  { name: "Sukkur", province: "Sindh" },
  { name: "Lahore", province: "Punjab" },
  { name: "Islamabad", province: "Islamabad" }
];

const HOSPITALS = [
  { name: "Aga Khan Demo Hospital", city: "Karachi", status: "approved" },
  { name: "Civil Demo Hospital Karachi", city: "Karachi", status: "approved" },
  { name: "LUMHS Demo Hospital", city: "Jamshoro", status: "approved" },
  { name: "Shaukat Khanum Demo Hospital", city: "Lahore", status: "approved" },
  { name: "PIMS Demo Hospital", city: "Islamabad", status: "approved" },
  { name: "Pending Care Hospital", city: "Hyderabad", status: "pending" }
];

const FIRST = ["Ali", "Ayesha", "Bilal", "Fatima", "Hassan", "Hira", "Imran", "Kiran", "Maria", "Naveed", "Omar", "Rabia", "Saad", "Sana", "Talha", "Usman"];
const LAST = ["Khan", "Ahmed", "Shaikh", "Memon", "Malik", "Raza", "Qureshi", "Siddiqui"];

const pad = (n, w = 2) => String(n).padStart(w, "0");

const ensurePlaceholderPdf = () => {
  const dir = path.join(__dirname, "../uploads");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "demo-licence.pdf");

  if (!fs.existsSync(file)) {
    fs.writeFileSync(
      file,
      "%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF"
    );
  }
  return "/uploads/demo-licence.pdf";
};

const resetDemoData = async () => {
  const users = await User.find({
  email: new RegExp(`${DOMAIN}$`),
  role: { $in: ["donor", "hospital"] }
})
  .select("_id")
  .lean();
  const userIds = users.map((u) => u._id);
  const donors = await Donor.find({ userId: { $in: userIds } }).select("_id").lean();
  const hospitals = await Hospital.find({ userId: { $in: userIds } }).select("_id").lean();
  const hospitalIds = hospitals.map((h) => h._id);
  const requests = await BloodRequest.find({ hospitalId: { $in: hospitalIds } }).select("_id").lean();
  const requestIds = requests.map((r) => r._id);

  await Donation.deleteMany({ hospitalId: { $in: hospitalIds } });
  await RequestMatch.deleteMany({ requestId: { $in: requestIds } });
  await BloodRequest.deleteMany({ _id: { $in: requestIds } });
  await BloodInventory.deleteMany({ hospitalId: { $in: hospitalIds } });
  await Notification.deleteMany({ userId: { $in: userIds } });
  await AuditLog.deleteMany({ userId: { $in: userIds } });
  await Donor.deleteMany({ _id: { $in: donors.map((d) => d._id) } });
  await Hospital.deleteMany({ _id: { $in: hospitalIds } });
  await User.deleteMany({ _id: { $in: userIds } });
  console.log("Previous demo data removed.");
};

const run = async () => {
  await connectDB();

  if (process.argv.includes("--reset")) await resetDemoData();

  if (await User.findOne({ email: `donor01${DOMAIN}` })) {
    console.log("Demo data already exists. Use --reset to recreate it.");
    return;
  }

  // ---- Cities --------------------------------------------------------
  const cities = {};
  for (const def of CITY_DEFS) {
    cities[def.name] = await City.findOneAndUpdate(
      def,
      { $set: { isActive: true } },
      { upsert: true, returnDocument: "after" }
    );
  }

  await Settings.findOneAndUpdate(
    { key: "donationCooldownDays" },
    { $setOnInsert: { value: 90, description: "Minimum days between donations" } },
    { upsert: true }
  );

  const donorHash = await bcrypt.hash(DONOR_PASSWORD, 10);
  const hospitalHash = await bcrypt.hash(HOSPITAL_PASSWORD, 10);
  const licenceFile = ensurePlaceholderPdf();

  // ---- Hospitals -----------------------------------------------------
  const hospitals = [];
  for (let i = 0; i < HOSPITALS.length; i++) {
    const h = HOSPITALS[i];
    const user = await User.create({
      name: h.name,
      email: `hospital${pad(i + 1)}${DOMAIN}`,
      passwordHash: hospitalHash,
      role: "hospital"
    });

    hospitals.push(
      await Hospital.create({
        userId: user._id,
        hospitalName: h.name,
        licenceNo: `LIC-DEMO-${1000 + i}`,
        licenceFile,
        city: cities[h.city]._id,
        address: `Main Road, ${h.city}`,
        phone: `021-${3000000 + i * 1111}`,
        verificationStatus: h.status
      })
    );
  }
  const approved = hospitals.filter((h) => h.verificationStatus === "approved");

  // ---- Donors (32) ---------------------------------------------------
  const cityNames = ["Karachi", "Karachi", "Hyderabad", "Jamshoro", "Lahore", "Islamabad", "Sukkur"];
  const donors = [];

  for (let i = 1; i <= 32; i++) {
    const bloodGroup = BLOOD_GROUPS[(i * 3) % 8];
    const user = await User.create({
      name: `${FIRST[i % FIRST.length]} ${LAST[i % LAST.length]}`,
      email: `donor${pad(i)}${DOMAIN}`,
      passwordHash: donorHash,
      role: "donor"
    });

    const dob = new Date();
    dob.setFullYear(dob.getFullYear() - (20 + (i % 35)));

    donors.push(
      await Donor.create({
        userId: user._id,
        bloodGroup,
        dateOfBirth: dob,
        weight: 55 + (i % 30),
        city: cities[cityNames[i % cityNames.length]]._id,
        phone: `03${pad(10 + (i % 40))}-${String(1000000 + i * 7919).slice(0, 7)}`,
        cnic: `42101-${String(1000000 + i * 31337).slice(0, 7)}-${i % 10}`,
        availability: i % 9 !== 0,
        lastDonationDate:
          i % 5 === 0
            ? new Date(Date.now() - 20 * DAY)
            : i % 4 === 0
              ? new Date(Date.now() - 150 * DAY)
              : null
      })
    );
  }

  // ---- Requests (22) -------------------------------------------------
  const specs = [
    ...Array.from({ length: 12 }, (_, i) => ["open", ["Critical", "Urgent", "Normal"][i % 3], 1 + (i % 3), 6 + i * 5]),
    ["partially_fulfilled", "Urgent", 3, 30],
    ["partially_fulfilled", "Critical", 2, 12],
    ["fulfilled", "Normal", 1, -48],
    ["fulfilled", "Urgent", 2, -72],
    ["fulfilled", "Critical", 1, -24],
    ["cancelled", "Normal", 2, 40],
    ["cancelled", "Urgent", 1, 20],
    ["expired", "Normal", 2, -10],
    ["expired", "Urgent", 1, -30],
    ["expired", "Critical", 1, -5]
  ];

  const used = new Set();
    // Keep donor01 free of past donations so it stays eligible for live demos.
  used.add(String(donors[0]._id));
  const pickDonor = (bloodGroup) => {
    const donor = donors.find((d) => d.bloodGroup === bloodGroup && !used.has(String(d._id)));
    if (donor) used.add(String(donor._id));
    return donor;
  };

  const criticalPerHospital = new Map();
  const created = [];

  for (let i = 0; i < specs.length; i++) {
    const [status, urgencyWanted, units, hours] = specs[i];
    const hospital = approved[i % approved.length];

    // Respect the "max 3 open Critical per hospital" rule in demo data too.
    let urgency = urgencyWanted;

    if (urgency === "Critical" && ["open", "partially_fulfilled"].includes(status)) {
      const key = String(hospital._id);
      const count = criticalPerHospital.get(key) || 0;

      if (count >= 3) urgency = "Urgent";
      else criticalPerHospital.set(key, count + 1);
    }

    const request = await BloodRequest.create({
      hospitalId: hospital._id,
      bloodGroup: BLOOD_GROUPS[(i * 5) % 8],
      unitsNeeded: units,
      urgency,
      requiredBy: new Date(Date.now() + hours * HOUR),
      ward: ["ICU", "Emergency", "Surgery", "Thalassemia Ward"][i % 4],
      notes: "Demo request",
      status: "open"
    });

    created.push({ request, status, units, hospital });
  }

  // Donated units -> consistent matches + donations + inventory.
  for (const { request, status, units, hospital } of created) {
    const donatedUnits =
      status === "fulfilled" ? units : status === "partially_fulfilled" ? 1 : 0;

    for (let u = 0; u < donatedUnits; u++) {
      const donor = pickDonor(request.bloodGroup);
      if (!donor) break;

      const match = await RequestMatch.create({
        requestId: request._id,
        donorId: donor._id,
        matchScore: 90 - u,
        rank: u + 1,
        status: "donated",
        notificationStatus: "sent",
        respondedAt: new Date()
      });

      await Donation.create({
        matchId: match._id,
        donorId: donor._id,
        hospitalId: request.hospitalId,
        units: 1,
        donatedOn: new Date(Date.now() - (3 + u) * DAY),
        verifiedBy: hospital.userId
      });

      await Donor.updateOne({ _id: donor._id }, { $set: { lastDonationDate: new Date(Date.now() - (3 + u) * DAY) } });

      await BloodInventory.findOneAndUpdate(
        { hospitalId: request.hospitalId, bloodGroup: request.bloodGroup },
        { $inc: { unitsAvailable: 1 } },
        { upsert: true }
      );

      request.unitsFulfilled += 1;
    }

    if (status === "partially_fulfilled" && request.unitsFulfilled > 0) {
      const donor = pickDonor(request.bloodGroup);

      if (donor) {
        await RequestMatch.create({
          requestId: request._id,
          donorId: donor._id,
          matchScore: 80,
          rank: 2,
          status: "accepted",
          notificationStatus: "sent",
          respondedAt: new Date()
        });
        request.unitsAccepted = 1;
      }
    }

    request.status = status;
    await request.save();
  }

  // Notified matches for the first open requests (compatible donors, same city).
  const openOnes = created.filter((c) => c.status === "open").slice(0, 6);

  for (const { request, hospital } of openOnes) {
    const compatible = getCompatibleDonorGroups(request.bloodGroup);

    const candidates = donors
      .filter(
        (d) =>
          compatible.includes(d.bloodGroup) &&
          d.availability &&
          !d.lastDonationDate &&
          String(d.city) === String(hospital.city) &&
          !used.has(String(d._id))
      )
      .slice(0, 4);

    for (let r = 0; r < candidates.length; r++) {
      const donor = candidates[r];
      const exact = donor.bloodGroup === request.bloodGroup;

      const match = await RequestMatch.create({
        requestId: request._id,
        donorId: donor._id,
        matchScore: (exact ? 40 : 0) + 30 + 20 - r,
        rank: r + 1,
        rankingBreakdown: {
          exactGroupBonus: exact ? 40 : 0,
          sameCityBonus: 30,
          donationDaysScore: 20,
          responseRateScore: 0,
          responseRate: 0,
          daysSinceLastDonation: 180
        },
        notificationStatus: "sent",
        status: "notified"
      });

      await Notification.create({
        userId: donor.userId,
        requestId: request._id,
        matchId: match._id,
        type: "match_found",
        title: "New Blood Request Match",
        message: `A new ${request.bloodGroup} blood request is available. Please review the request details.`
      });
    }
  }

  // Starting stock for every approved hospital.
  for (const hospital of approved) {
    for (const bg of BLOOD_GROUPS) {
      await BloodInventory.findOneAndUpdate(
        { hospitalId: hospital._id, bloodGroup: bg },
        { $setOnInsert: { unitsAvailable: 2 + Math.floor(Math.random() * 8) } },
        { upsert: true }
      );
    }
  }

  console.log("Demo data created:");
  console.log(`  donors: ${donors.length}, hospitals: ${hospitals.length}, requests: ${created.length}`);
  console.log(`  donor login    : donor01${DOMAIN} / ${DONOR_PASSWORD}`);
  console.log(`  hospital login : hospital01${DOMAIN} / ${HOSPITAL_PASSWORD}  (approved)`);
  console.log(`  pending login  : hospital06${DOMAIN} / ${HOSPITAL_PASSWORD}  (pending)`);
  console.log("  admin login    : ADMIN_EMAIL / ADMIN_PASSWORD from .env (npm run create:admin)");
};

run()
  .catch((error) => {
    console.error("Seeding failed:", error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
