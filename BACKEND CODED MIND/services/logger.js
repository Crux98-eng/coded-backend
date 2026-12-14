const pino = require('pino');
const pinoHttp = require('pino-http');
const { getMonitoringConfig } = require('../config/monitoring');
const { getLogContext, getUserContext } = require('../utils/requestContext');
const { sanitizeObject, sanitizeString, sanitizeUrl } = require('../utils/logSanitizer');

const REDACT_PATHS = [
  'password',
  '*.password',
  'confirmPassword',
  '*.confirmPassword',
  'currentPassword',
  '*.currentPassword',
  'newPassword',
  '*.newPassword',
  'token',
  '*.token',
  'idToken',
  '*.idToken',
  'accessToken',
  '*.accessToken',
  'refreshToken',
  '*.refreshToken',
  'firebaseToken',
  '*.firebaseToken',
  'authorization',
  '*.authorization',
  'cookie',
  '*.cookie',
  'secret',
  '*.secret',
  'apiKey',
  '*.apiKey',
  'privateKey',
  '*.privateKey',
  'clientSecret',
  '*.clientSecret',
  'cardNumber',
  '*.cardNumber',
  'cvv',
  '*.cvv',
  'pin',
  '*.pin',
  'paymentCredentials',
  '*.paymentCredentials',
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-api-key"]',
  'req.headers["x-auth-token"]',
  'req.headers["x-session-id"]',
  'req.body.password',
  'req.body.confirmPassword',
  'req.body.currentPassword',
  'req.body.newPassword',
  'req.body.token',
  'req.body.idToken',
  'req.body.accessToken',
  'req.body.refreshToken',
  'req.body.firebaseToken',
  'req.body.secret',
  'req.body.apiKey',
  'req.body.cardNumber',
  'req.body.cvv',
  'req.body.pin',
  'req.body.paymentCredentials',
];

function createLogger(options = {}) {
  const config = getMonitoringConfig();
  const level = options.level || config.logLevel;

  const pinoOptions = {
    level,
    base: {
      service: 'coded-mastery-backend',
      env: config.nodeEnv,
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level(label) {
        return { level: label };
      },
    },
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
    mixin() {
      return getLogContext();
    },
    serializers: {
      err(err) {
        if (!err) return err;
        return {
          type: sanitizeString(err.name || 'Error', 100),
          message: sanitizeString(err.message || '', 2000),
          code: err.code,
          statusCode: err.statusCode || err.status,
          stack: err.stack ? sanitizeString(err.stack, 4000) : undefined,
        };
      },
      req(req) {
        if (!req) return req;
        const userCtx = getUserContext(req);
        return {
          requestId: req.requestId || req.id || null,
          method: req.method,
          url: sanitizeUrl(req.originalUrl || req.url),
          ipAddress: req.ipAddress || req.ip || null,
          userId: userCtx.userId,
          firebaseUid: userCtx.firebaseUid,
          userRole: userCtx.userRole,
          userAgent: sanitizeString(req.headers?.['user-agent'] || '', 300) || null,
        };
      },
      res(res) {
        if (!res) return res;
        return {
          statusCode: res.statusCode,
        };
      },
    },
  };

  return options.destination
    ? pino(pinoOptions, options.destination)
    : pino(pinoOptions);
}

const baseLogger = createLogger();

function normalizeMeta(meta) {
  if (!meta || typeof meta !== 'object') return {};
  if (meta instanceof Error) {
    return { err: meta };
  }
  const cloned = { ...meta };
  const err = cloned.err || cloned.error;
  const sanitized = sanitizeObject(cloned, { maxDepth: 5, maxKeys: 40, maxStringLength: 2000 });
  if (err instanceof Error) {
    sanitized.err = err;
  }
  return sanitized;
}

function createLoggingService(pinoInstance) {
  return {
    raw: pinoInstance,
    info(message, meta) {
      pinoInstance.info(normalizeMeta(meta), sanitizeString(message, 1000));
    },
    warn(message, meta) {
      pinoInstance.warn(normalizeMeta(meta), sanitizeString(message, 1000));
    },
    error(message, meta) {
      pinoInstance.error(normalizeMeta(meta), sanitizeString(message, 1000));
    },
    fatal(message, meta) {
      pinoInstance.fatal(normalizeMeta(meta), sanitizeString(message, 1000));
    },
    debug(message, meta) {
      pinoInstance.debug(normalizeMeta(meta), sanitizeString(message, 1000));
    },
    child(bindings) {
      return createLoggingService(pinoInstance.child(normalizeMeta(bindings)));
    },
  };
}

const logger = createLoggingService(baseLogger);

function createHttpLogger(customLogger = baseLogger) {
  const config = getMonitoringConfig();
  return pinoHttp({
    logger: customLogger,
    genReqId(req) {
      return req.requestId;
    },
    autoLogging: {
      ignore(req) {
        if (!config.monitoringEnabled) return true;
        const url = req.originalUrl || req.url || '';
        return config.excludedPaths.some((excluded) => url === excluded || url.startsWith(`${excluded}?`));
      },
    },
    serializers: {
      err(err) {
        if (!err) return err;
        return {
          type: sanitizeString(err.name || 'Error', 100),
          message: sanitizeString(err.message || '', 2000),
          code: err.code,
          statusCode: err.statusCode || err.status,
        };
      },
      req(req) {
        if (!req) return req;
        return {
          method: req.method,
          url: sanitizeUrl(req.url),
        };
      },
      res(res) {
        if (!res) return res;
        return {
          statusCode: res.statusCode,
        };
      },
    },
    customLogLevel(req, res, err) {
      if (err || res.statusCode >= 500) return 'error';
      if (res.statusCode >= 400) return 'warn';
      if (res.locals?.isSlowRequest) return 'warn';
      return 'info';
    },
    customProps(req, res) {
      if (!res.writableEnded) return {};
      return {
        ipAddress: req.clientMetadata?.ipAddress || req.ip || null,
        userAgent: req.clientMetadata?.userAgent || null,
        deviceType: req.clientMetadata?.deviceType || 'unknown',
        browser: req.clientMetadata?.browser || 'unknown',
        platform: req.clientMetadata?.platform || 'unknown',
        origin: req.clientMetadata?.origin || null,
        slowRequest: Boolean(res.locals?.isSlowRequest),
      };
    },
    customSuccessMessage(req, res) {
      return `${req.method} ${sanitizeUrl(req.originalUrl || req.url)} completed (${res.statusCode})`;
    },
    customErrorMessage(req, res, err) {
      return `${req.method} ${sanitizeUrl(req.originalUrl || req.url)} failed (${res.statusCode}): ${sanitizeString(err?.message || 'Error', 200)}`;
    },
  });
}

module.exports = {
  logger,
  baseLogger,
  createLogger,
  createLoggingService,
  createHttpLogger,
  REDACT_PATHS,
};
