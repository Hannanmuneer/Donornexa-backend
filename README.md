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


## Indexes (justification)
donors {bloodGroup, city, availability} donor-pool search; donors {lastDonationDate} cool-down;
blood_requests {status, requiredBy} expiry scan and public board; {hospitalId, urgency, status} critical-limit count;
request_matches {requestId, donorId} UNIQUE, {donorId, status}, {requestId, status, rank};
notifications {userId, isRead, createdAt}; audit_logs {createdAt}, {action, createdAt}, {entityType, entityId}.
