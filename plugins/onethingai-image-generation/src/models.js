import { MODEL_IDS } from './config.js';

const OPENAI_ENDPOINT = 'https://api-model.onethingai.com/v2/openai/images';
const SEEDREAM_ENDPOINT = 'https://api-model.onethingai.com/api/v3/images/generations';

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

class Oim25feAdapter {
  id = MODEL_IDS.OIM25FE;
  displayName = 'OIM25FE';
  description = '支持文本生成图像及图像编辑，可配置图像尺寸和生成质量。';
  operations = Object.freeze({ generate: '文本生成图像', edit: '图像编辑' });

  buildRequest(operation, input = {}) {
    if (operation === 'generate') {
      const body = { model: this.id, prompt: requireString(input.prompt, 'prompt') };
      for (const key of ['size', 'quality']) if (input[key] !== undefined) body[key] = input[key];
      return { url: `${OPENAI_ENDPOINT}/generations`, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), debugBody: body, parse: (payload) => normalizeImageData(parseJsonResponse(payload).data, payload) };
    }
    if (operation === 'edit') {
      const image = input.image;
      if (image === undefined) throw new Error('图像编辑需要 image');
      const prompt = requireString(input.prompt, 'prompt');
      const form = new FormData();
      appendField(form, 'model', this.id); appendImage(form, 'image', image); appendField(form, 'prompt', prompt);
      for (const key of ['size', 'quality']) appendField(form, key, input[key]);
      return { url: `${OPENAI_ENDPOINT}/edits`, method: 'POST', headers: {}, body: form, debugBody: { model: this.id, image: imageMetadata(image), prompt, ...(input.size ? { size: input.size } : {}), ...(input.quality ? { quality: input.quality } : {}) }, parse: (payload) => normalizeImageData(parseJsonResponse(payload).data, payload) };
    }
    throw new Error(`OIM25FE 不支持操作: ${operation}`);
  }
}

class Gim3p4kAdapter {
  id = MODEL_IDS.GIM3P4K;
  displayName = 'GIM3P4K';
  description = '支持文本生成图像、单图编辑及多图融合，可配置宽高比与随机种子。';
  operations = Object.freeze({ generate: '文本生成图像', edit: '图像编辑', compose: '多图编辑与融合' });

  buildRequest(operation, input = {}) {
    if (operation === 'generate') {
      const body = { model: this.id, prompt: requireString(input.prompt, 'prompt') };
      for (const key of ['size', 'aspect_ratio', 'seed']) if (input[key] !== undefined) body[key] = input[key];
      return { url: `${OPENAI_ENDPOINT}/generations`, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), debugBody: body, parse: (payload) => provisionalGimParse(payload) };
    }
    if (operation === 'edit' || operation === 'compose') {
      const images = input.images ?? (input.image !== undefined ? [input.image] : []);
      if (!images.length) throw new Error('图像编辑需要至少一个 image');
      if (operation === 'edit' && images.length !== 1) throw new Error('单图编辑只接受一个 image');
      const prompt = requireString(input.prompt, 'prompt');
      const form = new FormData();
      appendField(form, 'model', this.id);
      const field = images.length === 1 ? 'image' : 'image[]';
      images.forEach((image) => appendImage(form, field, image));
      appendField(form, 'prompt', prompt);
      for (const key of ['aspect_ratio', 'seed']) appendField(form, key, input[key]);
      return { url: `${OPENAI_ENDPOINT}/edits`, method: 'POST', headers: {}, body: form, debugBody: { model: this.id, [field]: images.map(imageMetadata), prompt, ...(input.aspect_ratio ? { aspect_ratio: input.aspect_ratio } : {}), ...(input.seed !== undefined ? { seed: input.seed } : {}) }, parse: (payload) => provisionalGimParse(payload) };
    }
    throw new Error(`GIM3P4K 不支持操作: ${operation}`);
  }
}

function provisionalGimParse(payload) {
  const parsed = parseJsonResponse(payload);
  const data = parsed.data ?? parsed.images ?? parsed.output ?? [];
  if (!Array.isArray(data)) throw new Error('GIM3P4K 响应中的图像结果不是数组');
  return normalizeImageData(data, { raw: parsed, provisional: true });
}

class SeedreamAdapter {
  id = MODEL_IDS.SEEDREAM_55;
  displayName = 'Seedream 5.5（豆包）';
  description = '支持文本生成图像、多参考图生成、透明背景、图层拆分及文字识别（OCR）。';
  operations = Object.freeze({ generate: '文本生成图像', references: '参考图生成', transparent: '透明背景图像生成', layers: '图层拆分', ocr: '图层拆分与文字识别' });

  buildRequest(operation, input = {}) {
    const body = { model: this.id, prompt: requireString(input.prompt, 'prompt') };
    if (input.image !== undefined) {
      if (Array.isArray(input.image)) {
        if (!input.image.length) throw new Error('image 数组不能为空');
        if (!input.image.every((value) => typeof value === 'string')) throw new Error('Seedream 参考图必须是可访问的 URL');
        body.image = [...input.image];
      } else {
        if (typeof input.image !== 'string') throw new Error('Seedream 参考图必须是可访问的 URL');
        body.image = input.image;
      }
    }
    for (const key of ['size', 'output_format', 'background', 'response_format', 'watermark']) if (input[key] !== undefined) body[key] = input[key];
    if (operation === 'transparent') {
      body.output_format ??= 'png'; body.background ??= 'transparent'; body.response_format ??= 'url';
    }
    if (operation === 'layers' || operation === 'ocr') {
      body.layer_decomposition = true;
      if (input.layer_decomposition_options) body.layer_decomposition_options = { ...input.layer_decomposition_options };
      if (operation === 'ocr') body.layer_decomposition_options = { ...(body.layer_decomposition_options || {}), text_recognition: true };
    }
    if (!['generate', 'references', 'transparent', 'layers', 'ocr'].includes(operation)) throw new Error(`Seedream 5.5 不支持操作: ${operation}`);
    if (operation === 'references' && body.image === undefined) throw new Error('参考图生成需要 image URL');
    if ((operation === 'layers' || operation === 'ocr') && body.image === undefined) throw new Error('图层拆分需要 image URL');
    return { url: SEEDREAM_ENDPOINT, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), debugBody: body, parse: (payload) => normalizeSeedreamResponse(payload) };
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
  if (image && typeof image === 'object') return { filename: image.filename, content_type: image.contentType, size: image.size, content: '[OMITTED: Binary image data]' };
  return { content: '[OMITTED: image data]' };
}

export const MODEL_ADAPTERS = Object.freeze([new Oim25feAdapter(), new Gim3p4kAdapter(), new SeedreamAdapter()]);
export const MODEL_MAP = new Map(MODEL_ADAPTERS.map((adapter) => [adapter.id, adapter]));

