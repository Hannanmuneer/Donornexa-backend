// Extended API test: covers everything apiSmokeTest.js does not.
//   Terminal 1: npm run dev
//   Terminal 2: npm run test:api:extended
// Needs seed data (npm run seed:demo) and AUTH_RATE_LIMIT=500 in .env if you ran
// test:api in the last 15 minutes (login limiter is per IP).
require("dotenv").config();

const mongoose = require("mongoose");

const BASE = process.env.BASE_URL || "http://localhost:5000";
const DOMAIN = "@donornexa.test";
const STAMP = Date.now();
const TAG = "EXT-TEST";

let passed = 0;
let failed = 0;
const failures = [];

const check = (name, condition, extra = "") => {
  if (condition) {
    passed++;
    console.log(`  PASS  ${name}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`  FAIL  ${name} ${extra}`);
  }
};
const section = (t) => console.log(`\n=== ${t}`);
const hoursFromNow = (h) => new Date(Date.now() + h * 3600 * 1000).toISOString();

const call = async (method, path, token, body, rawBody) => {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body !== undefined || rawBody ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined
  });
  const type = response.headers.get("content-type") || "";
  let data;
  try {
    data = type.includes("json") ? await response.json() : await response.text();
  } catch {
    data = null;
  }
  return { status: response.status, data, type };
};

const upload = async (path, token, field, buffer, filename, mime) => {
  const form = new FormData();
  form.append(field, new Blob([buffer], { type: mime }), filename);
  const response = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form
  });
  let data;
  try { data = await response.json(); } catch { data = null; }
  return { status: response.status, data };
};

const login = async (email, password) => {
  const r = await call("POST", "/api/auth/login", null, { email, password });
  if (r.status === 429) console.log("  (login rate limit hit: set AUTH_RATE_LIMIT=500 in .env, restart server)");
  return r.status === 200 ? r.data.token : null;
};

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9]);
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");

const run = async () => {
  await mongoose.connect(process.env.MONGO_URI);
  const User = require("../models/User");
  const Donor = require("../models/Donor");
  const City = require("../models/City");
  const Hospital = require("../models/Hospital");
  const BloodRequest = require("../models/BloodRequest");
  const RequestMatch = require("../models/RequestMatch");
  const Notification = require("../models/Notification");
  const { processExpiredRequests, processNoResponseMatches } = require("../utils/requestExpiryService");

  const adminToken = await login(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
  const h1 = await login(`hospital01${DOMAIN}`, "Hospital@1234");
  const h2 = await login(`hospital02${DOMAIN}`, "Hospital@1234");
  if (!adminToken || !h1 || !h2) {
    console.log("Stopping: admin/hospital logins failed (seed data? rate limit?).");
    return;
  }

  const cities = (await call("GET", "/api/public/cities")).data.cities;
  const karachi = cities.find((c) => c.name === "Karachi");
  const lahore = cities.find((c) => c.name === "Lahore");

  // ------------------------------------------------------------------
  section("A. Donor registration, profile rules, photo upload");
  const donorEmail = `ext.donor.${STAMP}${DOMAIN}`;
  let r = await call("POST", "/api/auth/register", null, { name: "Ext Donor", email: donorEmail, password: "Donor@1234", role: "donor" });
  check("donor registers", r.status === 201 && !!r.data.token);
  const dTok = r.data.token;
  r = await call("POST", "/api/auth/register", null, { name: "Dup", email: donorEmail, password: "Donor@1234", role: "donor" });
  check("duplicate email rejected (409)", r.status === 409);
  r = await call("GET", "/api/auth/me", dTok);
  check("GET /auth/me returns role donor", r.status === 200 && r.data.user?.role === "donor");

  const years = (n) => { const d = new Date(); d.setFullYear(d.getFullYear() - n); return d.toISOString().slice(0, 10); };
  const goodProfile = { bloodGroup: "O+", dateOfBirth: years(25), weight: 70, city: lahore._id, phone: "0312-1234567", cnic: `35202-${String(STAMP).slice(-7)}-1` };
  r = await call("POST", "/api/donors/profile", dTok, { ...goodProfile, dateOfBirth: years(17) });
  check("age 17 rejected", r.status === 400);
  r = await call("POST", "/api/donors/profile", dTok, { ...goodProfile, dateOfBirth: years(61) });
  check("age 61 rejected", r.status === 400);
  r = await call("POST", "/api/donors/profile", dTok, { ...goodProfile, weight: 49 });
  check("weight 49 kg rejected", r.status === 400);
  r = await call("POST", "/api/donors/profile", dTok, { ...goodProfile, bloodGroup: "Z+" });
  check("invalid blood group rejected", r.status === 400);
  r = await call("POST", "/api/donors/profile", dTok, { ...goodProfile, city: "not-an-id" });
  check("invalid city id rejected", r.status === 400);
  r = await call("POST", "/api/donors/profile", dTok, { ...goodProfile, phone: "03121234567" });
  check("mobile without dash rejected", r.status === 400);
  r = await call("POST", "/api/donors/profile", dTok, { ...goodProfile, cnic: "42101-1031337-1" });
  check("duplicate CNIC rejected (409)", r.status === 409);
  r = await call("POST", "/api/donors/profile", dTok, goodProfile);
  check("valid donor profile created", r.status === 201, JSON.stringify(r.data).slice(0, 150));
  r = await call("POST", "/api/donors/profile", dTok, goodProfile);
  check("second profile rejected (409)", r.status === 409);
  r = await call("GET", "/api/donors/profile", dTok);
  check("new donor is eligible, no 'eligible again' date", r.data.eligibility?.eligible === true && !r.data.eligibility?.eligibleAgainOn);
  r = await call("PUT", "/api/donors/profile", dTok, { phone: "0345-7654321", weight: 72 });
  check("profile edit works", r.status === 200 && r.data.donor?.phone === "0345-7654321");

  r = await upload("/api/donors/photo", dTok, "photo", JPEG, "avatar-original.jpg", "image/jpeg");
  check("valid JPEG upload accepted", r.status === 200 && !!r.data.photo, JSON.stringify(r.data));
  check("uploaded file is renamed", r.data?.photo && !/avatar-original/.test(r.data.photo));
  if (r.data?.photo) {
    const file = await fetch(`${BASE}${r.data.photo}`);
    check("uploaded photo is publicly viewable", file.status === 200);
  }
  r = await upload("/api/donors/photo", dTok, "photo", Buffer.from("this is plain text, not an image"), "fake.jpg", "image/jpeg");
  check("text file renamed .jpg rejected (MIME/magic check)", r.status === 400);
  r = await upload("/api/donors/photo", dTok, "photo", Buffer.concat([JPEG, Buffer.alloc(2.5 * 1024 * 1024)]), "big.jpg", "image/jpeg");
  check("image over 2 MB rejected", r.status === 413 || r.status === 400, `status=${r.status}`);
  r = await upload("/api/donors/photo", dTok, "photo", JPEG, "anim.gif", "image/gif");
  check("GIF rejected (JPG/PNG only)", r.status === 400);

  // ------------------------------------------------------------------
  section("B. Hospital registration, licence upload, admin verify/reject");
  const hEmail = `ext.hospital.${STAMP}${DOMAIN}`;
  r = await call("POST", "/api/auth/register", null, { name: "Ext Hospital", email: hEmail, password: "Hospital@1234", role: "hospital" });
  const hxTok = r.data.token;
  r = await call("POST", "/api/hospitals/profile", hxTok, { hospitalName: `Ext Hospital ${STAMP}`, licenceNo: `EXT-${STAMP}`, city: karachi._id, address: "Test Road", phone: "021-1234567" });
  check("hospital profile created as pending", r.status === 201 && r.data.hospital?.verificationStatus === "pending", JSON.stringify(r.data).slice(0, 150));
  const hxId = r.data.hospital?._id;
  r = await call("POST", "/api/hospitals/profile", hxTok, { hospitalName: "X", licenceNo: `EXT-${STAMP}`, city: karachi._id, address: "T", phone: "021-1234567" });
  check("duplicate hospital profile / licence rejected", r.status === 409);

  r = await call("POST", "/api/blood-requests", hxTok, { bloodGroup: "A+", unitsNeeded: 1, urgency: "Normal", requiredBy: hoursFromNow(5), ward: TAG });
  check("unverified hospital cannot create request (403)", r.status === 403);
  r = await upload("/api/hospitals/licence", hxTok, "licence", Buffer.from("not a pdf at all"), "licence.pdf", "application/pdf");
  check("fake PDF content rejected", r.status === 400);
  r = await upload("/api/hospitals/licence", hxTok, "licence", JPEG, "licence.jpg", "image/jpeg");
  check("non-PDF licence rejected", r.status === 400);
  r = await upload("/api/hospitals/licence", hxTok, "licence", PDF, "licence.pdf", "application/pdf");
  check("valid licence PDF uploaded", r.status === 200 || r.status === 201, JSON.stringify(r.data).slice(0, 150));

  r = await call("GET", "/api/admin/hospitals/pending", adminToken);
  check("new hospital appears in admin pending queue", r.data.hospitals?.some((h) => String(h._id) === String(hxId)));
  r = await fetch(`${BASE}/api/admin/hospitals/${hxId}/licence`, { headers: { Authorization: `Bearer ${adminToken}` } });
  check("admin opens licence as PDF", r.status === 200 && (r.headers.get("content-type") || "").includes("pdf"));
  r = await call("PUT", `/api/admin/hospitals/${hxId}/approve`, adminToken);
  check("admin approves hospital", r.status === 200);
  r = await call("PUT", `/api/admin/hospitals/${hxId}/approve`, adminToken);
  check("approving twice is refused", r.status >= 400);
  r = await call("PUT", "/api/hospitals/profile", hxTok, { address: "New Address 12" });
  check("hospital edits profile", r.status === 200);
  r = await call("POST", "/api/blood-requests", hxTok, { bloodGroup: "A+", unitsNeeded: 1, urgency: "Normal", requiredBy: hoursFromNow(5), ward: TAG });
  check("approved hospital can now create request", r.status === 201);
  const hxRequestId = r.data.bloodRequest?._id;

  // reject flow with a second hospital
  r = await call("POST", "/api/auth/register", null, { name: "Ext Hospital 2", email: `ext.hospital2.${STAMP}${DOMAIN}`, password: "Hospital@1234", role: "hospital" });
  const hyTok = r.data.token;
  r = await call("POST", "/api/hospitals/profile", hyTok, { hospitalName: `Ext Reject ${STAMP}`, licenceNo: `EXTR-${STAMP}`, city: karachi._id, address: "Test Road", phone: "021-7654321" });
  const hyId = r.data.hospital?._id;
  await upload("/api/hospitals/licence", hyTok, "licence", PDF, "licence.pdf", "application/pdf");
  r = await call("PUT", `/api/admin/hospitals/${hyId}/reject`, adminToken, { reason: "Invalid licence" });
  check("admin rejects hospital", r.status === 200);
  r = await call("POST", "/api/blood-requests", hyTok, { bloodGroup: "A+", unitsNeeded: 1, urgency: "Normal", requiredBy: hoursFromNow(5), ward: TAG });
  check("rejected hospital cannot create request (403)", r.status === 403);
  r = await call("GET", "/api/admin/audit-logs?action=HOSPITAL_APPROVED", adminToken);
  check("approval audited", r.data.totalLogs >= 1);
  r = await call("GET", "/api/admin/audit-logs?action=HOSPITAL_REJECTED", adminToken);
  check("rejection audited", r.data.totalLogs >= 1);

  // ------------------------------------------------------------------
  section("C. Blood request management + ownership");
  r = await call("POST", "/api/blood-requests", h1, { bloodGroup: "B+", unitsNeeded: 2, urgency: "Urgent", requiredBy: hoursFromNow(8), ward: TAG });
  check("hospital01 creates request", r.status === 201);
  const reqId = r.data.bloodRequest?._id;
  r = await call("PUT", `/api/blood-requests/${reqId}`, h1, { unitsNeeded: 3, ward: `${TAG} Ward 2` });
  check("update request units + ward", r.status === 200 && r.data.bloodRequest?.unitsNeeded === 3);
  r = await call("PUT", `/api/blood-requests/${reqId}`, h1, { unitsNeeded: 0 });
  check("units 0 rejected", r.status === 400);
  r = await call("PUT", `/api/blood-requests/${reqId}`, h1, { requiredBy: hoursFromNow(-2) });
  check("past required-by rejected on update", r.status === 400);
  r = await call("PUT", `/api/blood-requests/${reqId}`, h2, { unitsNeeded: 4 });
  check("other hospital cannot edit (404)", r.status === 404);
  r = await call("GET", `/api/blood-requests/${reqId}`, h2);
  check("other hospital cannot read (404)", r.status === 404);
  r = await call("GET", "/api/blood-requests/my-requests", h1);
  check("my-requests lists own requests", r.status === 200 && r.data.bloodRequests?.some((x) => String(x._id) === String(reqId)));
  r = await call("GET", "/api/donations/hospital-history", h1);
  check("hospital donation history", r.status === 200);
  r = await call("GET", `/api/admin/blood-requests/${reqId}`, adminToken);
  check("admin request details", r.status === 200);
  r = await call("GET", "/api/public/emergencies");
  check("public /emergencies alias works", r.status === 200);
  const dono1 = await login(`donor01${DOMAIN}`, "Donor@1234");
  r = await call("GET", "/api/donors/blood-requests", dono1);
  check("donor sees active requests list", r.status === 200 && Array.isArray(r.data.bloodRequests));
  r = await call("GET", "/api/donors/matching-blood-requests", dono1);
  check("donor sees matching requests list", r.status === 200 && Array.isArray(r.data.bloodRequests));

  // ------------------------------------------------------------------
  section("D. Eligibility rules inside the matching engine");
  const karachiDonors = await Donor.find({ city: karachi._id }).populate("userId", "email status");
  const target = karachiDonors.find((d) => d.availability && !d.lastDonationDate && d.userId?.email !== `donor01${DOMAIN}`);
  const offDonor = karachiDonors.find((d) => d.availability && !d.lastDonationDate && String(d._id) !== String(target?._id) && d.userId?.email !== `donor01${DOMAIN}`);
  await call("PATCH", `/api/admin/users/${target.userId._id}/status`, adminToken, { status: "blocked" });
  await Donor.updateOne({ _id: offDonor._id }, { $set: { availability: false } });

  r = await call("POST", "/api/blood-requests", h1, { bloodGroup: "AB+", unitsNeeded: 1, urgency: "Normal", requiredBy: hoursFromNow(6), ward: TAG });
  const abReq = r.data.bloodRequest._id;
  r = await call("POST", `/api/request-matches/request/${abReq}`, h1);
  check("matches generated for Normal request", r.status === 201 || r.status === 200);
  let matches = await RequestMatch.find({ requestId: abReq }).populate({ path: "donorId", populate: { path: "userId", select: "status" } }).sort({ rank: 1 });
  check("blocked donor is never matched", !matches.some((m) => String(m.donorId._id) === String(target._id)));
  check("availability-OFF donor is never matched", !matches.some((m) => String(m.donorId._id) === String(offDonor._id)));
  const now = Date.now();
  const allEligible = matches.every((m) => {
    const d = m.donorId;
    const age = (now - new Date(d.dateOfBirth)) / (365.25 * 864e5);
    const cool = !d.lastDonationDate || (now - new Date(d.lastDonationDate)) / 864e5 >= 90;
    return age >= 18 && age < 61 && d.weight >= 50 && d.availability && cool && d.userId.status === "active";
  });
  check("every matched donor satisfies age/weight/availability/active/90-day rules", matches.length > 0 && allEligible, `matches=${matches.length}`);
  check("Normal request matches only same-city donors", matches.every((m) => String(m.donorId.city) === String(karachi._id)));
  const scores = matches.map((m) => m.matchScore);
  check("ranking: scores are non-increasing by rank", scores.every((s, i) => i === 0 || scores[i - 1] >= s), scores.join(","));
  check("ranking: ranks are 1..n", matches.every((m, i) => m.rank === i + 1));
  await call("PATCH", `/api/admin/users/${target.userId._id}/status`, adminToken, { status: "active" });
  await Donor.updateOne({ _id: offDonor._id }, { $set: { availability: true } });

  // Top-N setting
  await call("PUT", "/api/admin/settings", adminToken, { topNotificationCount: 2 });
  r = await call("POST", "/api/blood-requests", h1, { bloodGroup: "AB+", unitsNeeded: 1, urgency: "Normal", requiredBy: hoursFromNow(6), ward: TAG });
  const topReq = r.data.bloodRequest._id;
  await call("POST", `/api/request-matches/request/${topReq}`, h1);
  const topCount = await RequestMatch.countDocuments({ requestId: topReq });
  check("Top-N setting limits notified donors (N=2)", topCount === 2, `count=${topCount}`);
  await call("PUT", "/api/admin/settings", adminToken, { topNotificationCount: 10 });

  // Critical widens pool
  r = await call("POST", "/api/blood-requests", h1, { bloodGroup: "AB+", unitsNeeded: 1, urgency: "Critical", requiredBy: hoursFromNow(4), ward: TAG });
  const critReq = r.data.bloodRequest._id;
  await call("POST", `/api/request-matches/request/${critReq}`, h1);
  const critMatches = await RequestMatch.find({ requestId: critReq }).populate("donorId", "city");
  check("Critical request widens the pool beyond the hospital city", critMatches.some((m) => String(m.donorId.city) !== String(karachi._id)), `matches=${critMatches.length}`);

  // cool-down configurable by admin (donor05 donated 20 days ago in seed data)
  const d5 = await login(`donor05${DOMAIN}`, "Donor@1234");
  r = await call("GET", "/api/donors/profile", d5);
  check("donor05 in cool-down at 90 days", r.data.eligibility?.eligible === false);
  await call("PUT", "/api/admin/settings", adminToken, { donationCooldownDays: 10 });
  r = await call("GET", "/api/donors/profile", d5);
  check("admin cool-down=10 makes donor05 eligible", r.data.eligibility?.eligible === true && r.data.eligibility.cooldownDays === 10);
  await call("PUT", "/api/admin/settings", adminToken, { donationCooldownDays: 90 });

  // ------------------------------------------------------------------
  section("E. Notifications + ownership of matches");
  const firstMatch = (await RequestMatch.find({ requestId: abReq }).sort({ rank: 1 }).populate({ path: "donorId", populate: { path: "userId", select: "email" } }))[0];
  const secondMatch = (await RequestMatch.find({ requestId: abReq }).sort({ rank: 1 }).populate({ path: "donorId", populate: { path: "userId", select: "email" } }))[1];
  const dA = await login(firstMatch.donorId.userId.email, "Donor@1234");
  const dB = await login(secondMatch.donorId.userId.email, "Donor@1234");
  r = await call("GET", "/api/notifications", dA);
  check("donor receives match_found notification", r.status === 200 && r.data.notifications?.some((n) => n.type === "match_found"));
  check("unread count reported", r.data.unreadCount >= 1);
  const firstNote = r.data.notifications.find((n) => n.type === "match_found");
  r = await call("PATCH", `/api/notifications/${firstNote._id}/read`, dA);
  check("mark one notification read", r.status === 200);
  r = await call("PATCH", "/api/notifications/read-all", dA);
  check("mark all notifications read", r.status === 200);
  r = await call("GET", "/api/notifications", dA);
  check("unread count is 0 afterwards", r.data.unreadCount === 0);
  r = await call("PATCH", `/api/notifications/${firstNote._id}/read`, dB);
  check("another user cannot touch my notification", r.status === 404 || r.status === 403);

  r = await call("PATCH", `/api/request-matches/${firstMatch._id}/respond`, dB, { status: "accepted" });
  check("donor cannot answer someone else's match", r.status === 404 || r.status === 403);
  r = await call("PATCH", `/api/request-matches/${firstMatch._id}/respond`, dA, { status: "maybe" });
  check("invalid response value rejected", r.status === 400);
  r = await call("PATCH", `/api/request-matches/${firstMatch._id}/respond`, dA, { status: "accepted" });
  check("donor accepts", r.status === 200);
  r = await call("PATCH", `/api/request-matches/${firstMatch._id}/respond`, dA, { status: "declined" });
  check("cannot answer twice", r.status >= 400);
  r = await call("GET", "/api/notifications", h1);
  check("hospital notified when donor accepts", r.data.notifications?.some((n) => n.type === "match_accepted"));
  r = await call("GET", `/api/request-matches/${firstMatch._id}/contact`, h2);
  check("other hospital cannot reveal contact", r.status === 404 || r.status === 403);
  r = await call("POST", `/api/donations/verify/${firstMatch._id}`, h2, { units: 1 });
  check("other hospital cannot verify donation", r.status >= 400 && r.status < 500);
  r = await call("GET", "/api/request-matches/my-matches", dA);
  const mine = r.data.matches?.find((m) => String(m._id) === String(firstMatch._id));
  check("accepted donor now sees hospital contact", !!mine?.requestId?.hospitalId?.phone, JSON.stringify(mine)?.slice(0, 600));

  // ------------------------------------------------------------------
  section("F. Pagination, search, sort, filters");
  r = await call("GET", "/api/admin/users?page=1&limit=5", adminToken);
  check("page size respected", r.data.users?.length === 5 && r.data.totalPages >= 2);
  const p1 = r.data.users.map((u) => u._id).join();
  r = await call("GET", "/api/admin/users?page=2&limit=5", adminToken);
  check("page 2 differs from page 1", r.data.users?.length > 0 && r.data.users.map((u) => u._id).join() !== p1);
  r = await call("GET", "/api/admin/users?search=donor05", adminToken);
  check("search finds donor05", r.data.users?.length === 1 && /donor05/.test(r.data.users[0].email));
  const asc = (await call("GET", "/api/admin/users?sortBy=name&order=asc&limit=3", adminToken)).data.users[0].name;
  const desc = (await call("GET", "/api/admin/users?sortBy=name&order=desc&limit=3", adminToken)).data.users[0].name;
  check("sort asc vs desc differs", asc !== desc);
  r = await call("GET", "/api/admin/users?role=hospital", adminToken);
  check("role filter works", r.data.users?.every((u) => u.role === "hospital"));
  r = await call("GET", "/api/admin/blood-requests?status=open&bloodGroup=AB%2B", adminToken);
  check("request filters work", r.status === 200 && r.data.bloodRequests?.every((x) => x.status === "open" && x.bloodGroup === "AB+"));
  r = await call("GET", "/api/admin/audit-logs?entityType=BloodRequest&limit=5", adminToken);
  check("audit log filter + entries have IP/user/old/new", r.data.auditLogs?.length > 0 && "ipAddress" in r.data.auditLogs[0] && "newValue" in r.data.auditLogs[0] && "oldValue" in r.data.auditLogs[0]);

  // ------------------------------------------------------------------
  section("G. City management");
  const cityName = `ExtCity${STAMP % 100000}`;
  r = await call("POST", "/api/admin/cities", adminToken, { name: cityName, province: "Sindh" });
  check("create city", r.status === 201);
  r = await call("POST", "/api/admin/cities", adminToken, { name: cityName, province: "Sindh" });
  check("duplicate city rejected", r.status === 409);
  const cityDoc = await City.findOne({ name: cityName });
  r = await call("PUT", `/api/admin/cities/${cityDoc._id}`, adminToken, { name: `${cityName}X` });
  check("rename city", r.status === 200);
  r = await call("PATCH", `/api/admin/cities/${cityDoc._id}/status`, adminToken, { isActive: false });
  check("deactivate city", r.status === 200);
  r = await call("GET", "/api/public/cities");
  check("inactive city hidden from registration list", !r.data.cities.some((c) => String(c._id) === String(cityDoc._id)));
  r = await call("PATCH", `/api/admin/cities/${cityDoc._id}/status`, adminToken, { isActive: true });
  check("reactivate city", r.status === 200);
  await City.deleteOne({ _id: cityDoc._id });

  // ------------------------------------------------------------------
  section("H. Error handling and hardening");
  r = await call("GET", "/api/does-not-exist");
  check("unknown route returns JSON 404", r.status === 404 && r.type.includes("json"));
  r = await call("POST", "/api/auth/login", null, undefined, "{bad json");
  check("malformed JSON returns 400 (not 500)", r.status === 400);
  r = await call("GET", "/api/admin/dashboard", "not.a.valid.token");
  check("invalid JWT returns 401", r.status === 401);
  r = await call("POST", "/api/auth/login", null, { email: "nobody@x.com", password: "Whatever1" });
  check("unknown user: generic 401", r.status === 401);
  r = await call("POST", "/api/auth/register", null, { name: "Big", email: "big@x.com", password: "Abcdefg1", role: "donor", pad: "x".repeat(1_200_000) });
  check("oversized body rejected (413)", r.status === 413);
  const corsRes = await fetch(`${BASE}/api/public/stats`, { headers: { Origin: "http://evil.example" } });
  check("CORS does not allow unknown origin", corsRes.headers.get("access-control-allow-origin") !== "http://evil.example");
  const sec = await fetch(`${BASE}/api/public/stats`);
  check("security headers present (helmet)", !!sec.headers.get("x-content-type-options") && !sec.headers.get("x-powered-by"));

  // ------------------------------------------------------------------
  section("I. Expiry edge cases (direct service tests)");
  const hosp = await Hospital.findOne({ licenceNo: "LIC-DEMO-1000" });
  const donorDoc = await Donor.findOne({});
  const donorDoc2 = await Donor.findOne({ _id: { $ne: donorDoc._id } });

  // accepted reservation is released when the request expires
  const expReq = await BloodRequest.create({ hospitalId: hosp._id, bloodGroup: "O+", unitsNeeded: 1, urgency: "Normal", requiredBy: new Date(Date.now() - 1000), ward: TAG, unitsAccepted: 1 });
  const accMatch = await RequestMatch.create({ requestId: expReq._id, donorId: donorDoc._id, matchScore: 50, rank: 1, status: "accepted" });
  await processExpiredRequests();
  const expAfter = await BloodRequest.findById(expReq._id);
  const accAfter = await RequestMatch.findById(accMatch._id);
  check("expired request becomes 'expired'", expAfter.status === "expired");
  check("accepted reservation released on expiry", expAfter.unitsAccepted === 0 && accAfter.status === "cancelled");

  // donor who never answers within the response window -> no_response
  const liveReq = await BloodRequest.create({ hospitalId: hosp._id, bloodGroup: "O+", unitsNeeded: 1, urgency: "Normal", requiredBy: new Date(Date.now() + 5 * 3600 * 1000), ward: TAG });
  const staleMatch = await RequestMatch.create({ requestId: liveReq._id, donorId: donorDoc2._id, matchScore: 50, rank: 1, status: "notified", notifiedAt: new Date(Date.now() - 26 * 3600 * 1000) });
  await processNoResponseMatches();
  check("unanswered notification (26h) -> no_response", (await RequestMatch.findById(staleMatch._id)).status === "no_response");
  r = await call("GET", "/api/admin/audit-logs?action=BLOOD_REQUEST_EXPIRED", adminToken);
  check("expiry written to audit log", r.data.totalLogs >= 1);

  // ------------------------------------------------------------------
  section("Cleanup of EXT-TEST data");
  const reqs = await BloodRequest.find({ ward: new RegExp(TAG) }).select("_id");
  const ids = reqs.map((x) => x._id);
  await RequestMatch.deleteMany({ requestId: { $in: ids } });
  await Notification.deleteMany({ requestId: { $in: ids } });
  await BloodRequest.deleteMany({ _id: { $in: ids } });
  const extUsers = await User.find({ email: new RegExp(`^ext\\.`) }).select("_id");
  await Donor.deleteMany({ userId: { $in: extUsers.map((u) => u._id) } });
  await Hospital.deleteMany({ userId: { $in: extUsers.map((u) => u._id) } });
  await User.deleteMany({ _id: { $in: extUsers.map((u) => u._id) } });
  console.log(`  removed ${ids.length} test requests and ${extUsers.length} test users`);
  await mongoose.disconnect();
};

run()
  .catch((error) => {
    failed++;
    failures.push(`CRASH: ${error.message}`);
    console.error("\nTest run crashed:", error);
  })
  .finally(() => {
    console.log(`\n==== EXTENDED RESULT: ${passed} passed, ${failed} failed ====`);
    if (failures.length) console.log("Failed:\n - " + failures.join("\n - "));
    process.exit(failed ? 1 : 0);
  });
