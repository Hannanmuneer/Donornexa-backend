# DonorNexa - Backend (Node.js + Express + MongoDB)

## Setup
```bash
npm install
cp .env.example .env      # fill MONGO_URI, JWT_SECRET (32+ chars), ADMIN_*
npm run seed:cities
npm run create:admin
npm run seed:demo         # 32 donors, 6 hospitals, 22 requests
npm run create:views      # MongoDB view v_eligible_donors
npm run dev
npm run test:api          # in a second terminal, end-to-end test
```
MongoDB must be a replica set (Atlas is) because transactions are used.

## Test credentials
| Role | Email | Password |
|---|---|---|
| Admin | ADMIN_EMAIL from .env | ADMIN_PASSWORD |
| Donor | donor01@donornexa.test ... donor32@donornexa.test | Donor@1234 |
| Hospital (approved) | hospital01 ... hospital05 @donornexa.test | Hospital@1234 |
| Hospital (pending) | hospital06@donornexa.test | Hospital@1234 |

## CEP rule -> file
| Rule | File |
|---|---|
| ABO/Rh compatibility map | utils/bloodCompatibility.js |
| Eligibility (age, weight, availability, active, cool-down) | utils/donorEligibility.js |
| Ranking, Top-N, Critical widens pool | controllers/requestMatchController.js (createRequestMatches) |
| Concurrency (transaction + atomic update) | controllers/requestMatchController.js (respondToMatch), controllers/donationController.js |
| Auto-expiry / no response | utils/requestExpiryService.js (started in server.js) |
| Masked phone, reveal after accept (audited) | controllers/hospitalMatchController.js |
| Max 3 Critical, trust score | utils/criticalRequestLimit.js, controllers/bloodRequestController.js |
| Audit trail | utils/auditLogHelper.js (used everywhere) |
| CSV export | utils/csvExport.js, controllers/adminReportController.js, adminExtraController.js |
| Regex validation (CNIC, mobile, email) | utils/validators.js |
| Uploads (MIME + magic bytes) | middleware/uploadMiddleware.js |
| Security | server.js (helmet, rate limit, CORS), middleware/sanitizeMiddleware.js, bcrypt, JWT |
| Error log file | utils/logger.js -> logs/error.log |
| View | scripts/createViews.js |
| Trigger equivalent | donationController: last_donation_date updated inside the donation transaction |

## Indexes (justification)
donors {bloodGroup, city, availability} donor-pool search; donors {lastDonationDate} cool-down;
blood_requests {status, requiredBy} expiry scan and public board; {hospitalId, urgency, status} critical-limit count;
request_matches {requestId, donorId} UNIQUE, {donorId, status}, {requestId, status, rank};
notifications {userId, isRead, createdAt}; audit_logs {createdAt}, {action, createdAt}, {entityType, entityId}.
