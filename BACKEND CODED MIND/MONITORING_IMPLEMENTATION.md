# Coded Mastery – Backend Centralized Logging & Monitoring (Phase 1)

This document describes the Phase 1 backend centralized logging and monitoring infrastructure implemented for **Coded Mastery**. It serves as both an architectural guide for backend developers and the integration contract for Phase 2 (React + Vite frontend error reporting) and Phase 3 (Admin monitoring dashboard).

---

## 1. Architecture Overview

The monitoring system operates as a non-intrusive layer around the existing Express + Mongoose + Firebase Authentication application:

- **Structured Console Logging (`services/logger.js`)**: Uses `pino` and `pino-http` to emit structured JSON logs to `stdout` (collected by Render in production), with automatic request/user context injection via `AsyncLocalStorage` (`utils/requestContext.js`) and strict sensitive-data redaction (`utils/logSanitizer.js`).
- **Request Correlation (`middleware/requestId.js`)**: Assigns every incoming request a unique UUID v4 (`req.requestId`), returns it via the `X-Request-Id` response header, sanitizes any untrusted incoming `X-Request-Id` into `req.correlationId`, and extracts normalized client IP & device metadata (`utils/requestMetadata.js`).
- **API Request Monitoring (`middleware/requestMonitoring.js`)**: Measures request duration with `process.hrtime.bigint()`, detects slow requests (`SLOW_REQUEST_THRESHOLD_MS`), records controller-caught `5xx` errors without duplicating records from `errorHandler`, and logs `401`/`403` authentication failures on `/auth/*` or token-bearing requests.
- **MongoDB Persistence (`models/ActivityLog.js`, `models/ErrorLog.js`)**: Stores domain activity events and error records asynchronously with connection readiness checks, write timeouts, and TTL retention indexes.
- **Durable Fallback (`services/durableFallbackLogger.js`)**: If MongoDB is disconnected or a write fails, `ErrorLog` records and critical database disconnect events are written safely to `logs/fallback-errors.ndjson` (size-capped at 10 MB) and Pino logs so critical diagnostics are not silently discarded.
- **Centralized Error Handling (`middleware/errorHandler.js`)**: Classifies operational, validation, database, upload, and unexpected server errors, persists sanitized `ErrorLog` documents once per request, and returns consistent JSON error responses without leaking stack traces.
- **System & External Service Logging (`services/systemLogger.js`)**: Hooks Mongoose connection lifecycle events (`connected`, `disconnected`, `reconnected`, `error`), Node process signals (`unhandledRejection`, `uncaughtException`, `SIGTERM`, `SIGINT`), and external integrations (Firebase Admin, Resend email service, Cloudinary, ImageKit, Cloudflare R2).
- **Frontend Error Ingestion (`routes/monitoringRoutes.js`, `controllers/monitoringController.js`)**: Exposes `POST /api/monitoring/frontend-error` with strict payload limits, validation, sanitization, rate limiting, and optional Firebase user association.

---

## 2. Files Created

| File | Purpose |
| --- | --- |
| `app.js` | Express application factory (`createApp`) with full middleware stack and route mounting |
| `config/monitoring.js` | Environment configuration parser (log levels, slow threshold, retention days, proxy trust, rate limits) |
| `utils/logSanitizer.js` | Sanitizes strings, URLs/query params, nested objects, and Error messages/stack traces |
| `utils/requestContext.js` | `AsyncLocalStorage` request context store and server-verified `getUserContext(req)` extractor |
| `utils/requestMetadata.js` | Normalizes `req.ip` and parses User-Agent into `browser`, `platform`, `deviceType`, and `origin` |
| `models/ActivityLog.js` | Mongoose schema and indexes (including configurable TTL) for user activity events |
| `models/ErrorLog.js` | Mongoose schema and indexes (including configurable TTL) for backend/frontend errors |
| `services/durableFallbackLogger.js` | Append-only NDJSON fallback file writer when MongoDB is unavailable |
| `services/logger.js` | Pino structured logger service (`info`, `warn`, `error`, `fatal`, `debug`, `child`) and `pino-http` factory |
| `services/errorLogger.js` | Safe, non-blocking, timeout-guarded `ErrorLog` persistence with fallback |
| `services/activityLogger.js` | Reusable `ActivityLog` service and `ACTIVITY_EVENTS` constants |
| `services/systemLogger.js` | Infrastructure and external service failure logging helpers |
| `middleware/requestId.js` | UUID v4 `req.requestId` generation, `X-Request-Id` header, and `AsyncLocalStorage` binding |
| `middleware/userContext.js` | Reusable `captureUserContext` middleware for post-auth route inspection |
| `middleware/requestMonitoring.js` | Request latency tracking, slow request warnings, and uncaptured 5xx/auth failure logging |
| `middleware/errorHandler.js` | `AppError`, `classifyError`, `notFoundHandler`, and centralized `errorHandler` |
| `controllers/monitoringController.js` | Validation, sanitization, and ingestion handler for `POST /api/monitoring/frontend-error` |
| `routes/monitoringRoutes.js` | Rate-limited, body-capped router for `/api/monitoring/*` |
| `test/monitoring.test.js` | Automated unit and HTTP integration tests for all Phase 1 requirements |
| `MONITORING_IMPLEMENTATION.md` | Architecture and Phase 2 / Phase 3 integration contract documentation |

---

## 3. Existing Files Modified

| File | Changes Made |
| --- | --- |
| `server.js` | Refactored to start `createApp()` from `app.js`, attach Mongoose connection listeners, sync `ActivityLog`/`ErrorLog` indexes safely, log startup/shutdown, and register `unhandledRejection`/`uncaughtException` handlers |
| `middleware/auth.js` | Replaced `console.error` with Pino warning and `systemLogger.logFirebaseFailure` for unexpected Firebase Admin errors (auth logic and responses preserved unchanged) |
| `services/mailing.js` | Added `systemLogger.logEmailFailure` call inside `safeCall` catch block (return contract preserved unchanged) |
| `services/cloudinary.js` | Added `systemLogger.logMediaFailure` logging before rethrowing Cloudinary errors |
| `services/imagekit.js` | Added `systemLogger.logMediaFailure` logging before rethrowing ImageKit errors |
| `controllers/auth_controller.js` | Added non-blocking `ActivityLog` calls for `USER_REGISTERED`, `LOGIN_SUCCESS`, `LOGIN_FAILED`, `USER_APPROVED`, and `USER_BLOCKED` |
| `controllers/courses.js` | Added non-blocking `ActivityLog` call for `COURSE_ACCESSED` in `getCourse` |
| `controllers/lessons.js` | Added non-blocking `ActivityLog` call for `LESSON_ACCESSED` / `VIDEO_ACCESS_ATTEMPT` in `getLesson` and `systemLogger.logMediaFailure` for Cloudflare R2 failures |
| `.env.example` | Documented Phase 1 monitoring environment variables |
| `package.json` / `package-lock.json` | Added Phase 1 runtime dependencies |

---

## 4. Dependencies Installed

Installed in `package.json`:

- `pino` (`^10.4.0`) – Structured JSON logger and native field redaction
- `pino-http` (`^11.0.0`) – Express HTTP request/response logger
- `ua-parser-js` (`^2.0.11`) – Browser, OS/platform, and device type extraction from `User-Agent`
- `express-rate-limit` (`^8.7.6`) – Rate limiting for `POST /api/monitoring/frontend-error`

Built-in Node.js modules used: `node:crypto` (`randomUUID`), `node:async_hooks` (`AsyncLocalStorage`), `node:fs`, `node:path`.

---

## 5. Environment Variables Introduced

| Variable | Default | Description |
| --- | --- | --- |
| `LOG_LEVEL` | `debug` (dev) / `info` (prod) | Minimum Pino log level (`debug`, `info`, `warn`, `error`, `fatal`) |
| `MONITORING_ENABLED` | `true` | Master toggle (`false` disables HTTP request monitoring & `pino-http` auto-logging) |
| `SLOW_REQUEST_THRESHOLD_MS` | `3000` | Duration threshold (ms) above which a request is flagged as slow |
| `PERSIST_SLOW_REQUESTS` | `true` | Whether slow requests (<500) also persist a `WARNING` `ErrorLog` |
| `LOG_RETENTION_DAYS` | `90` | Default MongoDB TTL retention period in days (`0` or `disabled` disables TTL) |
| `ACTIVITY_LOG_RETENTION_DAYS` | `LOG_RETENTION_DAYS` (`90`) | Override TTL retention days specifically for `ActivityLog` |
| `ERROR_LOG_RETENTION_DAYS` | `LOG_RETENTION_DAYS` (`90`) | Override TTL retention days specifically for `ErrorLog` |
| `TRUST_PROXY` | `false` (dev) / `1` (prod) | Express `trust proxy` setting (`1` matches Render's single reverse-proxy hop) |
| `MONITORING_EXCLUDED_PATHS` | `/favicon.ico` | Comma-separated URL prefixes excluded from HTTP request monitoring |
| `MONITORING_DB_TIMEOUT_MS` | `3000` | Max wait (ms) for a monitoring MongoDB write before falling back |
| `MONITORING_FALLBACK_DIR` | `<cwd>/logs` | Directory for `fallback-errors.ndjson` when MongoDB is unavailable |
| `FRONTEND_ERROR_RATE_LIMIT_WINDOW_MS` | `900000` | Rate limit window (ms) for `POST /api/monitoring/frontend-error` (15 min) |
| `FRONTEND_ERROR_RATE_LIMIT_MAX` | `20` | Max frontend error reports per IP per window |
| `FRONTEND_ERROR_MAX_BODY_SIZE` | `32kb` | Maximum JSON body size accepted by `POST /api/monitoring/frontend-error` |

---

## 6. Middleware Registration Order

Configured in `app.js` (`createApp`):

1. `app.set('trust proxy', trustProxy)` — set before any request middleware reads `req.ip`.
2. `requestIdMiddleware` — generates UUID v4 `req.requestId`, sanitizes incoming `X-Request-Id` into `req.correlationId`, populates `req.clientMetadata`, sets `X-Request-Id` response header, enters `AsyncLocalStorage` context.
3. `requestMonitoringMiddleware` — records `hrtime` start, observes `res.on('finish')` for duration, slow requests, controller-caught 5xx errors, and `/auth/*` / token-bearing `401`/`403` failures.
4. `createHttpLogger()` (`pino-http`) — logs structured HTTP request/response JSON with redaction.
5. `cors({ exposedHeaders: ['X-Request-Id', 'x-session-id'] })` — preserves existing CORS behavior while exposing `X-Request-Id` to browser clients.
6. `app.use('/api/monitoring', createMonitoringRouter())` — mounted **before** global `express.json()` so its strict `32kb` body limit and rate limiter are enforced independently.
7. `express.json()` — global JSON body parser for existing application routes.
8. Existing application routes (`/auth`, `/users`, `/courses`, `/modules`, `/lessons`, `/materials`, `/suggestions`, `/metrics`, `/api/ambassadors`, `/api/admin`, `/`).
9. `notFoundHandler` — returns HTTP `404` `{ error: 'Route not found', requestId }`.
10. `errorHandler` — centralized 4-argument Express error middleware `(err, req, res, next)`.

---

## 7. API Endpoints Created

- `POST /api/monitoring/frontend-error`
  - Rate-limited (`express-rate-limit`), body-size-capped (`32kb`), optionally authenticated (`optionalAuthenticate`).
  - Persists validated, sanitized frontend error reports to `ErrorLog` with `source: 'FRONTEND'`.
  - No `GET` or public diagnostic read endpoints are exposed in Phase 1.

---

## 8. MongoDB Schemas and Indexes

### A. `ActivityLog` (`models/ActivityLog.js`, collection: `activitylogs`)

Fields:
- `userId`: `ObjectId` (ref `'User'`, default `null`)
- `firebaseUid`: `String` (default `null`)
- `userRole`: `String` (default `'anonymous'`)
- `action`: `String` (required, maxlength 200)
- `eventType`: `String` (required, uppercase, maxlength 100)
- `description`: `String` (default `''`, maxlength 1000)
- `requestId`: `String` (default `null`, maxlength 128)
- `endpoint`: `String` (default `null`, maxlength 500)
- `method`: `String` (default `null`, uppercase, maxlength 16)
- `statusCode`: `Number` (default `null`)
- `ipAddress`: `String` (default `null`, maxlength 128)
- `userAgent`: `String` (default `null`, maxlength 512)
- `deviceType`: `String` (default `'unknown'`, maxlength 64)
- `browser`: `String` (default `'unknown'`, maxlength 128)
- `platform`: `String` (default `'unknown'`, maxlength 128)
- `metadata`: `Mixed` (default `{}`)
- `createdAt`: `Date` (default `Date.now`)

Indexes:
- Single-field: `{ userId: 1 }`, `{ firebaseUid: 1 }`, `{ requestId: 1 }`, `{ eventType: 1 }`
- Compound: `{ userId: 1, createdAt: -1 }`, `{ firebaseUid: 1, createdAt: -1 }`, `{ eventType: 1, createdAt: -1 }`, `{ requestId: 1, createdAt: -1 }`
- TTL: `{ createdAt: 1 }` with `expireAfterSeconds: activityLogRetentionDays * 86400` (named `activity_log_ttl`, omitted if retention <= 0; falls back to `{ createdAt: -1 }`)

### B. `ErrorLog` (`models/ErrorLog.js`, collection: `errorlogs`)

Fields:
- `requestId`: `String` (default `null`, maxlength 128)
- `userId`: `ObjectId` (ref `'User'`, default `null`)
- `firebaseUid`: `String` (default `null`, maxlength 128)
- `errorName`: `String` (required, maxlength 200)
- `errorMessage`: `String` (required, maxlength 2000)
- `stackTrace`: `String` (default `null`, maxlength 8000)
- `severity`: `String` (`enum: ['INFO', 'WARNING', 'ERROR', 'CRITICAL']`, required, default `'ERROR'`)
- `source`: `String` (`enum: ['BACKEND', 'DATABASE', 'AUTHENTICATION', 'EXTERNAL_SERVICE', 'PAYMENT', 'VIDEO', 'FRONTEND']`, required, default `'BACKEND'`)
- `endpoint`: `String` (default `null`, maxlength 500)
- `method`: `String` (default `null`, uppercase, maxlength 16)
- `statusCode`: `Number` (default `null`)
- `ipAddress`: `String` (default `null`, maxlength 128)
- `userAgent`: `String` (default `null`, maxlength 512)
- `environment`: `String` (default `process.env.NODE_ENV || 'development'`, maxlength 64)
- `metadata`: `Mixed` (default `{}`)
- `createdAt`: `Date` (default `Date.now`)

Indexes:
- Single-field: `{ userId: 1 }`, `{ firebaseUid: 1 }`, `{ requestId: 1 }`, `{ severity: 1 }`, `{ source: 1 }`
- Compound: `{ severity: 1, createdAt: -1 }`, `{ source: 1, createdAt: -1 }`, `{ userId: 1, createdAt: -1 }`, `{ firebaseUid: 1, createdAt: -1 }`, `{ requestId: 1, createdAt: -1 }`
- TTL: `{ createdAt: 1 }` with `expireAfterSeconds: errorLogRetentionDays * 86400` (named `error_log_ttl`, omitted if retention <= 0; falls back to `{ createdAt: -1 }`)

---

## 9. Examples of Generated Log Records

### Pino Structured HTTP Log
```json
{
  "level": "info",
  "time": "2026-12-12T21:26:48.590Z",
  "service": "coded-mastery-backend",
  "env": "development",
  "req": { "method": "POST", "url": "/__test/protected" },
  "ipAddress": "127.0.0.1",
  "userAgent": "node",
  "deviceType": "unknown",
  "browser": "unknown",
  "platform": "unknown",
  "origin": null,
  "slowRequest": false,
  "requestId": "2e8eabe7-6d72-42d6-8210-985fcb7b830b",
  "userId": "6b1dbc187c070e334bd51e05",
  "firebaseUid": "firebase_uid_123",
  "userRole": "user",
  "res": { "statusCode": 200 },
  "responseTime": 26,
  "msg": "POST /__test/protected completed (200)"
}
```

### `ActivityLog` Document
```json
{
  "userId": "6b1dbc187c070e334bd51e07",
  "firebaseUid": "fb_student_1",
  "userRole": "user",
  "action": "LOGIN_SUCCESS",
  "eventType": "LOGIN_SUCCESS",
  "description": "User logged in successfully",
  "requestId": "req-login-1",
  "endpoint": "/auth/login",
  "method": "POST",
  "statusCode": 200,
  "ipAddress": "127.0.0.1",
  "userAgent": "Mozilla/5.0",
  "deviceType": "desktop",
  "browser": "unknown",
  "platform": "unknown",
  "metadata": { "subscription": "Premium", "status": "ACTIVE" },
  "createdAt": "2026-12-12T21:26:48.980Z"
}
```

### `ErrorLog` Document (Frontend Report)
```json
{
  "requestId": "api-req-12345678",
  "userId": "6b1dbc187c070e334bd51e06",
  "firebaseUid": "verified_fb_uid",
  "errorName": "ChunkLoadError",
  "errorMessage": "Failed to load lesson chunk with token=[REDACTED]",
  "stackTrace": "at VideoPlayer (https://app.codedmastery.com/assets/app.js:10:2)",
  "severity": "ERROR",
  "source": "FRONTEND",
  "endpoint": "/courses/java/lesson/42?token=[REDACTED]",
  "method": "CLIENT",
  "statusCode": null,
  "ipAddress": "127.0.0.1",
  "userAgent": "node",
  "environment": "development",
  "metadata": {
    "component": "VideoPlayer",
    "apiKey": "[REDACTED]",
    "userRole": "user",
    "reportedBrowser": "Chrome 122",
    "reportedDevice": "desktop",
    "ingestionRequestId": "45846260-85b2-4b8f-a755-8314e2fc20cb"
  },
  "createdAt": "2026-12-12T21:26:48.905Z"
}
```

### Durable Fallback NDJSON Record (`logs/fallback-errors.ndjson`)
```json
{"fallbackTimestamp":"2026-12-12T21:26:20.547Z","logType":"ErrorLog","reason":"mongodb_disconnected","requestId":null,"userId":null,"firebaseUid":null,"errorName":"Error","errorMessage":"Critical failure while DB down password=[REDACTED]","stackTrace":"...","severity":"CRITICAL","source":"PAYMENT","endpoint":null,"method":null,"statusCode":null,"ipAddress":null,"userAgent":null,"environment":"development","metadata":{},"createdAt":"2026-12-12T21:26:20.546Z"}
```

---

## 10. Usage Guide for Backend Developers

- **Logging (`services/logger.js`)**:
  ```js
  const { logger } = require('../services/logger');
  logger.info('Course published', { courseId: course._id });
  logger.warn('Slow third-party response', { durationMs });
  logger.error('Failed to process webhook', { err });
  ```
  Active `requestId`, `correlationId`, `userId`, `firebaseUid`, and `userRole` are attached automatically via `AsyncLocalStorage` when called during an HTTP request.
- **Activity Tracking (`services/activityLogger.js`)**:
  ```js
  const { ACTIVITY_EVENTS, logActivityFromRequest } = require('../services/activityLogger');
  void logActivityFromRequest(req, {
    eventType: ACTIVITY_EVENTS.SUBSCRIPTION_CREATED,
    action: 'SUBSCRIPTION_CREATED',
    statusCode: 201,
    description: 'User subscription activated',
    metadata: { plan: 'premium' },
  });
  ```
- **System / External Service Failures (`services/systemLogger.js`)**:
  Use `logFirebaseFailure`, `logEmailFailure`, `logMediaFailure`, and `logPaymentFailure` in integration catch blocks.
- **Typed Operational Errors (`middleware/errorHandler.js`)**:
  Throw or pass `new AppError('Payment verification failed', { statusCode: 502, source: 'PAYMENT', severity: 'CRITICAL' })` to `next(err)`.

---

## 11. Testing Results

Executed `npm test` (`node --test`):

- **Total tests**: 20
- **Passed**: 20
- **Failed**: 0
- **Scope**:
  - 10 existing tests (`scripts/test-import-email.mjs` and `test/ambassador.test.js`) all pass.
  - 10 new test cases in `test/monitoring.test.js` covering: sensitive-data redaction, `ActivityLog`/`ErrorLog` schema fields & indexes (including TTL), UUID request ID generation, `X-Request-Id` header & untrusted correlation ID separation, local vs Render 1-hop `trust proxy` IP capture, authenticated vs unauthenticated identity resolution (ignoring spoofed body user IDs), unhandled 500 / controller 500 deduplication / validation 400 classification (`WARNING`) / `AppError` handling, slow request detection, MongoDB disconnect durable fallback persistence, `POST /api/monitoring/frontend-error` (validation, 413 size limit, auth association, sanitization, rate limiting), and preserved behavior + `ActivityLog` emission on `auth_controller.login`, `courses.getCourse`, and `lessons.getLesson`.
- **Test isolation note**: HTTP & Mongoose behavior in `test/monitoring.test.js` uses `node:test` mocks for Firebase Admin `verifyIdToken` and Mongoose model persistence (`ActivityLog.create`, `ErrorLog.create`, `User.findOne`, `Course.findById`, `Lesson.findById`) rather than connecting to a live MongoDB Atlas cluster.

---

## 12. Outstanding Issues & Operational Notes

1. **MongoDB TTL Index Modification**: If `ACTIVITY_LOG_RETENTION_DAYS` or `ERROR_LOG_RETENTION_DAYS` is changed after the TTL index has already been created in MongoDB, MongoDB rejects `syncIndexes()` changes to `expireAfterSeconds` (`IndexOptionsConflict`). Update the existing TTL index via MongoDB `collMod` or drop the `activity_log_ttl` / `error_log_ttl` index once before restarting.
2. **Ephemeral Filesystem on Render**: `logs/fallback-errors.ndjson` provides durability during transient MongoDB outages within the running container lifetime, but Render's standard filesystem resets on redeploy/restart. Always pair it with Pino JSON logs on `stdout` (captured by Render's log stream).
3. **Unauthenticated Routes**: Existing routes such as `/users/*` and `/materials/*` do not currently attach `authenticate` middleware; requests to those routes record `userRole: 'anonymous'` and `userId: null` until auth middleware is added to them if desired.
4. **Controller-Level Error Handling**: Many existing controllers use internal `try/catch` returning `res.status(500).json({ error: ... })` directly. These are captured via `requestMonitoringMiddleware` (`capturedFromResponse: true`) as `ErrorLog` entries, though without the original inner `Error.stack` unless migrated to `next(err)` in future refactors.

---

## PHASE 2 AND PHASE 3 INTEGRATION CONTRACT

This contract documents the exact implemented behavior for Phase 2 (Frontend Monitoring Integration) and Phase 3 (Admin Monitoring Dashboard).

### 1. Request ID & Correlation Contract (Phase 2)

- **Response Header**: Every backend HTTP response includes `X-Request-Id: <uuid-v4>` (lowercase `x-request-id` in Fetch API).
- **CORS Exposure**: `Access-Control-Expose-Headers` includes `X-Request-Id,x-session-id` so browser JavaScript (`fetch` / `axios`) can read `response.headers.get('X-Request-Id')`.
- **Request ID Format**: Standard UUID v4 (`^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`).
- **Error Response Body**: Centralized and validation errors return JSON including `requestId`:
  ```json
  {
    "error": "Internal server error",
    "requestId": "2e8eabe7-6d72-42d6-8210-985fcb7b830b"
  }
  ```
- **Client-Sent `X-Request-Id`**: Optional client trace headers are sanitized and logged separately as `correlationId`; the backend always generates its own authoritative internal `requestId`.

### 2. Frontend Error Reporting Endpoint (Phase 2)

- **Method & Path**: `POST /api/monitoring/frontend-error`
- **Authentication**: Optional (`optionalAuthenticate`).
  - If `Authorization: Bearer <firebase_id_token>` is sent and valid, `userId`, `firebaseUid`, and `userRole` are populated server-side from Firebase Admin + MongoDB `User`.
  - If omitted, the report is accepted anonymously (`userId: null`, `firebaseUid: null`, `userRole: 'anonymous'`).
  - **Important**: Any `userId`, `firebaseUid`, `mongoId`, or `userRole` fields sent inside the JSON request body are ignored.
- **Limits**:
  - Max body size: `32kb` (returns `413` if exceeded).
  - Rate limit: `20` requests per `15 minutes` per client IP (returns `429` if exceeded; headers `RateLimit-*` are returned).
- **Request Payload Schema (`application/json`)**:
  - `errorName` (`string`, **required**, non-empty, max `150` chars)
  - `errorMessage` (`string`, **required**, non-empty, max `1000` chars)
  - `stackTrace` (`string`, optional, max `4000` chars after sanitization)
  - `route` (`string`, optional, max `300` chars, sensitive query params redacted)
  - `requestId` (`string`, optional, must match `/^[a-zA-Z0-9_-]{8,128}$/` — pass the `X-Request-Id` from a failed API call to link frontend and backend `ErrorLog` records)
  - `browser` (`string | { name, version }`, optional, max `150` chars)
  - `device` (`string | { type, os, platform }`, optional, max `150` chars)
  - `timestamp` (`string | number`, optional, valid ISO date string or epoch timestamp; stored in `metadata.clientTimestamp`)
  - `severity` (`'INFO' | 'WARNING' | 'ERROR'`, optional, defaults to `'ERROR'`; `'CRITICAL'` is not accepted from frontend payloads)
  - `metadata` (`object`, optional plain object, max `20` keys, max `2048` bytes serialized)
- **Success Response (`202 Accepted`)**:
  ```json
  {
    "success": true,
    "message": "Frontend error report recorded",
    "requestId": "45846260-85b2-4b8f-a755-8314e2fc20cb"
  }
  ```
- **Validation Error Response (`400 Bad Request`)**:
  ```json
  {
    "error": "errorName and errorMessage are required non-empty strings",
    "requestId": "3a7b3f53-57f4-4493-8c4f-716c5141ae07"
  }
  ```

### 3. MongoDB Models & Query Fields (Phase 3 Admin Dashboard)

- **Activity Model**: Mongoose model `'ActivityLog'` (collection `activitylogs`)
  - Key fields: `userId`, `firebaseUid`, `userRole`, `action`, `eventType`, `description`, `requestId`, `endpoint`, `method`, `statusCode`, `ipAddress`, `userAgent`, `deviceType`, `browser`, `platform`, `metadata`, `createdAt`.
  - Implemented `ACTIVITY_EVENTS` constants (`services/activityLogger.js`): `LOGIN_SUCCESS`, `LOGIN_FAILED`, `LOGOUT`, `USER_REGISTERED`, `USER_APPROVED`, `USER_BLOCKED`, `COURSE_ACCESSED`, `LESSON_ACCESSED`, `VIDEO_ACCESS_ATTEMPT`, `SUBSCRIPTION_CREATED`, `SUBSCRIPTION_FAILED`, `PAYMENT_VERIFICATION`, `PROFILE_UPDATED`, `PASSWORD_RESET_REQUESTED`, `AMBASSADOR_APPLIED`.
  - Indexed query patterns: `{ userId: 1, createdAt: -1 }`, `{ firebaseUid: 1, createdAt: -1 }`, `{ eventType: 1, createdAt: -1 }`, `{ requestId: 1, createdAt: -1 }`.
- **Error Model**: Mongoose model `'ErrorLog'` (collection `errorlogs`)
  - Key fields: `requestId`, `userId`, `firebaseUid`, `errorName`, `errorMessage`, `stackTrace`, `severity`, `source`, `endpoint`, `method`, `statusCode`, `ipAddress`, `userAgent`, `environment`, `metadata`, `createdAt`.
  - `severity` enum: `['INFO', 'WARNING', 'ERROR', 'CRITICAL']`
  - `source` enum: `['BACKEND', 'DATABASE', 'AUTHENTICATION', 'EXTERNAL_SERVICE', 'PAYMENT', 'VIDEO', 'FRONTEND']`
  - Indexed query patterns: `{ severity: 1, createdAt: -1 }`, `{ source: 1, createdAt: -1 }`, `{ userId: 1, createdAt: -1 }`, `{ firebaseUid: 1, createdAt: -1 }`, `{ requestId: 1, createdAt: -1 }`.
- **Auth Verification Note for Phase 3 Endpoints**: Existing admin route guards are `middleware/requireAdmin.js` (checks `decodedToken.admin === true` with token revocation check) and `middleware/adminAuthVerification.js`. Phase 3 admin read endpoints should use `requireAdmin` so non-admin users cannot access monitoring records.
