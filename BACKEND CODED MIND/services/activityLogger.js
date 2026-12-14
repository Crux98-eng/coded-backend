const mongoose = require('mongoose');
const ActivityLog = require('../models/ActivityLog');
const User = require('../models/User');
const { getMonitoringConfig } = require('../config/monitoring');
const { logger } = require('./logger');
const { getUserContext, getRequestContext } = require('../utils/requestContext');
const { sanitizeObject, sanitizeString, sanitizeUrl } = require('../utils/logSanitizer');
const { extractClientMetadata } = require('../utils/requestMetadata');

const ACTIVITY_EVENTS = Object.freeze({
  LOGIN_SUCCESS: 'LOGIN_SUCCESS',
  LOGIN_FAILED: 'LOGIN_FAILED',
  LOGOUT: 'LOGOUT',
  USER_REGISTERED: 'USER_REGISTERED',
  USER_APPROVED: 'USER_APPROVED',
  USER_BLOCKED: 'USER_BLOCKED',
  COURSE_ACCESSED: 'COURSE_ACCESSED',
  LESSON_ACCESSED: 'LESSON_ACCESSED',
  VIDEO_ACCESS_ATTEMPT: 'VIDEO_ACCESS_ATTEMPT',
  SUBSCRIPTION_CREATED: 'SUBSCRIPTION_CREATED',
  SUBSCRIPTION_FAILED: 'SUBSCRIPTION_FAILED',
  PAYMENT_VERIFICATION: 'PAYMENT_VERIFICATION',
  PROFILE_UPDATED: 'PROFILE_UPDATED',
  PASSWORD_RESET_REQUESTED: 'PASSWORD_RESET_REQUESTED',
  AMBASSADOR_APPLIED: 'AMBASSADOR_APPLIED',
});

async function resolveMongoUserId(userId, firebaseUid) {
  if (userId) return userId;
  if (!firebaseUid || mongoose.connection.readyState !== 1) return null;
  try {
    const user = await User.findOne({ uid: firebaseUid }).select('_id').maxTimeMS(1000).lean();
    return user?._id || null;
  } catch {
    return null;
  }
}

function withTimeout(promise, timeoutMs) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`ActivityLog DB write timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

async function logActivity(entry = {}) {
  try {
    const config = getMonitoringConfig();
    const activeContext = getRequestContext();

    const firebaseUid = entry.firebaseUid ? sanitizeString(entry.firebaseUid, 128) : null;
    const resolvedUserId = await resolveMongoUserId(entry.userId || null, firebaseUid);
    const eventType = sanitizeString(entry.eventType || 'ACTIVITY', 100).toUpperCase();
    const action = sanitizeString(entry.action || eventType, 200);

    const payload = {
      userId: resolvedUserId || null,
      firebaseUid,
      userRole: entry.userRole ? sanitizeString(entry.userRole, 64) : 'anonymous',
      action,
      eventType,
      description: entry.description ? sanitizeString(entry.description, 1000) : '',
      requestId: sanitizeString(entry.requestId ?? activeContext?.requestId ?? '', 128) || null,
      endpoint: entry.endpoint ? sanitizeUrl(entry.endpoint, 500) : null,
      method: entry.method ? sanitizeString(entry.method, 16).toUpperCase() : null,
      statusCode: typeof entry.statusCode === 'number' ? entry.statusCode : null,
      ipAddress: entry.ipAddress ? sanitizeString(entry.ipAddress, 128) : null,
      userAgent: entry.userAgent ? sanitizeString(entry.userAgent, 512) : null,
      deviceType: entry.deviceType ? sanitizeString(entry.deviceType, 64) : 'unknown',
      browser: entry.browser ? sanitizeString(entry.browser, 128) : 'unknown',
      platform: entry.platform ? sanitizeString(entry.platform, 128) : 'unknown',
      metadata: sanitizeObject(entry.metadata || {}, { maxDepth: 4, maxKeys: 30, maxStringLength: 500 }),
      createdAt: entry.createdAt instanceof Date ? entry.createdAt : new Date(),
    };

    logger.info(`Activity: ${payload.eventType}`, {
      eventType: payload.eventType,
      action: payload.action,
      requestId: payload.requestId,
      userId: payload.userId ? String(payload.userId) : null,
      firebaseUid: payload.firebaseUid,
      userRole: payload.userRole,
      endpoint: payload.endpoint,
      statusCode: payload.statusCode,
    });

    if (mongoose.connection.readyState !== 1) {
      return { persisted: false, reason: 'mongodb_disconnected', payload };
    }

    const doc = await withTimeout(ActivityLog.create(payload), config.dbWriteTimeoutMs);
    return { persisted: true, doc };
  } catch (err) {
    logger.warn('Failed to persist ActivityLog; continuing without failing request', {
      err,
      eventType: entry?.eventType,
    });
    return { persisted: false, error: err.message };
  }
}

async function logActivityFromRequest(req, options = {}) {
  const userCtx = getUserContext(req);
  const meta = req?.clientMetadata || extractClientMetadata(req);

  return logActivity({
    userId: options.userId ?? userCtx.userId,
    firebaseUid: options.firebaseUid ?? userCtx.firebaseUid,
    userRole: options.userRole ?? userCtx.userRole,
    action: options.action || options.eventType,
    eventType: options.eventType,
    description: options.description || '',
    requestId: options.requestId ?? req?.requestId ?? null,
    endpoint: options.endpoint ?? (req ? req.originalUrl || req.url : null),
    method: options.method ?? req?.method ?? null,
    statusCode: options.statusCode ?? null,
    ipAddress: options.ipAddress ?? meta.ipAddress,
    userAgent: options.userAgent ?? meta.userAgent,
    deviceType: options.deviceType ?? meta.deviceType,
    browser: options.browser ?? meta.browser,
    platform: options.platform ?? meta.platform,
    metadata: options.metadata || {},
  });
}

module.exports = {
  ACTIVITY_EVENTS,
  logActivity,
  logActivityFromRequest,
};
