const { getMonitoringConfig } = require('../config/monitoring');
const { logger } = require('../services/logger');
const { logErrorFromRequest } = require('../services/errorLogger');
const { logActivityFromRequest, ACTIVITY_EVENTS } = require('../services/activityLogger');
const { getUserContext } = require('../utils/requestContext');
const { sanitizeString, sanitizeUrl } = require('../utils/logSanitizer');
const { extractClientMetadata } = require('../utils/requestMetadata');

function inferErrorSource(endpoint, message = '') {
  const path = String(endpoint || '').toLowerCase();
  const text = String(message || '').toLowerCase();

  if (path.startsWith('/auth') || text.includes('token') || text.includes('unauthorized')) {
    return 'AUTHENTICATION';
  }
  if (text.includes('mongo') || text.includes('mongoose') || text.includes('e11000')) {
    return 'DATABASE';
  }
  if (path.includes('lesson') || path.includes('video') || text.includes('r2') || text.includes('cloudinary') || text.includes('imagekit')) {
    return 'VIDEO';
  }
  if (text.includes('payment') || text.includes('payout') || text.includes('invoice')) {
    return 'PAYMENT';
  }
  return 'BACKEND';
}

function shouldMonitorRequest(req, config) {
  if (!config.monitoringEnabled) return false;
  const rawUrl = req.originalUrl || req.url || '';
  return !config.excludedPaths.some((excluded) => rawUrl === excluded || rawUrl.startsWith(`${excluded}?`));
}

function requestMonitoringMiddleware(req, res, next) {
  const config = getMonitoringConfig();
  if (!shouldMonitorRequest(req, config)) {
    return next();
  }

  const startNs = process.hrtime.bigint();
  const timestamp = new Date();

  // Lightly observe error messages from controller-handled error responses (4xx/5xx)
  // without altering the response payload or headers.
  const originalJson = res.json.bind(res);
  res.json = function wrappedJson(body) {
    if (res.statusCode >= 400 && body && typeof body === 'object') {
      const rawMessage = body.error || body.message;
      if (rawMessage && !res.locals.__capturedErrorMessage) {
        res.locals.__capturedErrorMessage = sanitizeString(String(rawMessage), 1000);
      }
    }
    return originalJson(body);
  };

  res.on('finish', () => {
    const durationNs = process.hrtime.bigint() - startNs;
    const durationMs = Math.round(Number(durationNs) / 1e6);

    const userCtx = getUserContext(req);
    const meta = req.clientMetadata || extractClientMetadata(req);
    const endpoint = sanitizeUrl(req.originalUrl || req.url || '', 500);
    const statusCode = res.statusCode;
    const isSlow = durationMs >= config.slowRequestThresholdMs;

    if (isSlow) {
      res.locals.isSlowRequest = true;
    }

    const logRecord = {
      requestId: req.requestId || null,
      correlationId: req.correlationId || undefined,
      userId: userCtx.userId,
      firebaseUid: userCtx.firebaseUid,
      userRole: userCtx.userRole,
      method: req.method,
      endpoint,
      statusCode,
      durationMs,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      deviceType: meta.deviceType,
      browser: meta.browser,
      platform: meta.platform,
      origin: meta.origin,
      timestamp: timestamp.toISOString(),
      slowRequest: isSlow,
    };

    if (isSlow) {
      logger.warn('Slow API request detected', {
        ...logRecord,
        slowThresholdMs: config.slowRequestThresholdMs,
      });

      if (config.persistSlowRequests && !res.locals.__errorLogged && statusCode < 500) {
        void logErrorFromRequest(
          req,
          new Error(`Slow request (${durationMs}ms >= ${config.slowRequestThresholdMs}ms) on ${req.method} ${endpoint}`),
          {
            errorName: 'SlowRequestWarning',
            severity: 'WARNING',
            source: 'BACKEND',
            statusCode,
            endpoint,
            metadata: {
              durationMs,
              slowThresholdMs: config.slowRequestThresholdMs,
            },
          }
        );
      }
    }

    // Persist controller-caught 5xx errors that bypassed Express error middleware,
    // without creating duplicate ErrorLog documents if errorHandler already ran.
    if (statusCode >= 500 && !res.locals.__errorLogged) {
      res.locals.__errorLogged = true;
      const errMessage = res.locals.__capturedErrorMessage || `HTTP ${statusCode} on ${req.method} ${endpoint}`;
      void logErrorFromRequest(req, new Error(errMessage), {
        errorName: 'UnhandledControllerServerError',
        severity: 'ERROR',
        source: inferErrorSource(endpoint, errMessage),
        statusCode,
        endpoint,
        metadata: {
          durationMs,
          capturedFromResponse: true,
        },
      });
    }

    // Capture failed authentication attempts when a token was supplied or on /auth/* routes,
    // avoiding database flooding from unauthenticated scanner traffic.
    if ((statusCode === 401 || statusCode === 403) && !res.locals.__authFailureLogged) {
      const hasAuthHeader = Boolean(req.headers?.authorization);
      const isAuthRoute = String(endpoint || '').startsWith('/auth');
      if (hasAuthHeader || isAuthRoute) {
        res.locals.__authFailureLogged = true;
        const reason = res.locals.__capturedErrorMessage || `Authentication/authorization failed (${statusCode})`;
        void logErrorFromRequest(req, new Error(reason), {
          errorName: statusCode === 401 ? 'AuthenticationError' : 'AuthorizationError',
          severity: 'WARNING',
          source: 'AUTHENTICATION',
          statusCode,
          endpoint,
          metadata: {
            durationMs,
            hasAuthHeader,
          },
        });

        if (isAuthRoute && String(endpoint).includes('/login')) {
          void logActivityFromRequest(req, {
            eventType: ACTIVITY_EVENTS.LOGIN_FAILED,
            action: 'LOGIN_FAILED',
            description: reason,
            statusCode,
            endpoint,
            metadata: { durationMs },
          });
        }
      }
    }
  });

  next();
}

module.exports = {
  requestMonitoringMiddleware,
  inferErrorSource,
};
