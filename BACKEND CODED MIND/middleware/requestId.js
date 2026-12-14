const crypto = require('node:crypto');
const { runWithRequestContext } = require('../utils/requestContext');
const { extractClientMetadata } = require('../utils/requestMetadata');
const { sanitizeString } = require('../utils/logSanitizer');

const SAFE_CORRELATION_ID_PATTERN = /^[a-zA-Z0-9._:/-]{1,128}$/;

function sanitizeCorrelationId(rawHeader) {
  if (!rawHeader || typeof rawHeader !== 'string') return null;
  const trimmed = rawHeader.trim();
  if (!trimmed) return null;
  if (SAFE_CORRELATION_ID_PATTERN.test(trimmed)) {
    return trimmed;
  }
  const cleaned = sanitizeString(trimmed.replace(/[\r\n\t\x00-\x1f\x7f]/g, ''), 128);
  return cleaned || null;
}

function requestIdMiddleware(req, res, next) {
  const internalRequestId = crypto.randomUUID();
  const incomingCorrelationId = sanitizeCorrelationId(
    typeof req.get === 'function' ? req.get('x-request-id') : req.headers?.['x-request-id']
  );

  req.requestId = internalRequestId;
  req.id = internalRequestId;
  if (incomingCorrelationId) {
    req.correlationId = incomingCorrelationId;
  }

  req.clientMetadata = extractClientMetadata(req);
  res.setHeader('X-Request-Id', internalRequestId);

  runWithRequestContext(
    {
      requestId: internalRequestId,
      correlationId: incomingCorrelationId || null,
      req,
    },
    next
  );
}

module.exports = {
  requestIdMiddleware,
  sanitizeCorrelationId,
};
