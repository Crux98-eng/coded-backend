const UAParser = require('ua-parser-js');
const { sanitizeString, sanitizeUrl } = require('./logSanitizer');

function normalizeIp(rawIp) {
  if (!rawIp || typeof rawIp !== 'string') return null;
  const trimmed = rawIp.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  return trimmed;
}

function parseUserAgent(userAgent) {
  if (!userAgent || typeof userAgent !== 'string') {
    return {
      browser: 'unknown',
      platform: 'unknown',
      deviceType: 'unknown',
    };
  }

  let result = {};
  try {
    const parserInstance = new UAParser(userAgent);
    result = typeof parserInstance.getResult === 'function'
      ? parserInstance.getResult()
      : UAParser(userAgent);
  } catch {
    result = {};
  }

  const browserName = result?.browser?.name || '';
  const browserVersion = result?.browser?.version || '';
  const browser = browserName
    ? sanitizeString(browserVersion ? `${browserName} ${browserVersion}` : browserName, 128)
    : 'unknown';

  const osName = result?.os?.name || '';
  const osVersion = result?.os?.version || '';
  const platform = osName
    ? sanitizeString(osVersion ? `${osName} ${osVersion}` : osName, 128)
    : 'unknown';

  let deviceType = result?.device?.type || '';
  if (!deviceType) {
    if (/(bot|crawler|spider|curl|wget|postman|insomnia|axios|node-fetch|python-requests)/i.test(userAgent)) {
      deviceType = 'bot';
    } else if (osName || browserName) {
      deviceType = 'desktop';
    } else {
      deviceType = 'unknown';
    }
  }

  return {
    browser,
    platform,
    deviceType: sanitizeString(deviceType, 64).toLowerCase(),
  };
}

function extractClientMetadata(req) {
  if (!req) {
    return {
      ipAddress: null,
      userAgent: null,
      browser: 'unknown',
      platform: 'unknown',
      deviceType: 'unknown',
      origin: null,
    };
  }

  const rawIp = req.ip || req.socket?.remoteAddress || req.connection?.remoteAddress || null;
  const ipAddress = normalizeIp(rawIp);

  const rawUserAgent =
    (typeof req.get === 'function' ? req.get('user-agent') : null) ||
    req.headers?.['user-agent'] ||
    '';
  const userAgent = rawUserAgent ? sanitizeString(rawUserAgent, 512) : null;

  const parsed = parseUserAgent(userAgent || '');

  const rawOrigin =
    (typeof req.get === 'function' ? req.get('origin') || req.get('referer') : null) ||
    req.headers?.origin ||
    req.headers?.referer ||
    null;
  const origin = rawOrigin ? sanitizeUrl(rawOrigin, 300) : null;

  return {
    ipAddress,
    userAgent,
    browser: parsed.browser,
    platform: parsed.platform,
    deviceType: parsed.deviceType,
    origin,
  };
}

module.exports = {
  normalizeIp,
  parseUserAgent,
  extractClientMetadata,
};
