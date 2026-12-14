const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PassThrough } = require('node:stream');
const mongoose = require('mongoose');
const admin = require('firebase-admin');

if (!admin.apps.length) {
  admin.initializeApp({ projectId: 'test-coded-mind' });
}

const { createApp } = require('../app');
const { createLogger, createLoggingService } = require('../services/logger');
const { sanitizeString, sanitizeObject, sanitizeError, sanitizeUrl } = require('../utils/logSanitizer');
const { ACTIVITY_EVENTS, logActivityFromRequest } = require('../services/activityLogger');
const { persistErrorLog } = require('../services/errorLogger');
const systemLogger = require('../services/systemLogger');
const ActivityLog = require('../models/ActivityLog');
const ErrorLog = require('../models/ErrorLog');
const User = require('../models/User');
const Course = require('../models/Course');
const Lesson = require('../models/Lesson');
const authController = require('../controllers/auth_controller');
const coursesController = require('../controllers/courses');
const lessonsController = require('../controllers/lessons');
const { AppError } = require('../middleware/errorHandler');

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function startTestServer(app) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
      });
    });
  });
}

function stopTestServer(server) {
  return new Promise((resolve) => {
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    server.close(() => resolve());
  });
}

function createMockRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    locals: {},
    setHeader(name, value) {
      this.headers[name.toLowerCase()] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function mockConnectedMongoose(t, state = 1) {
  Object.defineProperty(mongoose.connection, 'readyState', {
    configurable: true,
    get: () => state,
  });
  t.after(() => {
    delete mongoose.connection.readyState;
  });
}

test('sensitive-data redaction sanitizes Pino logs, errors, URLs, and objects', () => {
  const chunks = [];
  const stream = new PassThrough();
  stream.on('data', (chunk) => chunks.push(chunk.toString('utf8')));

  const pinoInst = createLogger({ level: 'debug', destination: stream });
  const testLogger = createLoggingService(pinoInst);

  testLogger.info('User login attempt', {
    password: 'super-secret-password',
    idToken: 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.payloadpayload.signaturesignature',
    nested: {
      cardNumber: '4111111111111111',
      cvv: '999',
      safeField: 'visible-value',
    },
  });

  const output = chunks.join('');
  assert.ok(output.includes('visible-value'));
  assert.ok(!output.includes('super-secret-password'));
  assert.ok(!output.includes('4111111111111111'));
  assert.ok(!output.includes('999'));
  assert.ok(!output.includes('signaturesignature'));
  assert.ok(output.includes('[REDACTED]'));

  const sanitizedMsg = sanitizeString(
    'Failed connecting to mongodb+srv://admin:TopSecret123@cluster.mongodb.net/db with Bearer eyJhbGciOiJIUzI1NiJ9.abcdef123456.xyz7890123'
  );
  assert.ok(!sanitizedMsg.includes('TopSecret123'));
  assert.ok(!sanitizedMsg.includes('xyz7890123'));
  assert.ok(sanitizedMsg.includes('mongodb+srv://[REDACTED]@'));
  assert.ok(sanitizedMsg.includes('Bearer [REDACTED]'));

  const sanitizedErr = sanitizeError(new Error('Invalid apiKey=sk_live_1234567890'));
  assert.ok(!sanitizedErr.errorMessage.includes('sk_live_1234567890'));
  assert.ok(sanitizedErr.errorMessage.includes('apiKey=[REDACTED]'));

  const cleanUrl = sanitizeUrl('/courses?moduleId=123&token=secret_abc&password=pw');
  assert.match(cleanUrl, /moduleId=123/);
  assert.ok(!cleanUrl.includes('secret_abc'));
  assert.ok(!cleanUrl.includes('=pw'));

  const cleanObj = sanitizeObject({ authorization: 'Bearer abc', safe: 'ok' });
  assert.equal(cleanObj.authorization, '[REDACTED]');
  assert.equal(cleanObj.safe, 'ok');
});

test('ActivityLog and ErrorLog schemas include required fields, enums, and TTL/query indexes', () => {
  const activityIndexes = ActivityLog.schema.indexes().map(([fields, opts]) => ({ fields, opts }));
  assert.ok(activityIndexes.some((i) => i.fields.userId === 1 && !i.fields.createdAt));
  assert.ok(activityIndexes.some((i) => i.fields.firebaseUid === 1 && !i.fields.createdAt));
  assert.ok(activityIndexes.some((i) => i.fields.requestId === 1 && !i.fields.createdAt));
  assert.ok(activityIndexes.some((i) => i.fields.eventType === 1 && !i.fields.createdAt));
  assert.ok(activityIndexes.some((i) => i.fields.userId === 1 && i.fields.createdAt === -1));
  assert.ok(activityIndexes.some((i) => i.fields.createdAt === 1 && Number(i.opts.expireAfterSeconds) > 0));

  const errorIndexes = ErrorLog.schema.indexes().map(([fields, opts]) => ({ fields, opts }));
  assert.ok(errorIndexes.some((i) => i.fields.userId === 1 && !i.fields.createdAt));
  assert.ok(errorIndexes.some((i) => i.fields.firebaseUid === 1 && !i.fields.createdAt));
  assert.ok(errorIndexes.some((i) => i.fields.requestId === 1 && !i.fields.createdAt));
  assert.ok(errorIndexes.some((i) => i.fields.severity === 1 && !i.fields.createdAt));
  assert.ok(errorIndexes.some((i) => i.fields.severity === 1 && i.fields.createdAt === -1));
  assert.ok(errorIndexes.some((i) => i.fields.createdAt === 1 && Number(i.opts.expireAfterSeconds) > 0));

  assert.deepEqual(ErrorLog.SEVERITIES, ['INFO', 'WARNING', 'ERROR', 'CRITICAL']);
  assert.deepEqual(ErrorLog.SOURCES, [
    'BACKEND',
    'DATABASE',
    'AUTHENTICATION',
    'EXTERNAL_SERVICE',
    'PAYMENT',
    'VIDEO',
    'FRONTEND',
  ]);
});

test('normal API request generates UUID request ID, X-Request-Id header, and preserves untrusted correlation ID separately', async (t) => {
  const logLines = [];
  const logStream = new PassThrough();
  logStream.on('data', (chunk) => {
    for (const line of chunk.toString('utf8').split('\n')) {
      if (line.trim()) logLines.push(JSON.parse(line));
    }
  });
  const pinoInst = createLogger({ level: 'info', destination: logStream });

  let capturedReq = null;
  const app = createApp({
    logger: pinoInst,
    trustProxy: false,
    registerTestRoutes(a) {
      a.get('/__test/ok', (req, res) => {
        capturedReq = {
          requestId: req.requestId,
          correlationId: req.correlationId,
          clientMetadata: req.clientMetadata,
        };
        res.status(200).json({ ok: true });
      });
    },
  });

  const { server, baseUrl } = await startTestServer(app);
  t.after(() => stopTestServer(server));

  const response = await fetch(`${baseUrl}/__test/ok`, {
    headers: {
      'X-Request-Id': 'client-trace-999',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/122.0.0.0 Safari/537.36',
    },
  });

  assert.equal(response.status, 200);
  await response.text();
  const headerId = response.headers.get('x-request-id');
  assert.match(headerId, UUID_V4_REGEX);
  assert.notEqual(headerId, 'client-trace-999');
  assert.equal(capturedReq.requestId, headerId);
  assert.equal(capturedReq.correlationId, 'client-trace-999');
  assert.equal(capturedReq.clientMetadata.deviceType, 'desktop');
  assert.match(capturedReq.clientMetadata.browser, /Chrome/);
  assert.match(capturedReq.clientMetadata.platform, /Windows/);

  await new Promise((r) => setTimeout(r, 30));
  const httpLog = logLines.find((entry) => entry.requestId === headerId);
  assert.ok(httpLog, 'Expected structured HTTP log with matching requestId');
  assert.equal(httpLog.correlationId, 'client-trace-999');
  assert.equal(httpLog.userRole, 'anonymous');
  assert.equal(httpLog.userId, undefined);
  assert.equal(httpLog.firebaseUid, undefined);
});

test('IP address capture works in local development (ignores spoofed X-Forwarded-For) and behind Render 1-hop proxy', async (t) => {
  let localIp = null;
  const localApp = createApp({
    trustProxy: false,
    registerTestRoutes(a) {
      a.get('/__test/ip', (req, res) => {
        localIp = req.clientMetadata.ipAddress;
        res.json({ ip: localIp });
      });
    },
  });
  const localSrv = await startTestServer(localApp);
  t.after(() => stopTestServer(localSrv.server));

  await fetch(`${localSrv.baseUrl}/__test/ip`, {
    headers: { 'X-Forwarded-For': '203.0.113.50' },
  });
  assert.equal(localIp, '127.0.0.1');

  let prodIp = null;
  const prodApp = createApp({
    trustProxy: 1,
    registerTestRoutes(a) {
      a.get('/__test/ip', (req, res) => {
        prodIp = req.clientMetadata.ipAddress;
        res.json({ ip: prodIp });
      });
    },
  });
  const prodSrv = await startTestServer(prodApp);
  t.after(() => stopTestServer(prodSrv.server));

  // Client spoofs leftmost IP, Render proxy appends true client IP as rightmost entry
  await fetch(`${prodSrv.baseUrl}/__test/ip`, {
    headers: { 'X-Forwarded-For': '203.0.113.50, 198.51.100.77' },
  });
  assert.equal(prodIp, '198.51.100.77');
});

test('authenticated and unauthenticated requests record server-verified user identity and ignore spoofed frontend userId', async (t) => {
  mockConnectedMongoose(t);
  const mongoObjectId = new mongoose.Types.ObjectId();

  t.mock.method(admin.auth(), 'verifyIdToken', async () => ({
    uid: 'firebase_uid_123',
    email: 'student@codedmastery.com',
    admin: false,
  }));
  t.mock.method(User, 'findOne', async () => ({ _id: mongoObjectId, uid: 'firebase_uid_123' }));

  const recordedActivities = [];
  t.mock.method(ActivityLog, 'create', async (doc) => {
    recordedActivities.push(doc);
    return doc;
  });

  const { authenticate } = require('../middleware/auth');
  const { captureUserContext } = require('../middleware/userContext');

  const app = createApp({
    trustProxy: false,
    registerTestRoutes(a) {
      a.post('/__test/protected', authenticate, captureUserContext, async (req, res) => {
        await logActivityFromRequest(req, {
          eventType: ACTIVITY_EVENTS.COURSE_ACCESSED,
          action: 'COURSE_ACCESSED',
          statusCode: 200,
        });
        res.json({ userContext: req.userContext });
      });
    },
  });

  const { server, baseUrl } = await startTestServer(app);
  t.after(() => stopTestServer(server));

  const res = await fetch(`${baseUrl}/__test/protected`, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer valid-test-token',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ userId: 'attacker_spoofed_id', firebaseUid: 'attacker_uid' }),
  });

  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.userContext.userId, String(mongoObjectId));
  assert.equal(body.userContext.firebaseUid, 'firebase_uid_123');
  assert.equal(body.userContext.userRole, 'user');

  assert.equal(recordedActivities.length, 1);
  assert.equal(String(recordedActivities[0].userId), String(mongoObjectId));
  assert.equal(recordedActivities[0].firebaseUid, 'firebase_uid_123');
  assert.equal(recordedActivities[0].eventType, 'COURSE_ACCESSED');
  assert.match(recordedActivities[0].requestId, UUID_V4_REGEX);

  // Unauthenticated request returns 401 without trusting body
  const unauthRes = await fetch(`${baseUrl}/__test/protected`, { method: 'POST' });
  assert.equal(unauthRes.status, 401);
  assert.match(unauthRes.headers.get('x-request-id'), UUID_V4_REGEX);
  await unauthRes.text();
});

test('failed API requests persist ErrorLog once (no duplicates), hide stack traces, and classify validation errors as WARNING', async (t) => {
  mockConnectedMongoose(t);

  const savedErrors = [];
  t.mock.method(ErrorLog, 'create', async (doc) => {
    savedErrors.push(doc);
    return doc;
  });

  const app = createApp({
    trustProxy: false,
    registerTestRoutes(a) {
      a.get('/__test/unhandled-500', () => {
        throw new Error('Database token=secret_val crashed');
      });
      a.get('/__test/validation-400', (req, res, next) => {
        const valErr = new Error('Course title is required');
        valErr.name = 'ValidationError';
        next(valErr);
      });
      a.get('/__test/controller-500', (req, res) => {
        res.status(500).json({ error: 'Controller caught failure' });
      });
      a.get('/__test/app-error', (req, res, next) => {
        next(new AppError('Payment gateway timeout', { statusCode: 502, source: 'PAYMENT', severity: 'CRITICAL' }));
      });
    },
  });

  const { server, baseUrl } = await startTestServer(app);
  t.after(() => stopTestServer(server));

  const r1 = await fetch(`${baseUrl}/__test/unhandled-500`);
  assert.equal(r1.status, 500);
  const b1 = await r1.json();
  assert.equal(b1.requestId, r1.headers.get('x-request-id'));
  assert.equal(b1.stack, undefined);

  const r2 = await fetch(`${baseUrl}/__test/validation-400`);
  assert.equal(r2.status, 400);
  const b2 = await r2.json();
  assert.equal(b2.requestId, r2.headers.get('x-request-id'));

  const r3 = await fetch(`${baseUrl}/__test/controller-500`);
  assert.equal(r3.status, 500);
  await r3.text();

  const r4 = await fetch(`${baseUrl}/__test/app-error`);
  assert.equal(r4.status, 502);
  await r4.text();

  await new Promise((r) => setTimeout(r, 80));

  assert.equal(savedErrors.length, 4, 'Each failed request should persist exactly 1 ErrorLog');

  const e1 = savedErrors.find((e) => e.requestId === r1.headers.get('x-request-id'));
  assert.equal(e1.severity, 'ERROR');
  assert.ok(!e1.errorMessage.includes('secret_val'));
  assert.ok(e1.errorMessage.includes('token=[REDACTED]'));

  const e2 = savedErrors.find((e) => e.requestId === r2.headers.get('x-request-id'));
  assert.equal(e2.severity, 'WARNING');
  assert.equal(e2.source, 'DATABASE');

  const e3 = savedErrors.find((e) => e.requestId === r3.headers.get('x-request-id'));
  assert.equal(e3.severity, 'ERROR');
  assert.equal(e3.errorMessage, 'Controller caught failure');

  const e4 = savedErrors.find((e) => e.requestId === r4.headers.get('x-request-id'));
  assert.equal(e4.severity, 'CRITICAL');
  assert.equal(e4.source, 'PAYMENT');
});

test('slow request detection records WARNING when SLOW_REQUEST_THRESHOLD_MS is exceeded', async (t) => {
  mockConnectedMongoose(t);
  const prevThreshold = process.env.SLOW_REQUEST_THRESHOLD_MS;
  process.env.SLOW_REQUEST_THRESHOLD_MS = '30';
  t.after(() => {
    if (prevThreshold === undefined) delete process.env.SLOW_REQUEST_THRESHOLD_MS;
    else process.env.SLOW_REQUEST_THRESHOLD_MS = prevThreshold;
  });

  const savedErrors = [];
  t.mock.method(ErrorLog, 'create', async (doc) => {
    savedErrors.push(doc);
    return doc;
  });

  const app = createApp({
    registerTestRoutes(a) {
      a.get('/__test/slow', async (req, res) => {
        await new Promise((r) => setTimeout(r, 65));
        res.status(200).json({ slow: true });
      });
    },
  });

  const { server, baseUrl } = await startTestServer(app);
  t.after(() => stopTestServer(server));

  const res = await fetch(`${baseUrl}/__test/slow`);
  assert.equal(res.status, 200);
  await res.text();

  await new Promise((r) => setTimeout(r, 60));
  const slowLog = savedErrors.find((e) => e.errorName === 'SlowRequestWarning');
  assert.ok(slowLog, 'Slow request should persist a SlowRequestWarning ErrorLog');
  assert.equal(slowLog.severity, 'WARNING');
  assert.ok(slowLog.metadata.durationMs >= 30);
});

test('MongoDB connection failure does not crash logging and writes durable fallback record', async (t) => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'coded-monitoring-'));
  const prevFallbackDir = process.env.MONITORING_FALLBACK_DIR;
  process.env.MONITORING_FALLBACK_DIR = tempDir;
  t.after(() => {
    if (prevFallbackDir === undefined) delete process.env.MONITORING_FALLBACK_DIR;
    else process.env.MONITORING_FALLBACK_DIR = prevFallbackDir;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  mockConnectedMongoose(t, 0);

  const result = await persistErrorLog({
    error: new Error('Critical failure while DB down password=abc'),
    severity: 'CRITICAL',
    source: 'PAYMENT',
  });

  assert.equal(result.persisted, false);
  assert.equal(result.fallbackWritten, true);

  const fallbackPath = path.join(tempDir, 'fallback-errors.ndjson');
  assert.ok(fs.existsSync(fallbackPath));
  const content = fs.readFileSync(fallbackPath, 'utf8');
  assert.ok(content.includes('CRITICAL'));
  assert.ok(!content.includes('password=abc'));
  assert.ok(content.includes('password=[REDACTED]'));

  // System logger disconnect/reconnect events should not throw
  systemLogger.logMongoDisconnected({ host: 'test-cluster' });
  systemLogger.logMongoReconnected({ host: 'test-cluster' });
});

test('POST /api/monitoring/frontend-error validates, sanitizes, associates auth user safely, caps size, and rate limits', async (t) => {
  mockConnectedMongoose(t);

  const prevMax = process.env.FRONTEND_ERROR_RATE_LIMIT_MAX;
  process.env.FRONTEND_ERROR_RATE_LIMIT_MAX = '3';
  t.after(() => {
    if (prevMax === undefined) delete process.env.FRONTEND_ERROR_RATE_LIMIT_MAX;
    else process.env.FRONTEND_ERROR_RATE_LIMIT_MAX = prevMax;
  });

  const savedErrors = [];
  t.mock.method(ErrorLog, 'create', async (doc) => {
    savedErrors.push(doc);
    return doc;
  });

  const authMongoId = new mongoose.Types.ObjectId();
  t.mock.method(admin.auth(), 'verifyIdToken', async () => ({
    uid: 'verified_fb_uid',
    email: 'user@example.com',
  }));
  t.mock.method(User, 'findOne', async () => ({ _id: authMongoId, uid: 'verified_fb_uid' }));

  const app = createApp({ trustProxy: false });
  const { server, baseUrl } = await startTestServer(app);
  t.after(() => stopTestServer(server));

  // 1. Validation error on missing fields
  const badRes = await fetch(`${baseUrl}/api/monitoring/frontend-error`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ errorName: 'TypeError' }),
  });
  assert.equal(badRes.status, 400);
  await badRes.text();

  // 2. Oversized payload rejected with 413
  const hugeRes = await fetch(`${baseUrl}/api/monitoring/frontend-error`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      errorName: 'BigError',
      errorMessage: 'msg',
      stackTrace: 'x'.repeat(40000),
    }),
  });
  assert.equal(hugeRes.status, 413);
  await hugeRes.text();

  // 3. Valid authenticated report ignores spoofed userId & correlates requestId
  const okRes = await fetch(`${baseUrl}/api/monitoring/frontend-error`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer valid-fe-token',
    },
    body: JSON.stringify({
      errorName: 'ChunkLoadError',
      errorMessage: 'Failed to load lesson chunk with token=secret123',
      stackTrace: 'at VideoPlayer (https://app.codedmastery.com/assets/app.js:10:2)',
      route: '/courses/java/lesson/42?token=leaked',
      requestId: 'api-req-12345678',
      userId: 'spoofed_frontend_user_id',
      firebaseUid: 'spoofed_firebase_uid',
      browser: 'Chrome 122',
      device: 'desktop',
      timestamp: new Date().toISOString(),
      metadata: { component: 'VideoPlayer', apiKey: 'secret-key' },
    }),
  });
  assert.equal(okRes.status, 202);
  const okBody = await okRes.json();
  assert.equal(okBody.success, true);
  assert.match(okBody.requestId, UUID_V4_REGEX);

  await new Promise((r) => setTimeout(r, 60));
  const feError = savedErrors.find((e) => e.source === 'FRONTEND');
  assert.ok(feError);
  assert.equal(String(feError.userId), String(authMongoId));
  assert.equal(feError.firebaseUid, 'verified_fb_uid');
  assert.equal(feError.requestId, 'api-req-12345678');
  assert.ok(!feError.errorMessage.includes('secret123'));
  assert.ok(!feError.endpoint.includes('leaked'));
  assert.equal(feError.metadata.apiKey, '[REDACTED]');

  // 4. Rate limit kicks in after max (3) requests
  const rateLimitedRes = await fetch(`${baseUrl}/api/monitoring/frontend-error`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ errorName: 'Error4', errorMessage: 'Rate limit test' }),
  });
  assert.equal(rateLimitedRes.status, 429);
  await rateLimitedRes.text();
});

test('existing auth, course, and lesson controllers preserve behavior while logging ActivityLog', async (t) => {
  mockConnectedMongoose(t);

  const activities = [];
  t.mock.method(ActivityLog, 'create', async (doc) => {
    activities.push(doc);
    return doc;
  });

  const userId = new mongoose.Types.ObjectId();
  const mockUser = {
    _id: userId,
    uid: 'fb_student_1',
    email: 'student@example.com',
    status: 'ACTIVE',
    subscription: 'Premium',
    activeSessionId: null,
    async save() {
      return this;
    },
  };

  t.mock.method(User, 'findOne', async () => mockUser);
  const loginRes = createMockRes();
  await authController.login(
    {
      user: { uid: 'fb_student_1', mongoId: userId },
      headers: { authorization: 'Bearer tok', 'user-agent': 'Mozilla/5.0' },
      requestId: 'req-login-1',
      originalUrl: '/auth/login',
      method: 'POST',
      ip: '127.0.0.1',
    },
    loginRes
  );
  assert.equal(loginRes.statusCode, 200);
  assert.equal(loginRes.body.message, 'Login successful');
  assert.ok(loginRes.body.sessionId);

  const courseId = new mongoose.Types.ObjectId();
  t.mock.method(Course, 'findById', () => ({
    lean: async () => ({ _id: courseId, title: 'Java Mastery' }),
  }));
  const courseRes = createMockRes();
  await coursesController.getCourse(
    {
      params: { id: String(courseId) },
      user: { uid: 'fb_student_1', mongoId: userId },
      headers: {},
      requestId: 'req-course-1',
      originalUrl: `/courses/${courseId}`,
      method: 'GET',
      ip: '127.0.0.1',
    },
    courseRes
  );
  assert.equal(courseRes.statusCode, 200);
  assert.equal(courseRes.body.title, 'Java Mastery');

  const lessonId = new mongoose.Types.ObjectId();
  t.mock.method(Lesson, 'findById', () => ({
    lean: async () => ({
      _id: lessonId,
      title: 'Variables',
      videoUrl: 'https://cdn.example.com/v1.mp4',
      storageType: 'r2',
    }),
  }));
  const lessonRes = createMockRes();
  await lessonsController.getLesson(
    {
      params: { id: String(lessonId) },
      user: { uid: 'fb_student_1', mongoId: userId },
      headers: {},
      requestId: 'req-lesson-1',
      originalUrl: `/lessons/${lessonId}`,
      method: 'GET',
      ip: '127.0.0.1',
    },
    lessonRes
  );
  assert.equal(lessonRes.statusCode, 200);
  assert.equal(lessonRes.body.title, 'Variables');

  await new Promise((r) => setTimeout(r, 40));
  const eventTypes = activities.map((a) => a.eventType);
  assert.ok(eventTypes.includes('LOGIN_SUCCESS'));
  assert.ok(eventTypes.includes('COURSE_ACCESSED'));
  assert.ok(eventTypes.includes('LESSON_ACCESSED'));
});

test('admin monitoring endpoints reject non-admins and paginate sanitised activity records', async (t) => {
  let isAdmin = false;
  t.mock.method(admin.auth(), 'verifyIdToken', async () => ({ uid: 'admin_uid', admin: isAdmin }));

  const activity = {
    _id: new mongoose.Types.ObjectId(),
    action: 'COURSE_ACCESSED',
    eventType: 'COURSE_ACCESSED',
    requestId: 'request_12345',
    userId: new mongoose.Types.ObjectId(),
    firebaseUid: 'student_uid',
    metadata: { authorization: 'Bearer private-token', component: 'CoursePlayer' },
    createdAt: new Date(),
  };
  t.mock.method(ActivityLog, 'find', () => ({
    sort: () => ({ skip: () => ({ limit: () => ({ lean: async () => [activity] }) }) }),
  }));
  t.mock.method(ActivityLog, 'countDocuments', async () => 1);

  const app = createApp({ trustProxy: false });
  const { server, baseUrl } = await startTestServer(app);
  t.after(() => stopTestServer(server));

  const unauthenticated = await fetch(`${baseUrl}/api/monitoring/admin/activity`);
  assert.equal(unauthenticated.status, 401);
  await unauthenticated.text();

  const forbidden = await fetch(`${baseUrl}/api/monitoring/admin/activity`, {
    headers: { Authorization: 'Bearer student-token' },
  });
  assert.equal(forbidden.status, 403);
  await forbidden.text();

  isAdmin = true;
  const allowed = await fetch(`${baseUrl}/api/monitoring/admin/activity?limit=1&action=COURSE_ACCESSED`, {
    headers: { Authorization: 'Bearer admin-token' },
  });
  assert.equal(allowed.status, 200);
  const body = await allowed.json();
  assert.equal(body.pagination.total, 1);
  assert.equal(body.items[0].action, 'COURSE_ACCESSED');
  assert.equal(body.items[0].metadata.authorization, '[REDACTED]');
});
