import { createDebugRecord } from './sanitize.js';

function headersToObject(headers) {
  if (!headers) return {};
  return Object.fromEntries(typeof headers.entries === 'function' ? headers.entries() : Object.entries(headers));
}

// The upstream's own reason, e.g. { error: { message } }, { message }, MiniMax base_resp. Short and single-line.
export function upstreamReason(body) {
  const value = body && typeof body === 'object' ? (body.error?.message ?? (typeof body.error === 'string' ? body.error : undefined) ?? body.message ?? body.base_resp?.status_msg ?? body.msg) : undefined;
  return typeof value === 'string' && value.trim() ? value.replace(/\s+/g, ' ').trim().slice(0, 300) : undefined;
}

export class HttpExecutor {
  constructor({ fetchImpl = globalThis.fetch, sdk } = {}) {
    this.fetchImpl = fetchImpl;
    this.sdk = sdk;
    if (!sdk && typeof fetchImpl !== 'function') throw new TypeError('需要可用的 fetch 或 SDK 请求执行器');
  }

  async request(request, { apiKey, developerMode = false, timeoutMs = 120000, parse } = {}) {
    if (typeof apiKey !== 'string' || !apiKey.trim() || /[\r\n]/.test(apiKey)) throw new Error('未配置有效的 OneThingAI API 密钥');
    const headers = { ...(request.headers || {}), Authorization: `Bearer ${apiKey}` };
    const debugRequest = { url: request.url, method: request.method, headers, body: request.debugBody ?? request.body,
      contentNote: typeof FormData !== 'undefined' && request.body instanceof FormData ? 'multipart/form-data；Content-Type 与 boundary 由运行时自动添加' : undefined };
    const started = Date.now();
    const timing = () => ({ startedAt: new Date(started).toISOString(), durationMs: Date.now() - started });
    let response;
    let responseBody;
    try {
      response = this.sdk?.request
        ? await this.sdk.request({ url: request.url, method: request.method, headers, body: request.body })
        : await this.fetchImpl(request.url, { method: request.method, headers, body: request.body, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
      responseBody = await readBody(response);
    } catch (error) {
      const debug = developerMode ? createDebugRecord({ request: debugRequest, error, timing: timing() }, [apiKey]) : undefined;
      const wrapped = new Error('OneThingAI 请求失败');
      wrapped.code = 'NETWORK_ERROR';
      wrapped.details = developerMode ? debug : undefined;
      throw wrapped;
    }
    let parsed = responseBody;
    if (typeof responseBody === 'string') {
      try { parsed = JSON.parse(responseBody); } catch { /* Text responses are handled below. */ }
    }
    const responseInfo = { status: response.status, headers: headersToObject(response.headers), body: parsed };
    const debug = developerMode ? createDebugRecord({ request: debugRequest, response: responseInfo, timing: timing() }, [apiKey]) : undefined;
    if (!response.ok) {
      const error = new Error('OneThingAI 上游请求失败');
      error.code = 'UPSTREAM_ERROR'; error.status = response.status; error.details = developerMode ? debug : undefined;
      error.upstreamMessage = upstreamReason(parsed);
      throw error;
    }
    let result;
    try { result = parse ? parse(parsed) : parsed; } catch (error) { if (developerMode && !error.details) error.details = debug; throw error; }
    return { result, debug };
  }
}

async function readBody(response) {
  if (response && typeof response.text === 'function') {
    const text = await response.text();
    return text;
  }
  return response?.body ?? response;
}
