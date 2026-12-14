const mongoose = require('mongoose');
const ErrorLog = require('../models/ErrorLog');
const User = require('../models/User');
const { getMonitoringConfig } = require('../config/monitoring');
const { logger } = require('./logger');
const { writeFallbackRecord } = require('./durableFallbackLogger');
const { getUserContext, getRequestContext } = require('../utils/requestContext');
const { sanitizeError, sanitizeObject, sanitizeString, sanitizeUrl } = require('../utils/logSanitizer');
const { extractClientMetadata } = require('../utils/requestMetadata');

const SEVERITIES = new Set(ErrorLog.SEVERITIES || ['INFO', 'WARNING', 'ERROR', 'CRITICAL']);
const SOURCES = new Set(
  ErrorLog.SOURCES || ['BACKEND', 'DATABASE', 'AUTHENTICATION', 'EXTERNAL_SERVICE', 'PAYMENT', 'VIDEO', 'FRONTEND']
);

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
      reject(new Error(`Monitoring DB write timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();
  });

  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

async function persistErrorLog(entry) {
  const config = getMonitoringConfig();
  const activeContext = getRequestContext();

  const sanitized = sanitizeError(entry.error || {
    name: entry.errorName,
    message: entry.errorMessage,
    stack: entry.stackTrace,
  });

  const severity = SEVERITIES.has(entry.severity) ? entry.severity : 'ERROR';
  const source = SOURCES.has(entry.source) ? entry.source : 'BACKEND';
  const requestId = entry.requestId ?? activeContext?.requestId ?? null;
  const firebaseUid = entry.firebaseUid || null;
  const resolvedUserId = await resolveMongoUserId(entry.userId || null, firebaseUid);

  const docPayload = {
    requestId: requestId ? sanitizeString(requestId, 128) : null,
    userId: resolvedUserId || null,
    firebaseUid: firebaseUid ? sanitizeString(firebaseUid, 128) : null,
    errorName: sanitizeString(entry.errorName || sanitized.errorName, 200),
    errorMessage: sanitizeString(entry.errorMessage || sanitized.errorMessage, 2000),
    stackTrace: entry.stackTrace !== undefined
      ? (entry.stackTrace ? sanitizeString(entry.stackTrace, 8000) : null)
      : sanitized.stackTrace,
    severity,
    source,
    endpoint: entry.endpoint ? sanitizeUrl(entry.endpoint, 500) : null,
    method: entry.method ? sanitizeString(entry.method, 16).toUpperCase() : null,
    statusCode: typeof entry.statusCode === 'number' ? entry.statusCode : null,
    ipAddress: entry.ipAddress ? sanitizeString(entry.ipAddress, 128) : null,
    userAgent: entry.userAgent ? sanitizeString(entry.userAgent, 512) : null,
    environment: config.nodeEnv,
    metadata: sanitizeObject(entry.metadata || {}, { maxDepth: 4, maxKeys: 30, maxStringLength: 1000 }),
    createdAt: entry.createdAt instanceof Date ? entry.createdAt : new Date(),
  };

  if (mongoose.connection.readyState !== 1) {
    const fallbackWritten = writeFallbackRecord({
      logType: 'ErrorLog',
      reason: 'mongodb_disconnected',
      ...docPayload,
    });
    logger.warn('ErrorLog persisted to durable fallback because MongoDB is unavailable', {
      requestId: docPayload.requestId,
      source: docPayload.source,
      severity: docPayload.severity,
      fallbackWritten,
    });
    return { persisted: false, fallbackWritten, payload: docPayload };
  }

  try {
    const created = await withTimeout(ErrorLog.create(docPayload), config.dbWriteTimeoutMs);
    return { persisted: true, fallbackWritten: false, doc: created };
  } catch (dbErr) {
    const fallbackWritten = writeFallbackRecord({
      logType: 'ErrorLog',
      reason: 'mongodb_write_failed',
      persistenceError: sanitizeString(dbErr.message, 300),
      ...docPayload,
    });
    logger.error('Failed to persist ErrorLog to MongoDB; wrote durable fallback', {
      requestId: docPayload.requestId,
      err: dbErr,
      fallbackWritten,
    });
    return { persisted: false, fallbackWritten, payload: docPayload };
  }
}

async function logErrorFromRequest(req, err, overrides = {}) {
  try {
    const userCtx = getUserContext(req);
    const meta = req?.clientMetadata || extractClientMetadata(req);
    const sanitized = sanitizeError(err);

    return await persistErrorLog({
      requestId: overrides.requestId ?? req?.requestId ?? null,
      userId: overrides.userId ?? userCtx.userId,
      firebaseUid: overrides.firebaseUid ?? userCtx.firebaseUid,
      error: err,
      errorName: overrides.errorName || sanitized.errorName,
      errorMessage: overrides.errorMessage || sanitized.errorMessage,
      stackTrace: overrides.stackTrace !== undefined ? overrides.stackTrace : sanitized.stackTrace,
      severity: overrides.severity || 'ERROR',
      source: overrides.source || 'BACKEND',
      endpoint: overrides.endpoint ?? (req ? req.originalUrl || req.url : null),
      method: overrides.method ?? req?.method ?? null,
      statusCode: overrides.statusCode ?? null,
      ipAddress: overrides.ipAddress ?? meta.ipAddress,
      userAgent: overrides.userAgent ?? meta.userAgent,
      metadata: {
        userRole: userCtx.userRole,
        deviceType: meta.deviceType,
        browser: meta.browser,
        platform: meta.platform,
        ...(overrides.metadata || {}),
      },
    });
  } catch (internalErr) {
    logger.error('Unexpected error inside logErrorFromRequest', { err: internalErr });
    return { persisted: false, fallbackWritten: false };
  }
}

module.exports = {
  persistErrorLog,
  logErrorFromRequest,
};
