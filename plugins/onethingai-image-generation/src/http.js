import { createDebugRecord } from './sanitize.js';

function headersToObject(headers) {
  if (!headers) return {};
  return Object.fromEntries(typeof headers.entries === 'function' ? headers.entries() : Object.entries(headers));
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
    const debugRequest = { url: request.url, method: request.method, headers, body: request.debugBody ?? request.body };
    let response;
    let responseBody;
    try {
      response = this.sdk?.request
        ? await this.sdk.request({ url: request.url, method: request.method, headers, body: request.body })
        : await this.fetchImpl(request.url, { method: request.method, headers, body: request.body, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
      responseBody = await readBody(response);
    } catch (error) {
      const debug = developerMode ? createDebugRecord({ request: debugRequest, error }, [apiKey]) : undefined;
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
    const debug = developerMode ? createDebugRecord({ request: debugRequest, response: responseInfo }, [apiKey]) : undefined;
    if (!response.ok) {
      const error = new Error('OneThingAI 上游请求失败');
      error.code = 'UPSTREAM_ERROR'; error.status = response.status; error.details = developerMode ? debug : undefined;
      throw error;
    }
    const result = parse ? parse(parsed) : parsed;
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
