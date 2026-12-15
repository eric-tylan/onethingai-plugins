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

// One short line about what the upstream answered, kept even without developer mode, so the model can
// check the plugin's reading against the upstream's own words (status, reason, request ID). Nothing else.
export function upstreamBrief(status, headers = {}, body) {
  const parts = [`HTTP ${status}`];
  const state = body && typeof body === 'object' ? (body.status ?? body.task?.status ?? body.data?.status ?? body.output?.task_status) : undefined;
  if (typeof state === 'string' && state) parts.push(`状态 ${state.slice(0, 40)}`);
  const reason = upstreamReason(body);
  if (reason) parts.push(reason);
  const id = headers['x-request-id'];
  if (typeof id === 'string' && id) parts.push(`请求 ID ${id.slice(0, 80)}`);
  return parts.join(' · ');
}

export class HttpExecutor {
  constructor({ fetchImpl = globalThis.fetch, sdk } = {}) {
    this.fetchImpl = fetchImpl;
    this.sdk = sdk;
    if (!sdk && typeof fetchImpl !== 'function') throw new TypeError('需要可用的 fetch 或 SDK 请求执行器');
  }

  // signal: optional AbortSignal from the host (the user stopped the tool call); combined with the timeout.
  async request(request, { apiKey, developerMode = false, timeoutMs = 120000, parse, signal } = {}) {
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
        : await this.fetchImpl(request.url, { method: request.method, headers, body: request.body, redirect: 'error', signal: withTimeout(signal, timeoutMs) });
      responseBody = await readBody(response);
    } catch (error) {
      // When the headers already arrived, the upstream answered and the body download was cut off
      // (Node fetch: "TypeError: terminated", cause UND_ERR_SOCKET). Keep status, headers and request ID:
      // the job most likely ran and was billed, and the request ID is what OneThingAI support needs.
      const partial = response ? { status: response.status, headers: headersToObject(response.headers), body: '[响应体下载中断，未收到完整内容]' } : undefined;
      const debug = developerMode ? createDebugRecord({ request: debugRequest, response: partial, error, timing: timing() }, [apiKey]) : undefined;
      const cancelled = Boolean(signal?.aborted);
      const wrapped = new Error(cancelled ? 'OneThingAI 请求已取消' : 'OneThingAI 请求失败');
      wrapped.code = cancelled ? 'CANCELLED' : 'NETWORK_ERROR';
      wrapped.details = developerMode ? debug : undefined;
      if (partial && !cancelled) {
        wrapped.interrupted = true;
        wrapped.status = partial.status;
        wrapped.brief = `${upstreamBrief(partial.status, partial.headers)} · 下载结果时连接中断`;
      }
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
      error.brief = upstreamBrief(response.status, responseInfo.headers, parsed);
      throw error;
    }
    let result;
    try { result = parse ? parse(parsed) : parsed; } catch (error) { if (developerMode && !error.details) error.details = debug; throw error; }
    return { result, debug, brief: upstreamBrief(response.status, responseInfo.headers, parsed) };
  }
}

function withTimeout(signal, timeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs);
  // AbortSignal.any needs Node 20.3+; on older Node the host signal is ignored, as before.
  return signal && typeof AbortSignal.any === 'function' ? AbortSignal.any([timeout, signal]) : timeout;
}

async function readBody(response) {
  if (response && typeof response.text === 'function') {
    const text = await response.text();
    return text;
  }
  return response?.body ?? response;
}
