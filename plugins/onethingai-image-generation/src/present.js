// Turns service results into MCP content: a short text summary, inline images
// Codex can display, and (in developer mode) a readable request/response log.

const MAX_IMAGES = 8;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const IMAGE_DATA_KEY = /^(b64_json|b64Json|base64)$/;
const DATA_URL = /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/is;

export async function presentImageResult(output, { showImages = true, developerMode = false, fetchImpl = globalThis.fetch } = {}) {
  const images = Array.isArray(output?.result?.images) ? output.result.images : [];
  const content = [];
  const shown = [];
  if (showImages) {
    for (const [index, image] of images.slice(0, MAX_IMAGES).entries()) {
      const block = await toImageBlock(image, fetchImpl).catch(() => undefined);
      if (block) { content.push(block); shown.push(index); }
    }
  }
  const summary = {
    model: output.model,
    operation: output.operation,
    imageCount: images.length,
    images: images.map((image, index) => ({
      index: index + 1,
      url: typeof image.url === 'string' && !image.url.startsWith('data:') ? image.url : undefined,
      shownInline: shown.includes(index),
      size: image.size, revisedPrompt: image.revisedPrompt, name: image.name, zIndex: image.zIndex,
      textRecognition: image.textRecognition,
    })),
    display: showImages
      ? (shown.length ? '图片已作为图片内容返回，请直接展示给用户；如界面未显示，再附上 url。' : '无法内嵌图片，请把 url 以图片链接形式展示给用户。')
      : 'showImages 已关闭：只提供图片 url。',
    usage: output.result?.usage,
    provisional: output.result?.provisional || undefined,
  };
  content.unshift({ type: 'text', text: JSON.stringify(stripImageData(summary), null, 2) });
  if (developerMode && output.debug) content.push({ type: 'text', text: formatDevLog(output.debug) });
  return content;
}

export function presentError(error) {
  const content = [{ type: 'text', text: JSON.stringify({ error: error.message, code: error.code, status: error.status }) }];
  if (error.details) content.push({ type: 'text', text: formatDevLog(error.details) });
  return content;
}

async function toImageBlock(image, fetchImpl) {
  const inline = typeof image.b64Json === 'string' ? image.b64Json : typeof image.b64_json === 'string' ? image.b64_json : undefined;
  if (inline) {
    const match = inline.match(DATA_URL);
    const data = (match ? match[2] : inline).replace(/\s+/g, '');
    const mimeType = match?.[1] ?? sniffMime(Buffer.from(data.slice(0, 32), 'base64')) ?? mimeFromFormat(image.outputFormat);
    if (!mimeType || Buffer.byteLength(data, 'base64') > MAX_IMAGE_BYTES) return undefined;
    return { type: 'image', data, mimeType };
  }
  if (typeof image.url !== 'string') return undefined;
  const dataUrl = image.url.match(DATA_URL);
  if (dataUrl) return { type: 'image', data: dataUrl[2].replace(/\s+/g, ''), mimeType: dataUrl[1].toLowerCase() };
  if (!/^https:\/\//i.test(image.url) || typeof fetchImpl !== 'function') return undefined;
  const response = await fetchImpl(image.url, { redirect: 'follow', signal: AbortSignal.timeout(60000) });
  if (!response.ok || (response.url && !/^https:\/\//i.test(response.url))) return undefined;
  if (Number(response.headers?.get?.('content-length')) > MAX_IMAGE_BYTES) return undefined;
  const bytes = Buffer.from(await response.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) return undefined;
  const declared = String(response.headers?.get?.('content-type') ?? '').split(';')[0].trim().toLowerCase();
  const mimeType = sniffMime(bytes) ?? (declared.startsWith('image/') ? declared : undefined);
  if (!mimeType) return undefined;
  return { type: 'image', data: bytes.toString('base64'), mimeType };
}

function sniffMime(bytes) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (bytes.length >= 6 && bytes.toString('ascii', 0, 3) === 'GIF') return 'image/gif';
  return undefined;
}

function mimeFromFormat(format) {
  const value = String(format ?? '').toLowerCase();
  return { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[value];
}

function stripImageData(value) {
  if (Array.isArray(value)) return value.map(stripImageData);
  if (value && typeof value === 'object') {
    const result = {};
    for (const [key, item] of Object.entries(value)) {
      if (item === undefined) continue;
      result[key] = IMAGE_DATA_KEY.test(key) && typeof item === 'string' ? `[图片数据 ${item.length} 字符，已省略]` : stripImageData(item);
    }
    return result;
  }
  if (typeof value === 'string' && DATA_URL.test(value)) return `[图片数据 ${value.length} 字符，已省略]`;
  return value;
}

/** Developer-mode log: every request/response header and body (secrets redacted, image data omitted). */
export function formatDevLog(debug = {}) {
  const lines = ['===== OneThingAI 开发者模式：请求与响应 ====='];
  const { request, response, error, timing } = debug;
  if (request) {
    lines.push('', `▶ 请求${timing?.startedAt ? `（${timing.startedAt}）` : ''}`, `${request.method ?? ''} ${request.url ?? ''}`.trim(), '请求头：');
    lines.push(...headerLines(request.headers));
    if (request.contentNote) lines.push(`  (${request.contentNote})`);
    lines.push('请求体：', formatBody(request.body));
  }
  if (response) {
    lines.push('', `◀ 响应：HTTP ${response.status}${timing?.durationMs !== undefined ? `（耗时 ${timing.durationMs} ms）` : ''}`, '响应头：');
    lines.push(...headerLines(response.headers));
    lines.push('响应体：', formatBody(response.body));
  }
  if (error) {
    lines.push('', `✖ 网络错误${timing?.durationMs !== undefined ? `（耗时 ${timing.durationMs} ms）` : ''}：${error.name ?? 'Error'}: ${error.message ?? ''}`);
  }
  lines.push('', '（Authorization 等密钥已隐藏；图片 base64 数据已省略。）');
  return lines.join('\n');
}

function headerLines(headers) {
  const entries = Object.entries(headers ?? {});
  return entries.length ? entries.map(([key, value]) => `  ${key}: ${value}`) : ['  （无）'];
}

function formatBody(body) {
  if (body === undefined || body === null || body === '') return '  （空）';
  if (typeof body === 'string') return body.split('\n').map(line => `  ${line}`).join('\n');
  return JSON.stringify(body, null, 2).split('\n').map(line => `  ${line}`).join('\n');
}
