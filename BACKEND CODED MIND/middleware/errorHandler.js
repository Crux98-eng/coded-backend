const { getMonitoringConfig } = require('../config/monitoring');
const { logger } = require('../services/logger');
const { logErrorFromRequest } = require('../services/errorLogger');
const { sanitizeString, sanitizeUrl } = require('../utils/logSanitizer');
const { getUserContext } = require('../utils/requestContext');

class AppError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = options.name || 'AppError';
    this.statusCode = options.statusCode || 500;
    this.source = options.source || 'BACKEND';
    this.severity = options.severity || (this.statusCode >= 500 ? 'ERROR' : 'WARNING');
    this.isOperational = options.isOperational !== false;
    this.isFatal = Boolean(options.isFatal);
    Error.captureStackTrace?.(this, this.constructor);
  }
}

function classifyError(err) {
  if (!err) {
    return {
      statusCode: 500,
      severity: 'ERROR',
      source: 'BACKEND',
      clientMessage: 'Internal server error',
    };
  }

  // Express JSON body parse error
  if (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && err.status === 400)) {
    return {
      statusCode: 400,
      severity: 'WARNING',
      source: 'BACKEND',
      clientMessage: 'Malformed JSON request payload',
    };
  }

  // Payload too large
  if (err.type === 'entity.too.large' || err.status === 413 || err.statusCode === 413) {
    return {
      statusCode: 413,
      severity: 'WARNING',
      source: 'BACKEND',
      clientMessage: 'Request payload too large',
    };
  }

  // Multer upload validation error
  if (err.name === 'MulterError') {
    return {
      statusCode: 400,
      severity: 'WARNING',
      source: 'VIDEO',
      clientMessage: sanitizeString(err.message || 'File upload validation error', 300),
    };
  }

  // Mongoose validation or cast errors (expected bad input, NOT critical)
  if (err.name === 'ValidationError' || err.name === 'CastError') {
    return {
      statusCode: 400,
      severity: 'WARNING',
      source: 'DATABASE',
      clientMessage: sanitizeString(err.message || 'Validation error', 300),
    };
  }

  // MongoDB duplicate key
  if (err.code === 11000) {
    return {
      statusCode: 409,
      severity: 'WARNING',
      source: 'DATABASE',
      clientMessage: 'Resource already exists',
    };
  }

  // MongoDB / Mongoose connectivity or server errors
  if (
    err.name === 'MongoNetworkError' ||
    err.name === 'MongoServerSelectionError' ||
    err.name === 'MongooseServerSelectionError' ||
    err.name === 'MongoTimeoutError'
  ) {
    return {
      statusCode: 503,
      severity: 'CRITICAL',
      source: 'DATABASE',
      clientMessage: 'Service temporarily unavailable',
    };
  }

  const statusCode = Number.isInteger(err.statusCode)
    ? err.statusCode
    : (Number.isInteger(err.status) ? err.status : 500);

  if (statusCode >= 400 && statusCode < 500) {
    const source = err.source || (statusCode === 401 || statusCode === 403 ? 'AUTHENTICATION' : 'BACKEND');
    return {
      statusCode,
      severity: err.severity || 'WARNING',
      source,
      clientMessage: sanitizeString(err.message || 'Request failed', 300),
    };
  }

  return {
    statusCode: statusCode >= 500 ? statusCode : 500,
    severity: err.severity || (err.isFatal ? 'CRITICAL' : 'ERROR'),
    source: err.source || 'BACKEND',
    clientMessage: 'Internal server error',
  };
}

function notFoundHandler(req, res) {
  res.status(404).json({
    error: 'Route not found',
    requestId: req.requestId || null,
  });
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  const config = getMonitoringConfig();
  const classification = classifyError(err);
  const userCtx = getUserContext(req);
  const endpoint = sanitizeUrl(req.originalUrl || req.url || '', 500);

  res.locals.__errorLogged = true;

  const logMeta = {
    requestId: req.requestId || null,
    userId: userCtx.userId,
    firebaseUid: userCtx.firebaseUid,
    userRole: userCtx.userRole,
    method: req.method,
    endpoint,
    statusCode: classification.statusCode,
    severity: classification.severity,
    source: classification.source,
    err,
  };

  if (classification.statusCode >= 500) {
    logger.error('Unhandled server error', logMeta);
  } else {
    logger.warn('Operational request error', logMeta);
  }

  void logErrorFromRequest(req, err, {
    statusCode: classification.statusCode,
    severity: classification.severity,
    source: classification.source,
    endpoint,
  });

  // Never expose internal stack traces to ordinary users.
  const responseMessage =
    classification.statusCode >= 500 && config.isProduction
      ? classification.clientMessage
      : (classification.statusCode >= 500
          ? sanitizeString(err?.message || classification.clientMessage, 300)
          : classification.clientMessage);

  return res.status(classification.statusCode).json({
    error: responseMessage,
    requestId: req.requestId || null,
  });
}

module.exports = {
  AppError,
  classifyError,
  notFoundHandler,
  errorHandler,
};
