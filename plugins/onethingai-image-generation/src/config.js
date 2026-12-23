import { isAcceptableFolder } from './folders.js';
import { VIDEO_MODEL_IDS } from './video.js';

export const MODEL_IDS = Object.freeze({
  OIM25FE: 'OIM25FE',
  OIM25SBT: 'OIM25SBT',
  OIM2: 'OIM2',
  GIM3P4K: 'GIM3P4K',
  GIM3P: 'GIM3P',
  GIM31F4K: 'GIM31F4K',
  GIM31F2K: 'GIM31F2K',
  // The GIM31F console page uses this model ID.
  GIM31F: 'gemini-3.1-flash-image',
  SEEDREAM_55: 'doubao-seedream-5-5-261028',
});

// Shown in config.json for reference; the file's enabledModels must use these IDs.
export const MODEL_SUMMARIES = Object.freeze({
  [MODEL_IDS.OIM25FE]: 'OpenAI 系列：文本生成图像、图像编辑（可多图）',
  [MODEL_IDS.OIM25SBT]: 'OpenAI 系列：文本生成图像、图像编辑（可多图）',
  [MODEL_IDS.OIM2]: 'OpenAI 系列：文本生成图像、图像编辑（可多图）',
  [MODEL_IDS.GIM3P4K]: 'Gemini 3 Pro，4K：文本生成图像、图像编辑、多图融合',
  [MODEL_IDS.GIM3P]: 'Gemini 3 Pro，1K：文本生成图像、图像编辑、多图融合',
  [MODEL_IDS.GIM31F4K]: 'Gemini 3.1 Flash，4K：文本生成图像、图像编辑、多图融合',
  [MODEL_IDS.GIM31F2K]: 'Gemini 3.1 Flash，2K：文本生成图像、图像编辑、多图融合',
  [MODEL_IDS.GIM31F]: 'Gemini 3.1 Flash（GIM31F），1K：文本生成图像、图像编辑、多图融合',
  [MODEL_IDS.SEEDREAM_55]: 'Seedream 5.5（豆包）：文本生成、参考图生成、透明背景、图层拆分、文字识别',
});

// What people read: full name with the code. Only for text shown to users; requests and config values keep the codes.
export const MODEL_DISPLAY_NAMES = Object.freeze({
  [MODEL_IDS.OIM25FE]: 'GPT Image 2.5 Flare（OIM25FE）',
  [MODEL_IDS.OIM25SBT]: 'GPT Image 2.5 Sunburst（OIM25SBT）',
  [MODEL_IDS.OIM2]: 'GPT Image 2（OIM2）',
  [MODEL_IDS.GIM3P4K]: 'Gemini 3 Pro Image 4K（GIM3P4K）',
  [MODEL_IDS.GIM3P]: 'Gemini 3 Pro Image（GIM3P）',
  [MODEL_IDS.GIM31F4K]: 'Gemini 3.1 Flash Image 4K（GIM31F4K）',
  [MODEL_IDS.GIM31F2K]: 'Gemini 3.1 Flash Image 2K（GIM31F2K）',
  [MODEL_IDS.GIM31F]: 'Gemini 3.1 Flash Image（gemini-3.1-flash-image）',
  [MODEL_IDS.SEEDREAM_55]: '豆包 Seedream 5.5（doubao-seedream-5-5-261028）',
  'doubao-seedance-2-0-fast-260128': '豆包 Seedance 2.0 Fast（doubao-seedance-2-0-fast-260128）',
  'doubao-seedance-2-0-260128': '豆包 Seedance 2.0（doubao-seedance-2-0-260128）',
  'doubao-seedance-2-0-mini-260615': '豆包 Seedance 2.0 Mini（doubao-seedance-2-0-mini-260615）',
  'doubao-seedance-2-5-260628': '豆包 Seedance 2.5（doubao-seedance-2-5-260628）',
  'MiniMax-H3': 'MiniMax H3（MiniMax-H3）',
  'wan3.0-video': '通义万相 Wan 3.0（wan3.0-video）',
});
export const displayName = (id) => MODEL_DISPLAY_NAMES[id] || id;

export const DEFAULT_ENDPOINTS = Object.freeze({
  imageGenerations: '/v2/openai/images/generations',
  imageEdits: '/v2/openai/images/edits',
  seedreamGenerations: '/api/v3/images/generations',
  videoTasks: '/api/v3/contents/generations/tasks',
  minimaxVideo: '/v2/video_generation',
  minimaxVideoQuery: '/v2/query/video_generation',
  wanVideo: '/api/v1/services/aigc/video-generation/video-synthesis',
  wanTasks: '/api/v1/tasks',
});

export const DEFAULT_CONFIG = Object.freeze({
  defaultModel: MODEL_IDS.OIM25FE,
  enabledModels: Object.freeze(Object.values(MODEL_IDS)),
  defaultVideoModel: VIDEO_MODEL_IDS.SEEDANCE_20_FAST,
  enabledVideoModels: Object.freeze(Object.values(VIDEO_MODEL_IDS)),
  videoWaitSeconds: 240,
  showImages: true,
  imagesToAI: false,
  saveToFolder: false,
  saveFolder: '',
  tempFolder: '',
  developerMode: false,
  preferForAllImages: true,
  authorizationMethod: 'bearer',
  baseUrl: 'https://api-model.onethingai.com',
  endpoints: DEFAULT_ENDPOINTS,
  requestTimeoutSeconds: 120,
});

const ALL_MODELS = new Set(Object.values(MODEL_IDS));
const MODEL_LIST = Object.values(MODEL_IDS).map(displayName).join('、');

export function validateConfig(input = {}) {
  const config = {};
  // 0.4.1 named the permanent folder imageDirectory.
  if (input.saveFolder === undefined && typeof input.imageDirectory === 'string') input = { ...input, saveFolder: input.imageDirectory };
  for (const key of Object.keys(DEFAULT_CONFIG)) config[key] = input[key] ?? DEFAULT_CONFIG[key];
  if (config.authorizationMethod !== 'bearer') throw new Error('authorizationMethod 目前只能是 "bearer"');
  if (!Array.isArray(config.enabledModels) || !config.enabledModels.length) throw new Error(`enabledModels 至少要启用一个模型，可选值（填括号里的代号）：${MODEL_LIST}`);
  const unknown = config.enabledModels.filter((model) => !ALL_MODELS.has(model));
  if (unknown.length) throw new Error(`enabledModels 中有不支持的模型：${unknown.join('、')}。可选值（填括号里的代号）：${MODEL_LIST}`);
  config.enabledModels = [...new Set(config.enabledModels)];
  if (!config.enabledModels.includes(config.defaultModel)) throw new Error(`defaultModel（${config.defaultModel}）必须是 enabledModels 中的一个`);
  if (!Array.isArray(config.enabledVideoModels)) throw new Error(`enabledVideoModels 必须是列表（可以是空列表 [] 表示关闭视频），可选值（填括号里的代号）：${Object.values(VIDEO_MODEL_IDS).map(displayName).join('、')}`);
  const unknownVideo = config.enabledVideoModels.filter((model) => !Object.values(VIDEO_MODEL_IDS).includes(model));
  if (unknownVideo.length) throw new Error(`enabledVideoModels 中有不支持的模型：${unknownVideo.join('、')}。可选值（填括号里的代号）：${Object.values(VIDEO_MODEL_IDS).map(displayName).join('、')}`);
  config.enabledVideoModels = [...new Set(config.enabledVideoModels)];
  if (!Object.values(VIDEO_MODEL_IDS).includes(config.defaultVideoModel)) throw new Error(`defaultVideoModel 只能是：${Object.values(VIDEO_MODEL_IDS).join('、')}`);
  if (config.enabledVideoModels.length && !config.enabledVideoModels.includes(config.defaultVideoModel)) throw new Error(`defaultVideoModel（${config.defaultVideoModel}）必须是 enabledVideoModels 中的一个`);
  const wait = config.videoWaitSeconds;
  if (typeof wait !== 'number' || !Number.isInteger(wait) || wait < 0 || wait > 280) throw new Error('videoWaitSeconds 必须是 0 到 280 之间的整数（秒）');
  for (const key of ['showImages', 'imagesToAI', 'saveToFolder', 'developerMode', 'preferForAllImages']) {
    if (typeof config[key] !== 'boolean') throw new Error(`${key} 只能是 true 或 false（不要加引号）`);
  }
  for (const key of ['saveFolder', 'tempFolder']) {
    if (typeof config[key] !== 'string') throw new Error(`${key} 必须写在英文引号中（留空 "" 表示默认位置）`);
    config[key] = config[key].trim();
    if (!isAcceptableFolder(config[key])) throw new Error(`${key} 必须是完整路径（如 /Users/你/Pictures/OneThingAI 或 C:\\Users\\你\\Pictures\\OneThingAI），或以 ~ 开头`);
  }
  config.baseUrl = requireHttpsUrl(config.baseUrl, 'baseUrl');
  if (!config.endpoints || typeof config.endpoints !== 'object' || Array.isArray(config.endpoints)) throw new Error('endpoints 必须是一个对象');
  const endpoints = {};
  for (const key of Object.keys(DEFAULT_ENDPOINTS)) {
    const value = config.endpoints[key] ?? DEFAULT_ENDPOINTS[key];
    if (typeof value !== 'string' || !value.trim()) throw new Error(`endpoints.${key} 不能为空`);
    endpoints[key] = value.trim();
    joinUrl(config.baseUrl, endpoints[key], `endpoints.${key}`);
  }
  config.endpoints = endpoints;
  const timeout = config.requestTimeoutSeconds;
  if (typeof timeout !== 'number' || !Number.isFinite(timeout) || timeout < 5 || timeout > 600) throw new Error('requestTimeoutSeconds 必须是 5 到 600 之间的数字');
  return config;
}

/** Full HTTPS URLs for each endpoint, from baseUrl plus a path (or an absolute URL). */
export function resolveEndpoints(config) {
  const result = {};
  for (const [key, value] of Object.entries(config.endpoints)) result[key] = joinUrl(config.baseUrl, value, `endpoints.${key}`);
  return result;
}

function joinUrl(baseUrl, value, name) {
  const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `${baseUrl.replace(/\/+$/, '')}/${value.replace(/^\/+/, '')}`;
  return requireHttpsUrl(url, name);
}

function requireHttpsUrl(value, name) {
  let parsed;
  try { parsed = new URL(String(value).trim()); } catch { throw new Error(`${name} 不是有效的网址`); }
  if (parsed.protocol !== 'https:') throw new Error(`${name} 必须以 https:// 开头`);
  return String(value).trim().replace(/\/+$/, '');
}

export const CONFIG_SCHEMA = Object.freeze({
  title: 'OneThingAI 多媒体生成',
  description: '集成 OneThingAI 的图像与视频生成模型：文本生成图像、图像编辑、多参考图生成、透明背景、图层拆分、文字识别，以及 Seedance 视频生成。',
  fields: [
    { key: 'apiKey', label: 'API 密钥', type: 'secret', description: '写在本机配置文件 config.json 的 apiKey 字段（或由运行环境提供），不进入聊天或工具参数。' },
    { key: 'defaultModel', label: '默认模型', type: 'select', options: Object.values(MODEL_IDS).map(value => ({ value, label: displayName(value) })) },
    { key: 'enabledModels', label: '可选模型', type: 'checkbox-group' },
    { key: 'showImages', label: '直接显示图片', type: 'boolean', description: '默认开启。生成的图片作为图片内容返回，在桌面应用中直接显示。' },
    { key: 'imagesToAI', label: '把图片发给 AI 看', type: 'boolean', description: '默认关闭：结果只给图片文件地址，省 token、不会因结果过大出错。开启后小于 3.5 MB 的图片也发给 AI，便于它看图检查；模型需支持看图。Claude 系列软件始终发送（否则看不到图）。' },
    { key: 'saveToFolder', label: '永久保存到文件夹', type: 'boolean', description: '默认关闭。开启后图片（以后也包括视频）永久保存到 saveFolder；关闭时只临时存放在 tempFolder 用于显示，24 小时后自动删除。' },
    { key: 'saveFolder', label: '保存文件夹', type: 'string', description: '按系统有默认值（macOS/Windows/Linux 不同）。' },
    { key: 'tempFolder', label: '临时文件夹', type: 'string', description: '按系统有默认值；插件只清理自己生成的文件。' },
    { key: 'developerMode', label: '开发者模式', type: 'boolean', description: '默认关闭。开启后在每次调用后打印完整的请求/响应头和请求/响应体（密钥隐藏、图片数据省略）。' },
    { key: 'preferForAllImages', label: '默认使用 OneThingAI 处理图片请求', type: 'boolean', description: '默认开启：所有生成、编辑图片和生成视频的请求都只用本插件；改成 false 后只在提到 OneThingAI 时使用。' },
    { key: 'baseUrl', label: 'API 地址', type: 'string' },
    { key: 'endpoints', label: '接口路径', type: 'object' },
    { key: 'requestTimeoutSeconds', label: '请求超时（秒）', type: 'number' },
  ],
});

/** Every model this version knows; files remember it so later versions can enable only new models. */
export const ALL_MODEL_IDS = Object.freeze([...Object.values(MODEL_IDS), ...Object.values(VIDEO_MODEL_IDS)]);
// Models known before files recorded knownModels (0.7.x and earlier).
export const LEGACY_KNOWN_MODELS = Object.freeze(['OIM25FE', 'GIM3P4K', 'doubao-seedream-5-5-261028', 'doubao-seedance-2-0-fast-260128']);
