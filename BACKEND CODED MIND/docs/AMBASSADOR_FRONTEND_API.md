# Ambassador Frontend API Guide

This guide documents the ambassador API currently available in the backend. Ambassador applications can be submitted by unregistered applicants (no token required) or linked to an existing student `User`; applying does not create a Firebase account.

## Setup

Configure the backend origin in the frontend, for example:

```js
const API_ORIGIN = import.meta.env.VITE_API_ORIGIN;
const AMBASSADOR_API = `${API_ORIGIN}/api/ambassadors`;
const ADMIN_API = `${API_ORIGIN}/api/admin`;
```

Except for `POST /api/ambassadors/apply` (which does not require a token, though an optional Firebase ID token is supported), all ambassador view/dashboard endpoints require a Firebase ID token:

```http
Authorization: Bearer <firebase-id-token>
Content-Type: application/json
```

Admin endpoints (for viewing applications and approving/rejecting) require a token whose Firebase custom claims include `admin: true`. Do not send a user ID or ambassador ID as proof of ownership; the backend resolves the signed-in ambassador from the token.

## Student/Ambassador Endpoints

### Submit an application

`POST /api/ambassadors/apply`

No authentication token is required. Unregistered applicants can submit directly by providing `email` in the JSON body. If an optional `Authorization: Bearer <firebase-id-token>` header is provided, email is taken from the authenticated account and the application is linked to that user.

Required JSON fields:

```json
{
  "fullName": "Alex Student",
  "email": "alex@example.com",
  "phone": "+260...",
  "whatsappNumber": "+260...",
  "institution": "Example University",
  "programme": "Computer Science",
  "reason": "I want to support students on campus.",
  "preferredPromotionMethods": ["Campus promotions", "Social media"],
  "hoursPerWeek": 5,
  "campusActivities": true,
  "termsAccepted": true,
  "dataConsent": true
}
```

Optional fields:

```json
{
  "campus": "Main campus",
  "socialMediaPlatforms": ["Instagram", "TikTok"],
  "instagramUsername": "alex",
  "facebookProfile": "",
  "tiktokUsername": "alex",
  "previousMarketingExperience": ""
}
```

Success returns `201`:

```json
{
  "message": "Ambassador application submitted",
  "ambassador": {
    "_id": "...",
    "ambassadorId": "CMA-000001",
    "status": "pending"
  }
}
```

An existing application returns `409`. Applications start with `pending` status. This route expects `hoursPerWeek` to be numeric and both agreement fields to be the boolean `true`.

### Get current application

`GET /api/ambassadors/me`

Returns `{ "ambassador": { ... } }`. Returns `404` if no application exists.

### Get dashboard

`GET /api/ambassadors/dashboard`

Available only after approval. Returns `403` for pending, rejected, or suspended records.

The response contains:

```json
{
  "summary": {
    "ambassadorId": "CMA-000001",
    "referralCode": "ALEX...",
    "referralUrl": "https://codedmastery.com/register?ref=ALEX...",
    "status": "approved",
    "totalReferrals": 0,
    "totalRegisteredReferrals": 0,
    "totalConvertedReferrals": 0,
    "totalSuccessfulSubscriptions": 0,
    "totalCommissionsEarned": "0.00",
    "pendingCommissions": "0.00",
    "approvedCommissions": "0.00",
    "paidCommissions": "0.00",
    "outstandingBalance": "0.00"
  },
  "referrals": [],
  "commissions": []
}
```

Money fields are decimal strings, not JavaScript floating-point values. Referral entries include populated referred-user fields (`name`, `email`, `status`, and `subscription`). Avoid exposing more personal information than the UI needs.

### Get referral history

`GET /api/ambassadors/referrals?page=1&limit=20&status=registered`

- `page` defaults to `1`; `limit` defaults to `20` and is capped at `100`.
- Optional `status`: `registered`, `converted`, `cancelled`, or `disqualified`.
- Response: `{ "items": [...], "pagination": { "page", "limit", "total", "pages" } }`.

### Get commission history

`GET /api/ambassadors/commissions?page=1&limit=20&status=pending`

Optional `status`: `pending`, `approved`, `paid`, `reversed`, or `rejected`. Response uses the same `items` and `pagination` shape.

### Get payout history

`GET /api/ambassadors/payouts?page=1&limit=20`

Response uses the same `items` and `pagination` shape.

### Submit or update payout details

`POST /api/ambassadors/payout-details`

Only approved ambassadors may submit details. Use one of the exact supported payment method values:

- `MTN Mobile Money`
- `Airtel Money`
- `Zamtel Kwacha`
- `Bank transfer`

Mobile money example:

```json
{
  "paymentMethod": "MTN Mobile Money",
  "provider": "MTN",
  "accountHolderName": "Alex Student",
  "mobileMoneyNumber": "+260..."
}
```

Bank transfer example:

```json
{
  "paymentMethod": "Bank transfer",
  "provider": "Example Bank",
  "accountHolderName": "Alex Student",
  "bankAccountDetails": "..."
}
```

On success returns `{ "message": "Payout details submitted for verification", "details": { ... } }`. Treat account details as sensitive. The user can retrieve them through this response when submitted; do not store them in frontend logs or analytics.

## Referral Registration

Approved ambassadors share the `referralUrl` returned by the dashboard. The registration frontend should preserve its `ref` query parameter through Firebase sign-up and submit it when creating the existing backend user:

`POST /auth/register`

```json
{
  "username": "New Student",
  "phone": "+260...",
  "course_name": "Java",
  "plan": "Premium",
  "ref": "AMBASSADORREFERRALCODE"
}
```

The backend derives the new student's Firebase identity from the bearer token. Invalid or inactive referral codes and self-referrals return `400`; existing registration behavior otherwise remains in place. Do not let users change the referral code after successful registration.

## Admin Endpoints

Admin endpoints use `ADMIN_API` and require the Firebase admin claim.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/admin/ambassadors?status=pending&page=1&limit=20&search=alex` | List/search applications |
| `GET` | `/api/admin/ambassadors/:id` | View application |
| `PATCH` | `/api/admin/ambassadors/:id/approve` | Approve; generates referral code and URL |
| `PATCH` | `/api/admin/ambassadors/:id/reject` | Reject with optional reason |
| `PATCH` | `/api/admin/ambassadors/:id/suspend` | Suspend |
| `PATCH` | `/api/admin/ambassadors/:id/reactivate` | Reactivate an approved ambassador |
| `GET` | `/api/admin/ambassadors/:id/performance` | View referral and commission activity |
| `GET` | `/api/admin/ambassador-commissions?status=pending&page=1&limit=20` | List/filter commissions |
| `PATCH` | `/api/admin/ambassador-commissions/:id/approve` | Approve a pending commission |
| `PATCH` | `/api/admin/ambassador-commissions/:id/reject` | Reject a commission |
| `PATCH` | `/api/admin/ambassador-commissions/:id/reverse` | Reverse an unpaid commission |
| `PATCH` | `/api/admin/ambassador-commission-setting` | Update the commission rate |
| `GET` | `/api/admin/ambassador-payout-details?verificationStatus=pending` | List payout details |
| `PATCH` | `/api/admin/ambassador-payout-details/:id/verify` | Verify or reject payout details |
| `POST` | `/api/admin/ambassador-payouts` | Create payout for approved commissions |
| `GET` | `/api/admin/ambassador-payouts?status=processing` | List/filter payouts |
| `PATCH` | `/api/admin/ambassador-payouts/:id/complete` | Mark manual payout complete |
| `GET` | `/api/admin/ambassador-reports?from=2026-01-01&to=2026-12-31` | Get summary and performance reports |

Reject application:

```json
{ "reason": "Application does not meet programme requirements." }
```

Update the commission setting. `commissionRate` is a decimal fraction: `0.1` means 10%, not `10`:

```json
{ "commissionRate": "0.10", "currency": "ZMW" }
```

Create a payout. The commission IDs must belong to this ambassador, be approved, and not already be included in a payout. Verified payout details must exist:

```json
{
  "ambassadorId": "AMBASSADOR_MONGODB_ID",
  "commissionIds": ["COMMISSION_MONGODB_ID"],
  "paymentMethod": "MTN Mobile Money",
  "notes": "December payout"
}
```

Completing a payout requires the administrator's confirmed transfer reference:

```json
{
  "transactionReference": "PROVIDER-REFERENCE",
  "notes": "Transferred manually"
}
```

The frontend must not present a payout as transferred until an administrator has completed it. A reference is required; the backend does not perform the mobile-money or bank transfer itself.

## Common Errors

Most errors are JSON with an `error` field. Handle at least:

- `401`: missing, invalid, or expired Firebase token.
- `403`: not an admin, ambassador not approved, or access not allowed.
- `404`: application, commission, payout, or user not found.
- `409`: duplicate application, already-approved record, or unavailable commission for payout.
- `400`: invalid/missing input, invalid referral code, or unverified payout details.

## Current Backend Integration Notes

- Commission settings can be managed through the admin endpoint. The default is 10%.
- The backend has no existing verified payment webhook or subscription transaction model. The frontend must not create or confirm commissions; commission creation still needs to be called from a future verified-payment backend workflow.
- Responses currently return Mongoose record shapes. Treat unknown fields as optional and do not assume fields outside the examples are stable API guarantees.
