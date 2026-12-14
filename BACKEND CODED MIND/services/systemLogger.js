const { logger } = require('./logger');
const { persistErrorLog } = require('./errorLogger');
const { writeFallbackRecord } = require('./durableFallbackLogger');
const { sanitizeObject, sanitizeString } = require('../utils/logSanitizer');

function sanitizeMeta(metadata) {
  return sanitizeObject(metadata || {}, { maxDepth: 4, maxKeys: 30, maxStringLength: 500 });
}

function logMongoConnected(details = {}) {
  logger.info('MongoDB connection established', sanitizeMeta(details));
}

function logMongoDisconnected(details = {}) {
  logger.warn('MongoDB connection lost', sanitizeMeta(details));
  writeFallbackRecord({
    logType: 'SystemEvent',
    source: 'DATABASE',
    severity: 'WARNING',
    event: 'mongodb_disconnected',
    ...sanitizeMeta(details),
  });
}

function logMongoReconnected(details = {}) {
  logger.info('MongoDB reconnected', sanitizeMeta(details));
}

function logMongoError(err, metadata = {}) {
  const safeMeta = sanitizeMeta(metadata);
  logger.error('MongoDB error', { err, ...safeMeta });
  void persistErrorLog({
    error: err,
    severity: 'CRITICAL',
    source: 'DATABASE',
    metadata: { event: 'mongodb_error', ...safeMeta },
  });
}

function logFirebaseFailure(action, err, metadata = {}) {
  const safeMeta = sanitizeMeta(metadata);
  const safeAction = sanitizeString(action || 'firebase_operation', 120);
  logger.error(`Firebase Admin failure: ${safeAction}`, { err, action: safeAction, ...safeMeta });
  void persistErrorLog({
    error: err,
    severity: 'ERROR',
    source: 'AUTHENTICATION',
    metadata: { provider: 'firebase-admin', action: safeAction, ...safeMeta },
  });
}

function logEmailFailure(action, err, metadata = {}) {
  const safeMeta = sanitizeMeta(metadata);
  const safeAction = sanitizeString(action || 'send_email', 120);
  logger.error(`Email service failure: ${safeAction}`, { err, action: safeAction, ...safeMeta });
  void persistErrorLog({
    error: err,
    severity: 'ERROR',
    source: 'EXTERNAL_SERVICE',
    metadata: { provider: 'email', action: safeAction, ...safeMeta },
  });
}

function logMediaFailure(provider, action, err, metadata = {}) {
  const safeMeta = sanitizeMeta(metadata);
  const safeProvider = sanitizeString(provider || 'media', 64);
  const safeAction = sanitizeString(action || 'media_operation', 120);
  logger.error(`Media/video service failure (${safeProvider}): ${safeAction}`, {
    err,
    provider: safeProvider,
    action: safeAction,
    ...safeMeta,
  });
  void persistErrorLog({
    error: err,
    severity: 'ERROR',
    source: 'VIDEO',
    metadata: { provider: safeProvider, action: safeAction, ...safeMeta },
  });
}

function logPaymentFailure(action, err, metadata = {}) {
  const safeMeta = sanitizeMeta(metadata);
  const safeAction = sanitizeString(action || 'payment_operation', 120);
  logger.error(`Payment integration failure: ${safeAction}`, { err, action: safeAction, ...safeMeta });
  void persistErrorLog({
    error: err,
    severity: 'CRITICAL',
    source: 'PAYMENT',
    metadata: { action: safeAction, ...safeMeta },
  });
}

function logServerStartup(port, metadata = {}) {
  logger.info('Server started', { port, ...sanitizeMeta(metadata) });
}

function logServerShutdown(signal, metadata = {}) {
  logger.warn('Server shutting down', { signal, ...sanitizeMeta(metadata) });
}

function logUnhandledRejection(reason) {
  const err = reason instanceof Error ? reason : new Error(sanitizeString(String(reason), 1000));
  logger.fatal('Unhandled Promise Rejection', { err });
  return persistErrorLog({
    error: err,
    errorName: err.name || 'UnhandledRejection',
    severity: 'CRITICAL',
    source: 'BACKEND',
    metadata: { event: 'unhandledRejection' },
  });
}

function logUncaughtException(err) {
  logger.fatal('Uncaught Exception', { err });
  writeFallbackRecord({
    logType: 'ErrorLog',
    event: 'uncaughtException',
    severity: 'CRITICAL',
    source: 'BACKEND',
    errorName: sanitizeString(err?.name || 'UncaughtException', 200),
    errorMessage: sanitizeString(err?.message || String(err), 2000),
    stackTrace: err?.stack ? sanitizeString(err.stack, 8000) : null,
  });
  return persistErrorLog({
    error: err,
    errorName: err?.name || 'UncaughtException',
    severity: 'CRITICAL',
    source: 'BACKEND',
    metadata: { event: 'uncaughtException' },
  });
}

module.exports = {
  logMongoConnected,
  logMongoDisconnected,
  logMongoReconnected,
  logMongoError,
  logFirebaseFailure,
  logEmailFailure,
  logMediaFailure,
  logPaymentFailure,
  logServerStartup,
  logServerShutdown,
  logUnhandledRejection,
  logUncaughtException,
};
