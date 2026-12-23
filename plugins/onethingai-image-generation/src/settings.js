import { chmod, mkdir, readFile, writeFile, rename, unlink, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { ALL_MODEL_IDS, DEFAULT_CONFIG, DEFAULT_ENDPOINTS, LEGACY_KNOWN_MODELS, MODEL_IDS, MODEL_SUMMARIES, MODEL_DISPLAY_NAMES, validateConfig } from './config.js';
import { VIDEO_MODEL_SUMMARIES } from './video.js';
import { defaultFolders } from './folders.js';

export const CONFIG_FILE = 'config.json';
const LEGACY_SETTINGS_FILE = 'settings.json';
const LEGACY_KEY_FILE = 'api-key';
const POSIX = process.platform !== 'win32';
const SETTING_KEYS = ['showImages', 'imagesToAI', 'saveToFolder', 'saveFolder', 'tempFolder', 'developerMode', 'enabledVideoModels', 'videoWaitSeconds', 'defaultVideoModel', 'knownModels'];
// True when an older file lacks fields or endpoints this version adds.
// 0.9.15 raised the defaults; files still on the old defaults (120 / 240 seconds) move to the new ones.
const OLD_DEFAULT_WAITS = Object.freeze({ requestTimeoutSeconds: 120, videoWaitSeconds: 240 });
const onOldDefaults = (raw) => Object.entries(OLD_DEFAULT_WAITS).some(([key, value]) => raw[key] === value);
const needsUpgrade = (raw) => onOldDefaults(raw) || SETTING_KEYS.some(key => !(key in raw)) || (Array.isArray(raw.knownModels) && ALL_MODEL_IDS.some(id => !raw.knownModels.includes(id))) || (raw.endpoints && typeof raw.endpoints === 'object' && Object.keys(DEFAULT_ENDPOINTS).some(key => !(key in raw.endpoints)));

const CONFIG_NOTES = Object.freeze([
  '这是 OneThingAI 图像插件的配置文件。改完保存即可，下次使用时自动生效，无需重启。',
  'apiKey：在两个英文引号之间粘贴你的 OneThingAI API Key（只要密钥本身，不要加 Bearer）。不要把密钥发到聊天里。',
  'defaultModel：没有指定模型时使用的模型，必须是 enabledModels 中的一个。',
  'enabledModels：允许使用的模型。可选值见 availableModels（availableModels 仅供参考，修改它不起作用）。',
  'showImages：默认 true，生成的图片直接显示在对话中；改成 false 则只给图片链接。',
  'imagesToAI：默认 false，结果只给图片文件地址（省 token，也不会因结果过大出错）。改成 true 后，小于 3.5 MB 的图片也发给 AI，让它能看图检查（模型需支持看图）。Claude 系列软件不受此项影响，始终发送。',
  'saveToFolder：默认 false。改成 true 后，图片和视频永久保存到 saveFolder；为 false 时只临时放在 tempFolder，24 小时后自动删除。',
  'defaultVideoModel：生成视频时默认使用的模型，必须是 enabledVideoModels 中的一个。',
  'enabledVideoModels：允许使用的视频模型，可选值见 availableVideoModels；改成 [] 表示关闭视频生成。',
  'knownModels：插件记录的已知模型，用于以后自动启用新模型，请勿修改。',
  'videoWaitSeconds：生成视频时最多等待多少秒（0–360，默认 360）；超时后可以稍后继续查询，任务不会丢失。',
  'saveFolder / tempFolder：永久保存和临时存放的文件夹，已按本机系统填好默认值，可改成其他完整路径。路径最好只用英文、不含空格，否则桌面应用可能无法显示图片。',
  'developerMode：默认 false。改成 true（不加引号）后，每次调用后都会打印完整的请求/响应头和请求/响应体（密钥隐藏、图片数据省略）。',
  'preferForAllImages：默认 true，所有图片和视频请求都只用本插件；改成 false 后，只在提到 OneThingAI 时才使用。',
  'requestTimeoutSeconds：每次请求最多等待多少秒（5–600，默认 360）。图片是一次性返回的，超时后拿不回来，所以生成大图（如 4K）时宁可设长一些。',
  'baseUrl、endpoints：OneThingAI 接口地址，一般不需要修改。',
]);

export function dataDirectory(env = process.env) {
  return env.ONETHINGAI_CONFIG_DIR || join(homedir(), '.config', 'onethingai-plugin');
}

export class ConfigFileError extends Error {
  constructor(message, path) { super(message); this.code = 'CONFIG_INVALID'; this.configPath = path; }
}

/**
 * One user-editable file, config.json, holds the API key and every setting.
 * Settings tools never return or accept the key; they rewrite the file around it.
 */
export class SettingsStore {
  constructor(directory = dataDirectory()) {
    this.directory = directory;
    this.path = join(directory, CONFIG_FILE);
    this.queue = Promise.resolve();
  }

  /** Raw parsed file, or undefined when it does not exist. Throws ConfigFileError on bad JSON. */
  async readRaw() {
    let text;
    try {
      text = await readFile(this.path, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return undefined;
      throw new ConfigFileError(`无法读取配置文件 ${this.path}，请检查文件权限。`, this.path);
    }
    if (POSIX) await tightenPermissions(this.path);
    text = text.replace(/^﻿/, '');
    try {
      const raw = JSON.parse(text);
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new SyntaxError('not an object');
      return raw;
    } catch (error) {
      // Never echo the parser message: newer engines quote file content, which may contain the key.
      throw new ConfigFileError(`配置文件 ${this.path} 格式有误${describePosition(text, error)}。请检查英文引号、逗号和大括号是否成对。`, this.path);
    }
  }

  /** Validated settings without the key. Missing file: legacy settings.json or defaults. */
  async read() {
    const raw = await this.readRaw() ?? await this.#legacySettings();
    try { return validateConfig(raw); } catch (error) { throw new ConfigFileError(`配置文件 ${this.path} 中的设置有误：${error.message}`, this.path); }
  }

  /** Older files gain new fields (with this system's default folders) so users can see and edit them. */
  addMissingFields() {
    return this.#serial(async () => {
      const raw = await this.readRaw().catch(() => undefined);
      if (!raw || !needsUpgrade(raw)) return;
      // Models added since the file was written are switched on; models the user turned off stay off.
      const known = Array.isArray(raw.knownModels) ? raw.knownModels : LEGACY_KNOWN_MODELS;
      const added = ALL_MODEL_IDS.filter(id => !known.includes(id));
      const imageIds = Object.values(MODEL_IDS);
      const upgraded = { ...raw };
      for (const [key, value] of Object.entries(OLD_DEFAULT_WAITS)) if (raw[key] === value) upgraded[key] = DEFAULT_CONFIG[key];
      if (Array.isArray(raw.enabledModels)) upgraded.enabledModels = [...raw.enabledModels, ...added.filter(id => imageIds.includes(id) && !raw.enabledModels.includes(id))];
      if (Array.isArray(raw.enabledVideoModels)) upgraded.enabledVideoModels = [...raw.enabledVideoModels, ...added.filter(id => !imageIds.includes(id) && !raw.enabledVideoModels.includes(id))];
      let config;
      try { config = validateConfig(upgraded); } catch { return; }
      await this.#write(config, typeof raw.apiKey === 'string' ? raw.apiKey : '');
    });
  }

  /** Non-throwing status for the settings and setup tools. */
  async inspect() {
    const exists = await fileExists(this.path);
    try { return { exists, config: await this.read() }; } catch (error) { return { exists, error: error.message }; }
  }

  /** Key from config.json, or undefined when empty or the file is missing. */
  async readApiKey() {
    const raw = await this.readRaw();
    return normalizeKey(raw?.apiKey, `${this.path} 中的 apiKey`);
  }

  /** Creates config.json with every setting filled in and an empty apiKey. Never overwrites. */
  ensure() {
    return this.#serial(async () => {
      if (await fileExists(this.path)) return { created: false, migrated: false };
      const legacy = await this.#legacySettings();
      let config;
      try { config = validateConfig(legacy); } catch { config = validateConfig(); }
      try { await this.#write(config, '', 'wx'); } catch (error) { if (error.code === 'EEXIST') return { created: false, migrated: false }; throw error; }
      return { created: true, migrated: Object.keys(legacy).length > 0 };
    });
  }

  update(patch) {
    return this.#serial(async () => {
      const allowed = ['defaultModel', 'enabledModels', 'showImages', 'imagesToAI', 'saveToFolder', 'developerMode', 'preferForAllImages'];
      if (!patch || typeof patch !== 'object' || Array.isArray(patch) || Object.keys(patch).some(key => !allowed.includes(key))) throw new Error('设置只接受默认模型、启用模型、图片显示、图片发给 AI、永久保存开关、Dev Mode 和默认图片工具偏好。文件夹路径请在配置文件中修改。');
      const raw = await this.readRaw();
      const config = validateConfig({ ...await this.read(), ...patch });
      await this.#write(config, typeof raw?.apiKey === 'string' ? raw.apiKey : '');
      return config;
    });
  }

  /** Used by scripts/setup-key.js: stores the key, keeping all other settings. */
  setApiKey(value) {
    return this.#serial(async () => {
      const key = normalizeKey(value, 'API Key');
      if (!key) throw new Error('API Key 不能为空');
      const raw = await this.readRaw();
      await this.#write(await this.read(), key);
      return { created: !raw };
    });
  }

  async #legacySettings() {
    try {
      const legacy = JSON.parse(await readFile(join(this.directory, LEGACY_SETTINGS_FILE), 'utf8'));
      const picked = {};
      for (const key of ['defaultModel', 'enabledModels', 'showImages', 'saveToFolder', 'developerMode', 'preferForAllImages']) if (legacy?.[key] !== undefined) picked[key] = legacy[key];
      return picked;
    } catch { return {}; }
  }

  async #write(config, apiKey, flag) {
    const folders = defaultFolders();
    const document = {
      _说明: CONFIG_NOTES,
      apiKey,
      defaultModel: config.defaultModel,
      enabledModels: config.enabledModels,
      availableModels: MODEL_SUMMARIES,
      // Full names for what Claude tells the user ("可选模型：GPT Image 2.5 Flare（OIM25FE）…"); tools still take the codes.
      modelNames: MODEL_DISPLAY_NAMES,
      defaultVideoModel: config.defaultVideoModel,
      enabledVideoModels: config.enabledVideoModels,
      availableVideoModels: VIDEO_MODEL_SUMMARIES,
      videoWaitSeconds: config.videoWaitSeconds,
      showImages: config.showImages,
      imagesToAI: config.imagesToAI,
      saveToFolder: config.saveToFolder,
      saveFolder: config.saveFolder || folders.saveFolder,
      tempFolder: config.tempFolder || folders.tempFolder,
      developerMode: config.developerMode,
      preferForAllImages: config.preferForAllImages,
      authorizationMethod: config.authorizationMethod,
      baseUrl: config.baseUrl,
      endpoints: config.endpoints,
      requestTimeoutSeconds: config.requestTimeoutSeconds,
      knownModels: ALL_MODEL_IDS,
    };
    const content = JSON.stringify(document, null, 2) + '\n';
    if (flag === 'wx') {
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      await writeFile(this.path, content, { mode: 0o600, flag: 'wx' });
    } else {
      await writePrivateFile(this.path, content);
    }
  }

  #serial(task) {
    const operation = this.queue.then(task);
    this.queue = operation.catch(() => {});
    return operation;
  }
}

export async function writePrivateFile(path, content) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temp = `${path}.${randomUUID()}.tmp`;
  try { await writeFile(temp, content, { mode: 0o600, flag: 'wx' }); await rename(temp, path); }
  finally { await unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
}

/**
 * Finds the API key. Order: ONETHINGAI_API_KEY, ONETHINGAI_API_KEY_FILE,
 * apiKey in config.json, then the older api-key file. Returns { value, source }.
 */
export async function resolveApiKey({ env = process.env, directory = dataDirectory(env), store = new SettingsStore(directory) } = {}) {
  if (env.ONETHINGAI_API_KEY) return { value: normalizeKey(env.ONETHINGAI_API_KEY, 'ONETHINGAI_API_KEY'), source: 'environment' };
  if (env.ONETHINGAI_API_KEY_FILE) {
    const value = await readKeyFile(env.ONETHINGAI_API_KEY_FILE);
    if (value) return { value, source: 'keyFileEnvironment' };
  }
  const fromConfig = await store.readApiKey();
  if (fromConfig) return { value: fromConfig, source: 'configFile' };
  const legacy = await readKeyFile(join(directory, LEGACY_KEY_FILE));
  if (legacy) return { value: legacy, source: 'legacyKeyFile' };
  return { value: undefined, source: undefined };
}

export async function readApiKey(options) {
  return (await resolveApiKey(options)).value;
}

async function readKeyFile(path) {
  try {
    const info = await stat(path);
    if (POSIX && (info.mode & 0o077)) throw new Error('密钥文件权限过宽，请设置为仅当前用户可读写 (chmod 600)。');
    return normalizeKey(await readFile(path, 'utf8'), '密钥文件');
  } catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
}

function normalizeKey(value, name) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new Error(`${name} 必须写在英文引号中`);
  const key = value.trim().replace(/^Bearer\s+/i, '').trim();
  if (!key) return undefined;
  if (/[\s"']/.test(key)) throw new Error(`${name} 中含有空格、换行或引号，请只粘贴密钥本身。`);
  return key;
}

async function fileExists(path) {
  try { await stat(path); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}

// A file saved by a text editor may come back group/world-readable; it holds the key.
async function tightenPermissions(path) {
  try { const info = await stat(path); if (info.mode & 0o077) await chmod(path, 0o600); } catch { /* best effort */ }
}

function describePosition(text, error) {
  const message = String(error?.message ?? '');
  const lineColumn = message.match(/line (\d+) column (\d+)/);
  if (lineColumn) return `（第 ${lineColumn[1]} 行第 ${lineColumn[2]} 列附近）`;
  const position = message.match(/position (\d+)/);
  if (!position) return '';
  const before = text.slice(0, Number(position[1]));
  const line = before.split('\n').length;
  return `（第 ${line} 行第 ${before.length - before.lastIndexOf('\n')} 列附近）`;
}

export { DEFAULT_CONFIG };
