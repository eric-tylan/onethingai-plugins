const DEFAULT_MAX_STRING_LENGTH = 4096;
// Matches token, access_token, x-auth-token; not usage counters such as total_tokens.
const SENSITIVE_KEY = /authorization|api[-_]?key|(^|[_-])token$|secret|cookie|password|credential|密钥/i;
const BASE64_KEY = /^(b64_json|base64|data)$/i;
const DATA_URL = /^data:image\/[a-z0-9.+-]+;base64,/i;

function omitted(label, length) {
  return length == null ? `[OMITTED: ${label}]` : `[OMITTED: ${label}, ${length} chars]`;
}

function sanitizeText(value) {
  return sanitizeUrl(String(value))
    .replace(/Bearer\s+[^\s,;]+/gi, 'Bearer [REDACTED]')
    .replace(/(token|api[-_]?key|secret|password)=([^&\s]+)/gi, '$1=[REDACTED]');
}

export function sanitizeDebug(value, options = {}, key = '') {
  const maxStringLength = options.maxStringLength ?? DEFAULT_MAX_STRING_LENGTH;
  const seen = options.seen ?? new WeakSet();
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    if (SENSITIVE_KEY.test(key)) return '[REDACTED]';
    if (DATA_URL.test(value)) return omitted('Base64 image data', value.length);
    if (BASE64_KEY.test(key)) return omitted('Base64 image data', value.length);
    if (value.length > maxStringLength) return omitted('large string', value.length);
    return sanitizeText(value);
  }
  if (typeof value === 'bigint') return value.toString();
  if (typeof value !== 'object') return String(value);
  if (seen.has(value)) return '[OMITTED: circular reference]';
  seen.add(value);
  if (value instanceof Uint8Array || value instanceof ArrayBuffer || ArrayBuffer.isView(value)) {
    return `[OMITTED: binary data, ${value.byteLength ?? value.length} bytes]`;
  }
  if (Array.isArray(value)) return value.map((item) => sanitizeDebug(item, { ...options, seen }, key));
  const result = {};
  for (const [childKey, childValue] of Object.entries(value)) {
    if (SENSITIVE_KEY.test(childKey)) result[childKey] = '[REDACTED]';
    else result[childKey] = sanitizeDebug(childValue, { ...options, seen }, childKey);
  }
  return result;
}

export function sanitizeHeaders(headers) {
  const result = {};
  if (!headers) return result;
  const entries = typeof headers.entries === 'function' ? headers.entries() : Object.entries(headers);
  for (const [key, value] of entries) {
    result[key] = SENSITIVE_KEY.test(key) ? '[REDACTED]' : String(value);
  }
  return result;
}

export function sanitizeUrl(url) {
  if (!url) return url;
  try {
    const parsed = new URL(url);
    for (const key of [...parsed.searchParams.keys()]) {
      if (SENSITIVE_KEY.test(key)) parsed.searchParams.set(key, '[REDACTED]');
    }
    return parsed.toString();
  } catch {
    return String(url).replace(/(token|api[-_]?key|secret|password)=([^&\s]+)/gi, '$1=[REDACTED]');
  }
}

export function createDebugRecord({ request, response, error, timing } = {}, secrets = [], { maxStringLength = 200000 } = {}) {
  const options = { maxStringLength };
  const record = {
    request: request && {
      url: sanitizeUrl(request.url), method: request.method, headers: sanitizeHeaders(request.headers), body: sanitizeDebug(request.body, options), contentNote: request.contentNote,
    },
    response: response && {
      status: response.status, headers: sanitizeHeaders(response.headers), body: sanitizeDebug(response.body, options),
    },
    timing,
    error: error ? { name: sanitizeText(error.name || 'Error'), message: sanitizeText(error.message || ''), cause: causeText(error.cause), details: sanitizeDebug(error.details) } : undefined,
  };
  return redactSecretValues(record, secrets);
}

// The underlying reason Node's fetch hides behind "fetch failed" / "terminated", e.g. "UND_ERR_SOCKET: other side closed".
// Not passed through sanitizeUrl: "ENOTFOUND: ..." would parse as a URL scheme and come back lowercased.
function causeText(cause) {
  if (!cause) return undefined;
  const text = typeof cause === 'object' ? [cause.code, cause.message].filter(Boolean).join(': ') : String(cause);
  return text ? text.replace(/Bearer\s+[^\s,;]+/gi, 'Bearer [REDACTED]').replace(/(token|api[-_]?key|secret|password)=([^&\s]+)/gi, '$1=[REDACTED]').slice(0, 300) : undefined;
}

export function redactSecretValues(value, secrets = []) {
  if (typeof value === 'string') {
    // Very short values would mangle ordinary text; real keys are long.
    for (const secret of secrets) if (typeof secret === 'string' && secret.length >= 8) value = value.split(secret).join('[REDACTED]');
    return value;
  }
  if (Array.isArray(value)) return value.map(item => redactSecretValues(item, secrets));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redactSecretValues(item, secrets)]));
  return value;
}
