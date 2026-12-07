import { DEFAULT_CONFIG, MODEL_IDS, resolveEndpoints } from './config.js';

const DEFAULT_URLS = resolveEndpoints(DEFAULT_CONFIG);

function requireString(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${name}不能为空`);
  return value;
}

function appendField(form, key, value) {
  if (value !== undefined && value !== null) form.append(key, String(value));
}

function appendImage(form, key, image) {
  if (image instanceof Blob) form.append(key, image, image.name || 'image');
  else if (image instanceof Uint8Array || image instanceof ArrayBuffer) form.append(key, new Blob([image]), 'image');
  else if (typeof image === 'string') form.append(key, image);
  else if (image && typeof image === 'object' && image.data !== undefined) {
    const blob = image.data instanceof Blob ? image.data : new Blob([image.data], { type: image.contentType || 'application/octet-stream' });
    form.append(key, blob, image.filename || 'image');
  } else throw new Error('图像输入必须是 URL、Blob、二进制数据或文件对象');
}

function normalizeImageData(data = [], extra = {}) {
  const items = Array.isArray(data) ? data : [];
  return {
    images: items.map((item) => ({
      url: item?.url,
      b64Json: item?.b64_json,
      revisedPrompt: item?.revised_prompt,
      ...item,
    })),
    ...extra,
  };
}

function parseJsonResponse(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('上游返回了无法解析的响应');
  return payload;
}

// OpenAI family (OIM25FE, OIM25SBT, OIM2): identical API, only the model differs.
class OimAdapter {
  constructor(id) { this.id = id; this.displayName = id; }
  description = '支持文本生成图像及图像编辑（可传多张图片），可配置图像尺寸和生成质量。';
  operations = Object.freeze({ generate: '文本生成图像', edit: '图像编辑（支持多张图片）' });

  buildRequest(operation, input = {}, urls = DEFAULT_URLS) {
    if (operation === 'generate') {
      const body = { model: this.id, prompt: requireString(input.prompt, 'prompt') };
      for (const key of ['size', 'quality']) if (input[key] !== undefined) body[key] = input[key];
      return { url: urls.imageGenerations, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), debugBody: body, parse: (payload) => normalizeImageData(parseJsonResponse(payload).data, payload) };
    }
    if (operation === 'edit') {
      const images = editImages(input);
      const prompt = requireString(input.prompt, 'prompt');
      const form = new FormData();
      appendField(form, 'model', this.id);
      const field = images.length === 1 ? 'image' : 'image[]';
      images.forEach((image) => appendImage(form, field, image));
      appendField(form, 'prompt', prompt);
      for (const key of ['size', 'quality']) appendField(form, key, input[key]);
      return { url: urls.imageEdits, method: 'POST', headers: {}, body: form, debugBody: { model: this.id, [field]: images.length === 1 ? imageMetadata(images[0]) : images.map(imageMetadata), prompt, ...(input.size ? { size: input.size } : {}), ...(input.quality ? { quality: input.quality } : {}) }, parse: (payload) => normalizeImageData(parseJsonResponse(payload).data, payload) };
    }
    throw new Error(`${this.id} 不支持操作: ${operation}`);
  }
}

// Gemini family (GIM3P, GIM3P4K, GIM31F, GIM31F2K, GIM31F4K): identical API, the model sets the output size.
class GimAdapter {
  constructor(id, displayName = id) { this.id = id; this.displayName = displayName; }
  description = '支持文本生成图像、图像编辑（可传多张图片）及多图融合，可配置宽高比与随机种子。';
  operations = Object.freeze({ generate: '文本生成图像', edit: '图像编辑', compose: '多图编辑与融合' });

  buildRequest(operation, input = {}, urls = DEFAULT_URLS) {
    if (operation === 'generate') {
      const body = { model: this.id, prompt: requireString(input.prompt, 'prompt') };
      for (const key of ['size', 'aspect_ratio', 'seed']) if (input[key] !== undefined) body[key] = input[key];
      return { url: urls.imageGenerations, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), debugBody: body, parse: (payload) => provisionalGimParse(payload) };
    }
    if (operation === 'edit' || operation === 'compose') {
      const images = editImages(input);
      const prompt = requireString(input.prompt, 'prompt');
      const form = new FormData();
      appendField(form, 'model', this.id);
      const field = images.length === 1 ? 'image' : 'image[]';
      images.forEach((image) => appendImage(form, field, image));
      appendField(form, 'prompt', prompt);
      for (const key of ['aspect_ratio', 'seed']) appendField(form, key, input[key]);
      return { url: urls.imageEdits, method: 'POST', headers: {}, body: form, debugBody: { model: this.id, [field]: images.length === 1 ? imageMetadata(images[0]) : images.map(imageMetadata), prompt, ...(input.aspect_ratio ? { aspect_ratio: input.aspect_ratio } : {}), ...(input.seed !== undefined ? { seed: input.seed } : {}) }, parse: (payload) => provisionalGimParse(payload) };
    }
    throw new Error(`${this.displayName} 不支持操作: ${operation}`);
  }
}

// image and images may each be one value or a list; together they are the ordered upload list.
function editImages(input) {
  const list = [input.image, input.images].flatMap((value) => value === undefined ? [] : Array.isArray(value) ? value : [value]);
  if (!list.length) throw new Error('图像编辑需要至少一张图片（image 或 images）');
  return list;
}

function provisionalGimParse(payload) {
  const parsed = parseJsonResponse(payload);
  const data = parsed.data ?? parsed.images ?? parsed.output ?? [];
  if (!Array.isArray(data)) throw new Error('Gemini 图像响应中的结果不是数组');
  return normalizeImageData(data, { raw: parsed, provisional: true });
}

const SEEDREAM_MAX_IMAGES = 10;
export const SEEDREAM_MAX_IMAGE_BYTES = 30 * 1024 * 1024;
const SEEDREAM_DATA_URL = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i;
const SEEDREAM_IMAGE_RULE = 'Seedream 的 image 只接受可访问的 https:// 图片链接，或带 data URL 前缀的 Base64（data:image/png;base64,...）。本机图片文件会由插件自动转换。';

// One Seedream image: https link, data URL, or a loaded image { data, contentType } (sent as a data URL).
function seedreamImage(value) {
  if (value && typeof value === 'object' && value.data) {
    const bytes = value.size ?? value.data.length;
    if (bytes > SEEDREAM_MAX_IMAGE_BYTES) throw new Error('Seedream 单张图片最多 30 MB');
    return { body: `data:${value.contentType};base64,${Buffer.from(value.data).toString('base64')}`, mediaType: value.contentType, debug: imageMetadata(value) };
  }
  if (typeof value !== 'string') throw new Error(SEEDREAM_IMAGE_RULE);
  const text = value.trim();
  const data = text.match(SEEDREAM_DATA_URL);
  if (data) {
    const bytes = Math.floor(data[2].replace(/\s+/g, '').length * 3 / 4);
    if (bytes > SEEDREAM_MAX_IMAGE_BYTES) throw new Error('Seedream 单张图片最多 30 MB');
    const mediaType = data[1].toLowerCase();
    return { body: text, mediaType, debug: { mediaType, bytes, content: '[image bytes omitted]', source: 'data URL' } };
  }
  if (/^https:\/\/\S+$/i.test(text)) return { body: text, mediaType: undefined, debug: text };
  throw new Error(SEEDREAM_IMAGE_RULE);
}

class SeedreamAdapter {
  id = MODEL_IDS.SEEDREAM_55;
  displayName = 'Seedream 5.5（豆包）';
  description = '支持文本生成图像、多参考图生成（最多 10 张）、透明背景、图层拆分及文字识别（OCR）。图片可用 https 链接或 data URL Base64。';
  operations = Object.freeze({ generate: '文本生成图像', references: '参考图生成', transparent: '透明背景图像生成', layers: '图层拆分', ocr: '图层拆分与文字识别' });

  buildRequest(operation, input = {}, urls = DEFAULT_URLS) {
    if (!['generate', 'references', 'transparent', 'layers', 'ocr'].includes(operation)) throw new Error(`Seedream 5.5 不支持操作: ${operation}`);
    const layers = operation === 'layers' || operation === 'ocr';
    const body = { model: this.id };
    const debugBody = { model: this.id };
    // The prompt is required for image generation; for layer decomposition it is an optional intent.
    if (layers) { if (input.prompt !== undefined && String(input.prompt).trim()) body.prompt = debugBody.prompt = String(input.prompt); }
    else body.prompt = debugBody.prompt = requireString(input.prompt, 'prompt');

    let images = [];
    if (input.image !== undefined) {
      const list = Array.isArray(input.image) ? input.image : [input.image];
      if (!list.length) throw new Error('image 数组不能为空');
      images = list.map(seedreamImage);
      body.image = Array.isArray(input.image) ? images.map((image) => image.body) : images[0].body;
      debugBody.image = Array.isArray(input.image) ? images.map((image) => image.debug) : images[0].debug;
    }
    if (layers) {
      if (images.length !== 1) throw new Error('图层拆分需要且只能有一张图片（PNG 或 JPEG）');
      if (images[0].mediaType && !['image/png', 'image/jpeg'].includes(images[0].mediaType)) throw new Error('图层拆分只支持 PNG 或 JPEG 图片');
      if (input.background !== undefined) throw new Error('图层拆分请求不能设置 background');
    } else if (images.length > SEEDREAM_MAX_IMAGES) throw new Error(`Seedream 图片生成最多支持 ${SEEDREAM_MAX_IMAGES} 张参考图`);
    if (operation === 'references' && !images.length) throw new Error('参考图生成需要 image');

    for (const key of ['size', 'output_format', 'background', 'response_format', 'watermark', 'safety_identifier']) if (input[key] !== undefined) body[key] = input[key];
    if (operation === 'transparent') { body.output_format ??= 'png'; body.background ??= 'transparent'; body.response_format ??= 'url'; }
    if (body.output_format !== undefined && !['png', 'jpeg'].includes(body.output_format)) throw new Error('output_format 只能是 png 或 jpeg');
    if (body.background !== undefined && !['auto', 'transparent', 'opaque'].includes(body.background)) throw new Error('background 只能是 auto、transparent 或 opaque');
    if (body.background === 'transparent' && body.output_format === 'jpeg') throw new Error('透明背景需要 output_format 为 png');
    if (body.response_format !== undefined && !['url', 'b64_json'].includes(body.response_format)) throw new Error('response_format 只能是 url 或 b64_json');
    if (body.safety_identifier !== undefined && (typeof body.safety_identifier !== 'string' || body.safety_identifier.length > 64)) throw new Error('safety_identifier 必须是不超过 64 个字符的字符串');
    if (input.optimize_prompt_options !== undefined) {
      const mode = input.optimize_prompt_options?.mode ?? 'standard';
      if (mode !== 'standard') throw new Error('optimize_prompt_options.mode 目前只能是 standard');
      body.optimize_prompt_options = { mode };
    }
    if (layers) {
      body.layer_decomposition = true;
      const options = { ...(input.layer_decomposition_options || {}) };
      if (operation === 'ocr') options.text_recognition = true;
      if (options.max_images !== undefined && (!Number.isInteger(options.max_images) || options.max_images < 2 || options.max_images > 100)) throw new Error('layer_decomposition_options.max_images 必须是 2 到 100 之间的整数');
      if (Object.keys(options).length) body.layer_decomposition_options = options;
    }
    for (const key of Object.keys(body)) if (!(key in debugBody)) debugBody[key] = body[key];
    return { url: urls.seedreamGenerations, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), debugBody, parse: (payload) => normalizeSeedreamResponse(payload) };
  }
}

function normalizeSeedreamResponse(payload) {
  const parsed = parseJsonResponse(payload);
  return {
    model: parsed.model,
    created: parsed.created,
    images: Array.isArray(parsed.data) ? parsed.data.map((item) => ({
      url: item?.url, b64Json: item?.b64_json, size: item?.size, outputFormat: item?.output_format,
      background: item?.background, zIndex: item?.z_index, name: item?.name, description: item?.description,
      boundingBox: item?.bounding_box, textRecognition: item?.text_recognition, raw: item,
    })) : [],
    usage: parsed.usage,
    safetyIdentifier: parsed.safety_identifier,
    raw: parsed,
  };
}

function imageMetadata(image) {
  if (typeof image === 'string') return { source: image.startsWith('data:') ? '[OMITTED: image data URL]' : image };
  if (image instanceof Blob) return { filename: image.name || 'image', content_type: image.type || 'application/octet-stream', size: image.size };
  if (image instanceof Uint8Array || image instanceof ArrayBuffer) return { content_type: 'application/octet-stream', size: image.byteLength ?? image.length, content: '[OMITTED: Binary image data]' };
  if (image && typeof image === 'object') return { mediaType: image.contentType, bytes: image.size ?? image.data?.length, content: '[image bytes omitted]', filename: image.filename, source: image.source };
  return { content: '[OMITTED: image data]' };
}

export const MODEL_ADAPTERS = Object.freeze([
  ...[MODEL_IDS.OIM25FE, MODEL_IDS.OIM25SBT, MODEL_IDS.OIM2].map((id) => new OimAdapter(id)),
  ...[MODEL_IDS.GIM3P4K, MODEL_IDS.GIM3P, MODEL_IDS.GIM31F4K, MODEL_IDS.GIM31F2K].map((id) => new GimAdapter(id)),
  new GimAdapter(MODEL_IDS.GIM31F, 'GIM31F（gemini-3.1-flash-image）'),
  new SeedreamAdapter(),
]);
export const MODEL_MAP = new Map(MODEL_ADAPTERS.map((adapter) => [adapter.id, adapter]));
