// End-to-end API test for DonorNexa. Run with the server started:
//   npm run dev            (terminal 1)
//   npm run test:api       (terminal 2)
// Needs: npm run seed:cities, create:admin, seed:demo.
require("dotenv").config();

const mongoose = require("mongoose");

const BASE = process.env.BASE_URL || "http://localhost:5000";
const DOMAIN = "@donornexa.test";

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

const section = (title) => console.log(`\n=== ${title}`);

const call = async (method, path, token, body) => {
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });

  const type = response.headers.get("content-type") || "";
  const data = type.includes("json") ? await response.json() : await response.text();

  return { status: response.status, data, type };
};

const login = async (email, password) => {
  const r = await call("POST", "/api/auth/login", null, { email, password });
  return r.status === 200 ? r.data.token : null;
};

const hoursFromNow = (h) => new Date(Date.now() + h * 3600 * 1000).toISOString();

const run = async () => {
  // ------------------------------------------------------------------
  section("1. Public (guest) endpoints");
  let r = await call("GET", "/api/public/stats");
  check("stats returns counts", r.status === 200 && r.data.statistics?.registeredDonors >= 30, JSON.stringify(r.data));

  r = await call("GET", "/api/public/active-emergencies");
  check("emergency board works", r.status === 200 && Array.isArray(r.data.emergencies));
  const leaked = JSON.stringify(r.data).match(/phone|hospitalName|patient|email/i);
  check("board hides phone/name/hospital", !leaked, String(leaked));
  check("board has countdown", r.data.emergencies.length === 0 || r.data.emergencies[0].countdownSeconds >= 0);

  r = await call("GET", "/api/public/cities");
  check("public cities list", r.status === 200 && r.data.cities.length >= 5);
  const karachi = r.data.cities.find((c) => c.name === "Karachi");

  // ------------------------------------------------------------------
  section("2. Registration validation + security");
  r = await call("POST", "/api/auth/register", null, { name: "T", email: "bad", password: "Abcdefg1", role: "donor" });
  check("invalid email rejected", r.status === 400);
  r = await call("POST", "/api/auth/register", null, { name: "T", email: "t1@x.com", password: "short", role: "donor" });
  check("weak password rejected", r.status === 400);
  r = await call("POST", "/api/auth/register", null, { name: "T", email: "t1@x.com", password: "Abcdefg1", role: "admin" });
  check("cannot self-register as admin", r.status === 400);
  r = await call("POST", "/api/auth/login", null, { email: { $gt: "" }, password: { $gt: "" } });
  check("NoSQL injection login blocked", r.status === 400 || r.status === 401);
  r = await call("GET", "/api/admin/dashboard");
  check("no token -> 401", r.status === 401);

  // ------------------------------------------------------------------
  section("3. Login for every role + RBAC");
  const adminToken = await login(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD);
  check("admin login", !!adminToken, "(check ADMIN_EMAIL / ADMIN_PASSWORD in .env)");
  const donorToken = await login(`donor01${DOMAIN}`, "Donor@1234");
  check("donor login", !!donorToken);
  const hospitalToken = await login(`hospital01${DOMAIN}`, "Hospital@1234");
  check("approved hospital login", !!hospitalToken);
  const pendingToken = await login(`hospital06${DOMAIN}`, "Hospital@1234");
  check("pending hospital login", !!pendingToken);
  if (!adminToken || !donorToken || !hospitalToken || !pendingToken) {
    console.log("\nStopping: seed data or admin missing.");
    return;
  }

  r = await call("GET", "/api/admin/dashboard", donorToken);
  check("donor blocked from admin (403)", r.status === 403);
  r = await call("POST", "/api/blood-requests", donorToken, {});
  check("donor blocked from creating requests (403)", r.status === 403);

  // ------------------------------------------------------------------
  section("4. Donor module");
  r = await call("GET", "/api/donors/profile", donorToken);
  check("donor profile + eligibility block", r.status === 200 && typeof r.data.eligibility?.eligible === "boolean" && r.data.eligibility.cooldownDays === 90, JSON.stringify(r.data.eligibility));
  r = await call("PATCH", "/api/donors/availability", donorToken, { availability: false });
  check("availability OFF", r.status === 200 && r.data.availability === false);
  r = await call("PATCH", "/api/donors/availability", donorToken, { availability: true });
  check("availability ON", r.status === 200 && r.data.availability === true);
  r = await call("PUT", "/api/donors/profile", donorToken, { phone: "12345" });
  check("bad mobile rejected", r.status === 400);
  r = await call("PUT", "/api/donors/profile", donorToken, { cnic: "123" });
  check("bad CNIC rejected", r.status === 400);

  // ------------------------------------------------------------------
  section("5. Hospital rules");
  r = await call("POST", "/api/blood-requests", pendingToken, {
    bloodGroup: "A+", unitsNeeded: 1, urgency: "Normal", requiredBy: hoursFromNow(5), ward: "ICU"
  });
  check("pending hospital cannot create request (403)", r.status === 403);

  r = await call("POST", "/api/blood-requests", hospitalToken, {
    bloodGroup: "A+", unitsNeeded: 1, urgency: "Normal", requiredBy: hoursFromNow(-1), ward: "ICU"
  });
  check("past deadline rejected", r.status === 400);

  // Max 3 open Critical
  const criticalIds = [];
  let limitHit = false;
  for (let i = 0; i < 5; i++) {
    r = await call("POST", "/api/blood-requests", hospitalToken, {
      bloodGroup: "O+", unitsNeeded: 1, urgency: "Critical", requiredBy: hoursFromNow(3), ward: "Emergency"
    });
    if (r.status === 201) criticalIds.push(r.data.bloodRequest._id);
    if (r.status === 409) { limitHit = true; break; }
  }
  check("4th open Critical request is blocked (max 3)", limitHit);

  // Cancel path lowers trust score and releases matches
  if (criticalIds.length) {
    const before = (await call("GET", "/api/hospitals/profile", hospitalToken)).data.hospital.trustScore;
    r = await call("PUT", `/api/blood-requests/${criticalIds[0]}/cancel`, hospitalToken);
    check("hospital cancel works", r.status === 200);
    check("cancel lowers trust score", r.data.trustScore === Math.max(0, before - 5), `before=${before} after=${r.data.trustScore}`);
    for (const id of criticalIds.slice(1)) await call("PUT", `/api/blood-requests/${id}/cancel`, hospitalToken);
  }

  // ------------------------------------------------------------------
  section("6. Matching engine + concurrency");
  r = await call("POST", "/api/blood-requests", hospitalToken, {
    bloodGroup: "AB+", unitsNeeded: 1, urgency: "Normal", requiredBy: hoursFromNow(6), ward: "Surgery", notes: "smoke test"
  });
  check("create AB+ request", r.status === 201);
  const requestId = r.data.bloodRequest?._id;

  r = await call("POST", `/api/request-matches/request/${requestId}`, hospitalToken);
  check("matches generated (compatible groups)", r.status === 201 && r.data.createdCount > 0, JSON.stringify(r.data).slice(0, 200));
  check("compatible groups include O-", r.data.compatibleBloodGroups?.includes("O-"));
  check("ranking breakdown returned", !!r.data.rankedResults?.[0]?.rankingBreakdown);

  r = await call("GET", `/api/request-matches/request/${requestId}`, hospitalToken);
  check("ranked donor list for hospital", r.status === 200 && r.data.matches.length > 0);
  check("phone is masked in list", r.data.matches.every((m) => /\*\*/.test(m.donor.maskedPhone)) && !JSON.stringify(r.data).match(/03\d\d-\d{7}/));
  check("list is ranked 1..n", r.data.matches[0].rank === 1);

  // Find every seeded donor that received a match for this request
  const matched = [];
  for (let i = 1; i <= 32; i++) {
    const t = await login(`donor${String(i).padStart(2, "0")}${DOMAIN}`, "Donor@1234");
    if (!t) continue;
    const m = await call("GET", "/api/request-matches/my-matches", t);
    const mine = m.data.matches?.find((x) => String(x.requestId?._id) === String(requestId));
    if (mine) matched.push({ token: t, matchId: mine._id, hasPhone: !!mine.requestId?.hospitalId?.phone });
  }
  check("at least 2 donors were matched", matched.length >= 2, `matched=${matched.length}`);
  check("hospital phone hidden before accepting", matched.every((m) => !m.hasPhone));

  // Simultaneous acceptance of a 1-unit request: exactly one must win
  const results = await Promise.all(
    matched.slice(0, 5).map((m) => call("PATCH", `/api/request-matches/${m.matchId}/respond`, m.token, { status: "accepted" }))
  );
  const wins = results.filter((x) => x.status === 200).length;
  check("concurrency: exactly 1 of simultaneous accepts wins", wins === 1, `wins=${wins} statuses=${results.map((x) => x.status)}`);
  const winnerIdx = results.findIndex((x) => x.status === 200);

  r = await call("GET", `/api/blood-requests/${requestId}`, hospitalToken);
  check("units never over-allocated", r.data.bloodRequest.unitsAccepted === 1);

  // Decline with reason by a donor who was not part of the race
  if (matched.length > 5) {
    const decliner = matched[5];
    r = await call("PATCH", `/api/request-matches/${decliner.matchId}/respond`, decliner.token, { status: "declined", declineReason: "Travelling" });
    check("decline with reason", r.status === 200);
  }

  // ------------------------------------------------------------------
  section("7. Privacy reveal + donation + badges");
  const winner = matched[winnerIdx];
  r = await call("GET", `/api/request-matches/${matched[(winnerIdx + 1) % matched.length].matchId}/contact`, hospitalToken);
  check("contact of non-accepted donor is refused (403)", r.status === 403);

  r = await call("GET", `/api/request-matches/${winner.matchId}/contact`, hospitalToken);
  check("contact revealed after acceptance", r.status === 200 && /^03\d\d-\d{7}$/.test(r.data.contact?.phone || ""));

  r = await call("GET", "/api/admin/audit-logs?action=DONOR_CONTACT_REVEALED", adminToken);
  check("reveal is written to audit log", r.status === 200 && r.data.totalLogs >= 1);

  const invBefore = (await call("GET", "/api/inventory", hospitalToken)).data.inventory.find((i) => i.bloodGroup === "AB+")?.unitsAvailable || 0;
  r = await call("POST", `/api/donations/verify/${winner.matchId}`, hospitalToken, { units: 1 });
  check("hospital verifies donation", r.status === 201, JSON.stringify(r.data).slice(0, 200));
  const invAfter = (await call("GET", "/api/inventory", hospitalToken)).data.inventory.find((i) => i.bloodGroup === "AB+")?.unitsAvailable || 0;
  check("inventory increased by 1", invAfter === invBefore + 1, `${invBefore}->${invAfter}`);

  r = await call("GET", `/api/blood-requests/${requestId}`, hospitalToken);
  check("request became fulfilled", r.data.bloodRequest.status === "fulfilled");

  r = await call("POST", `/api/donations/verify/${winner.matchId}`, hospitalToken, { units: 1 });
  check("duplicate donation rejected", r.status >= 400);

  r = await call("GET", "/api/donations/my-history", winner.token);
  check("donor history has badges", r.status === 200 && r.data.badges?.[0]?.earned === true);
  r = await call("GET", "/api/donors/profile", winner.token);
  check("donor now in cool-down with 'eligible again on'", r.data.eligibility?.eligible === false && !!r.data.eligibility?.eligibleAgainOn);

  r = await call("PUT", "/api/inventory", hospitalToken, { bloodGroup: "A+", unitsAvailable: 9 });
  check("manual inventory update", r.status === 200 && r.data.inventory.unitsAvailable === 9);

  r = await call("GET", `/api/hospitals/donors/search?bloodGroup=A%2B`, hospitalToken);
  check("live donor search is anonymised", r.status === 200 && !JSON.stringify(r.data).match(/phone|email|name/i));

  // ------------------------------------------------------------------
  section("8. Admin module");
  for (const [label, path] of [
    ["dashboard", "/api/admin/dashboard"],
    ["recent activities", "/api/admin/recent-activities"],
    ["weekly analytics", "/api/admin/analytics/weekly-requests"],
    ["blood-group analytics", "/api/admin/analytics/blood-groups"],
    ["fulfilment analytics", "/api/admin/analytics/fulfillment"],
    ["users sorted + paginated", "/api/admin/users?sortBy=name&order=asc&page=1&limit=5"],
    ["all hospitals", "/api/admin/hospitals?status=approved"],
    ["pending hospitals", "/api/admin/hospitals/pending"],
    ["blood requests filter", "/api/admin/blood-requests?urgency=Critical"],
    ["inventory", "/api/admin/inventory"],
    ["donations", "/api/admin/donations"],
    ["audit logs", "/api/admin/audit-logs?page=1"],
    ["settings", "/api/admin/settings"],
    ["cities", "/api/admin/cities"]
  ]) {
    r = await call("GET", path, adminToken);
    check(`admin ${label}`, r.status === 200, `status=${r.status}`);
  }

  for (const name of ["blood-requests", "donations", "inventory", "users", "audit-logs"]) {
    r = await call("GET", `/api/admin/reports/${name}`, adminToken);
    check(`CSV export ${name}`, r.status === 200 && r.type.includes("text/csv"));
  }

  r = await call("PUT", "/api/admin/settings", adminToken, { donationCooldownDays: 60 });
  check("admin changes cool-down", r.status === 200);
  r = await call("PUT", "/api/admin/settings", adminToken, { donationCooldownDays: 90 });
  check("admin restores cool-down to 90", r.status === 200);

  r = await call("POST", "/api/admin/cities", adminToken, { name: `TestCity${Date.now() % 10000}`, province: "Sindh" });
  check("admin creates city", r.status === 201);

  r = await call("GET", "/api/admin/users?role=donor&search=donor02", adminToken);
  const userId = r.data.users?.[0]?._id;
  r = await call("PATCH", `/api/admin/users/${userId}/status`, adminToken, { status: "blocked" });
  check("admin blocks user", r.status === 200);
  const blockedLogin = await call("POST", "/api/auth/login", null, { email: `donor02${DOMAIN}`, password: "Donor@1234" });
  check("blocked user cannot login (403)", blockedLogin.status === 403);
  r = await call("PATCH", `/api/admin/users/${userId}/status`, adminToken, { status: "active" });
  check("admin unblocks user", r.status === 200);
  r = await call("GET", "/api/admin/audit-logs?action=USER_BLOCKED", adminToken);
  check("block action audited", r.data.totalLogs >= 1);

  // Admin cancel releases reservations (regression for the leak bug)
  r = await call("POST", "/api/blood-requests", hospitalToken, {
    bloodGroup: "AB+", unitsNeeded: 2, urgency: "Normal", requiredBy: hoursFromNow(6), ward: "ICU"
  });
  const adminCancelId = r.data.bloodRequest._id;
  await call("POST", `/api/request-matches/request/${adminCancelId}`, hospitalToken);
  r = await call("PATCH", `/api/admin/blood-requests/${adminCancelId}/cancel`, adminToken);
  check("admin cancels request and closes matches", r.status === 200 && r.data.bloodRequest.unitsAccepted === 0);

  const pendingList = await call("GET", "/api/admin/hospitals/pending", adminToken);
  check("pending hospital visible to admin", pendingList.data.hospitals?.some((h) => /Pending Care/.test(h.hospitalName)));
  const pendingHospital = pendingList.data.hospitals?.find((h) => /Pending Care/.test(h.hospitalName));
  if (pendingHospital) {
    r = await call("GET", `/api/admin/hospitals/${pendingHospital._id}/licence`, adminToken);
    check("admin can open licence PDF", r.status === 200 || r.status === 404);
  }
  r = await call("GET", "/uploads/demo-licence.pdf");
  check("licence PDF is not public (403)", r.status === 403);

  // ------------------------------------------------------------------
  section("9. Auto-expiry (direct service test)");
  await mongoose.connect(process.env.MONGO_URI);
  const BloodRequest = require("../models/BloodRequest");
  const RequestMatch = require("../models/RequestMatch");
  const Hospital = require("../models/Hospital");
  const Donor = require("../models/Donor");
  const { processExpiredRequests } = require("../utils/requestExpiryService");

  const hospital = await Hospital.findOne({ licenceNo: "LIC-DEMO-1000" });
  const donor = await Donor.findOne({});
  const expiring = await BloodRequest.create({
    hospitalId: hospital._id, bloodGroup: "O+", unitsNeeded: 1, urgency: "Normal",
    requiredBy: new Date(Date.now() - 60 * 1000), ward: "Expiry test"
  });
  const staleMatch = await RequestMatch.create({
    requestId: expiring._id, donorId: donor._id, matchScore: 50, rank: 1, status: "notified"
  });

  await processExpiredRequests();

  const afterRequest = await BloodRequest.findById(expiring._id);
  const afterMatch = await RequestMatch.findById(staleMatch._id);
  check("overdue request marked expired", afterRequest.status === "expired");
  check("unanswered match marked no_response", afterMatch.status === "no_response");

  await RequestMatch.deleteOne({ _id: staleMatch._id });
  await BloodRequest.deleteOne({ _id: expiring._id });
  await mongoose.disconnect();
};

run()
  .catch((error) => {
    failed++;
    failures.push(`CRASH: ${error.message}`);
    console.error("\nTest run crashed:", error);
  })
  .finally(() => {
    console.log(`\n==== RESULT: ${passed} passed, ${failed} failed ====`);
    if (failures.length) console.log("Failed:\n - " + failures.join("\n - "));
    process.exit(failed ? 1 : 0);
  });
