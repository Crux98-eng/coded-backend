const SENSITIVE_KEY_PATTERN = /^(password|passwd|pass|pwd|secret|token|idtoken|accesstoken|refreshtoken|firebasetoken|auth|authorization|cookie|set-cookie|apikey|api_key|privatekey|private_key|clientsecret|client_secret|cardnumber|card_number|cvv|cvc|pin|paymentcredentials|x-session-id|sessionid|activesessionid|mongo_uri|serviceaccount|firebase_service_account|credentials)$/i;

const SENSITIVE_QUERY_PARAM_PATTERN = /^(token|idtoken|accesstoken|refreshtoken|password|secret|apikey|api_key|key|auth|authorization|sessionid|sig|signature|code)$/i;

function sanitizeString(value, maxLength = 2000) {
  if (value == null) return value;
  let text = typeof value === 'string' ? value : String(value);

  // Redact PEM private keys
  text = text.replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED_PRIVATE_KEY]');

  // Redact Bearer / Basic authorization tokens
  text = text.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9\-._~+/]+=*/gi, '$1 [REDACTED]');

  // Redact JWT-like strings
  text = text.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_JWT]');

  // Redact credentials in connection strings or URLs (e.g. mongodb+srv://user:pass@host)
  text = text.replace(/\b(mongodb(?:\+srv)?|postgres(?:ql)?|mysql|redis|https?):\/\/[^:\s/]+:[^@\s/]+@/gi, '$1://[REDACTED]@');

  // Redact inline key=value secrets
  text = text.replace(
    /\b(password|passwd|secret|token|id_?token|access_?token|refresh_?token|api_?key|authorization|private_?key|client_?secret|cvv|pin)\s*[:=]\s*([^\s,&"']+)/gi,
    '$1=[REDACTED]'
  );

  if (maxLength && text.length > maxLength) {
    return `${text.slice(0, maxLength)}...[TRUNCATED]`;
  }
  return text;
}

function sanitizeUrl(rawUrl, maxLength = 500) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;

  const qIndex = rawUrl.indexOf('?');
  if (qIndex === -1) {
    return sanitizeString(rawUrl, maxLength);
  }

  const pathname = rawUrl.slice(0, qIndex);
  const queryString = rawUrl.slice(qIndex + 1);
  try {
    const params = new URLSearchParams(queryString);
    for (const key of Array.from(params.keys())) {
      if (SENSITIVE_QUERY_PARAM_PATTERN.test(key)) {
        params.set(key, '[REDACTED]');
      } else {
        params.set(key, sanitizeString(params.get(key), 150));
      }
    }
    const serialized = params.toString();
    const reconstructed = serialized ? `${pathname}?${serialized}` : pathname;
    return sanitizeString(reconstructed, maxLength);
  } catch {
    return sanitizeString(pathname, maxLength);
  }
}

function sanitizeObject(input, options = {}) {
  const maxDepth = options.maxDepth ?? 4;
  const maxKeys = options.maxKeys ?? 30;
  const maxStringLength = options.maxStringLength ?? 500;
  const seen = new WeakSet();

  function walk(value, depth) {
    if (value === null || value === undefined) return value;
    if (typeof value === 'string') return sanitizeString(value, maxStringLength);
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (typeof value === 'bigint') return value.toString();
    if (value instanceof Date) return value.toISOString();
    if (value instanceof Error) {
      return {
        name: sanitizeString(value.name || 'Error', 100),
        message: sanitizeString(value.message || '', maxStringLength),
      };
    }

    if (typeof value !== 'object') {
      return sanitizeString(String(value), maxStringLength);
    }

    if (seen.has(value)) {
      return '[Circular]';
    }
    if (depth >= maxDepth) {
      return '[MaxDepth]';
    }

    seen.add(value);

    if (Array.isArray(value)) {
      const limit = Math.min(value.length, maxKeys);
      const out = [];
      for (let i = 0; i < limit; i += 1) {
        out.push(walk(value[i], depth + 1));
      }
      if (value.length > limit) {
        out.push(`[+${value.length - limit} more items]`);
      }
      return out;
    }

    const out = {};
    const keys = Object.keys(value);
    const limit = Math.min(keys.length, maxKeys);
    for (let i = 0; i < limit; i += 1) {
      const key = keys[i];
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = walk(value[key], depth + 1);
      }
    }
    if (keys.length > limit) {
      out._truncatedKeys = keys.length - limit;
    }
    return out;
  }

  return walk(input, 0);
}

function sanitizeError(err, options = {}) {
  const maxMessageLength = options.maxMessageLength ?? 2000;
  const maxStackLength = options.maxStackLength ?? 8000;

  if (!err) {
    return {
      errorName: 'UnknownError',
      errorMessage: 'An unknown error occurred',
      stackTrace: null,
    };
  }

  const rawName = typeof err === 'object' && err.name ? err.name : 'Error';
  const rawMessage =
    typeof err === 'string'
      ? err
      : (err.message || (typeof err.toString === 'function' ? err.toString() : 'Unknown error'));
  const rawStack = typeof err === 'object' && err.stack ? err.stack : null;

  return {
    errorName: sanitizeString(rawName, 200) || 'Error',
    errorMessage: sanitizeString(rawMessage, maxMessageLength) || 'Unknown error',
    stackTrace: rawStack ? sanitizeString(rawStack, maxStackLength) : null,
  };
}

module.exports = {
  SENSITIVE_KEY_PATTERN,
  sanitizeString,
  sanitizeUrl,
  sanitizeObject,
  sanitizeError,
};
