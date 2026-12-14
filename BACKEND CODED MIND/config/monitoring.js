const path = require('node:path');

function parsePositiveInt(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number.parseInt(String(value), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function parseRetentionDays(value, fallback = 90) {
  if (value === undefined || value === null || value === '') return fallback;
  const normalized = String(value).trim().toLowerCase();
  if (normalized === '0' || normalized === 'false' || normalized === 'disabled' || normalized === 'none') {
    return 0;
  }
  const parsed = Number.parseInt(normalized, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

/**
 * Resolve Express `trust proxy` setting safely for local development vs Render.
 * - Render sits behind 1 reverse proxy hop, so `1` reads the Render-appended
 *   client IP without blindly trusting client-spoofed X-Forwarded-For prefixes.
 * - Local development defaults to `false` so direct socket IPs are used.
 */
function resolveTrustProxy(rawValue, isProduction) {
  if (rawValue === undefined || rawValue === null || rawValue === '') {
    return isProduction ? 1 : false;
  }

  const normalized = String(rawValue).trim();
  const lower = normalized.toLowerCase();

  if (lower === 'false' || lower === '0' || lower === 'off') return false;
  if (/^\d+$/.test(normalized)) return Number.parseInt(normalized, 10);
  if (['loopback', 'linklocal', 'uniquelocal'].includes(lower)) return lower;
  if (lower === 'true') {
    // Never default to `true` (which trusts arbitrary X-Forwarded-For headers);
    // treat explicit "true" safely as 1 hop unless specific IPs are supplied.
    return 1;
  }

  return normalized.split(',').map((item) => item.trim()).filter(Boolean);
}

function getMonitoringConfig() {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const isProduction = nodeEnv === 'production';

  const defaultRetention = parseRetentionDays(process.env.LOG_RETENTION_DAYS, 90);
  const activityLogRetentionDays = parseRetentionDays(
    process.env.ACTIVITY_LOG_RETENTION_DAYS,
    defaultRetention
  );
  const errorLogRetentionDays = parseRetentionDays(
    process.env.ERROR_LOG_RETENTION_DAYS,
    defaultRetention
  );

  const excludedPathsRaw = process.env.MONITORING_EXCLUDED_PATHS || '/favicon.ico';
  const excludedPaths = excludedPathsRaw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  return {
    nodeEnv,
    isProduction,
    logLevel: process.env.LOG_LEVEL || (isProduction ? 'info' : 'debug'),
    monitoringEnabled: process.env.MONITORING_ENABLED !== 'false',
    slowRequestThresholdMs: parsePositiveInt(process.env.SLOW_REQUEST_THRESHOLD_MS, 3000),
    persistSlowRequests: process.env.PERSIST_SLOW_REQUESTS !== 'false',
    activityLogRetentionDays,
    errorLogRetentionDays,
    trustProxy: resolveTrustProxy(process.env.TRUST_PROXY, isProduction),
    excludedPaths,
    frontendErrorRateLimitWindowMs: parsePositiveInt(
      process.env.FRONTEND_ERROR_RATE_LIMIT_WINDOW_MS,
      15 * 60 * 1000
    ),
    frontendErrorRateLimitMax: parsePositiveInt(process.env.FRONTEND_ERROR_RATE_LIMIT_MAX, 20),
    frontendErrorMaxBodySize: process.env.FRONTEND_ERROR_MAX_BODY_SIZE || '32kb',
    dbWriteTimeoutMs: parsePositiveInt(process.env.MONITORING_DB_TIMEOUT_MS, 3000),
    fallbackLogDir: process.env.MONITORING_FALLBACK_DIR || path.join(process.cwd(), 'logs'),
  };
}

module.exports = {
  getMonitoringConfig,
  parsePositiveInt,
  parseRetentionDays,
  resolveTrustProxy,
};
