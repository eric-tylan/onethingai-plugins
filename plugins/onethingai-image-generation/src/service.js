import { createOneThingAIPlugin } from './plugin.js';
import { MODEL_IDS, CONFIG_SCHEMA, resolveEndpoints } from './config.js';
import { MODEL_MAP, SEEDREAM_MAX_IMAGE_BYTES } from './models.js';
import { SettingsStore, resolveApiKey } from './settings.js';
import { openInEditor } from './editor.js';
import { sanitizeDebug, redactSecretValues } from './sanitize.js';
import { presentImageResult, presentError } from './present.js';
import { join } from 'node:path';
import { loadImageInput } from './image-input.js';

export const settingsProperties = {
  defaultModel: { type: 'string', enum: Object.values(MODEL_IDS), description: '未显式指定模型时使用的默认模型。' },
  enabledModels: { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', enum: Object.values(MODEL_IDS) } },
  showImages: { type: 'boolean', description: '是否把生成的图片直接显示在桌面应用中。默认 true。' },
  saveToFolder: { type: 'boolean', description: '是否把图片永久保存到 saveFolder。默认 false（只临时存放用于显示，24 小时后自动删除）。' },
  developerMode: { type: 'boolean', description: '是否在每次调用后打印完整的请求/响应头和请求/响应体（密钥隐藏、图片数据省略）。默认 false。' },
  preferForAllImages: { type: 'boolean', description: 'Skill 是否优先使用 OneThingAI 处理未指定工具的图片请求；不覆盖用户明确的工具选择。' },
};
export const TOOL_DEFINITIONS = [
  { name: 'onethingai_setup', description: '首次使用，或用户要求设置/配置/修改 OneThingAI 设置时调用。若本机配置文件 config.json 不存在则创建（已预填 API 地址、接口、默认模型、可选模型、文件夹，developerMode 与 saveToFolder 为 false，apiKey 留空），并用文本编辑器打开它，让用户自己粘贴 API Key 或修改任何设置。已设置完成时也会打开文件。不会覆盖已有文件，不接受也不返回密钥。', inputSchema: { type: 'object', properties: { openFile: { type: 'boolean', default: true, description: '是否在本机文本编辑器中打开配置文件。' } }, additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: 'onethingai_get_settings', description: '读取 OneThingAI 默认模型、Dev Mode、图片工具偏好、配置文件位置及是否已配置密钥；不返回密钥。setupRequired 为 true 时先调用 onethingai_setup。图片请求路由前读取此工具。', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: 'onethingai_update_settings', description: '按用户要求保存本机 OneThingAI 偏好到 config.json。只修改提供的字段，保留文件中的密钥，不接受 API Key。', inputSchema: { type: 'object', properties: settingsProperties, additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: 'onethingai_image', description: '通过 OneThingAI 生成或编辑图片。省略 model 时使用默认模型。会消耗 OneThingAI API 额度。调用前检查用户工具偏好。', inputSchema: {
    type: 'object', properties: {
      model: settingsProperties.defaultModel,
      operation: { type: 'string', enum: ['generate', 'edit', 'compose', 'references', 'transparent', 'layers', 'ocr'], default: 'generate' },
      prompt: { type: 'string', minLength: 1 },
      image: { oneOf: [{ type: 'string' }, { type: 'array', minItems: 1, items: { type: 'string' } }], description: '要编辑或参考的图片，可传一张或多张（数组）。可用本机图片文件的完整路径（用户附加的图片、之前结果的 savedTo/tempFile）、file://、https:// 链接或 data:image/...;base64。OIM25FE、GIM3P4K：插件读取图片并作为文件上传（每张最大 25 MB）。Seedream：https 链接和 data URL 原样发送，本机文件转换为 data URL（最多 10 张，每张最大 30 MB；图层拆分只能一张 PNG 或 JPEG）。' },
      images: { type: 'array', minItems: 1, items: { type: 'string' }, description: 'OIM25FE、GIM3P4K 的多张图片，按顺序排列（也可直接给 image 传数组）；每项格式同 image。Seedream 不使用此字段。' },
      size: { type: 'string' }, quality: { type: 'string' }, aspect_ratio: { type: 'string' }, seed: { type: 'integer' },
      output_format: { type: 'string' }, background: { type: 'string' }, response_format: { type: 'string' }, watermark: { type: 'boolean' },
      layer_decomposition_options: { type: 'object', description: 'Seedream 图层拆分选项：max_images（2-100，默认 30，含底图）、text_recognition（OCR）。' },
      optimize_prompt_options: { type: 'object', description: 'Seedream 提示词优化：{ "mode": "standard" }。' },
      safety_identifier: { type: 'string', maxLength: 64, description: 'Seedream：终端用户固定且唯一的英文标识（可用哈希值）。' },
    }, required: ['prompt'], additionalProperties: false,
  }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } },
];

const KEY_SOURCES = {
  environment: '环境变量 ONETHINGAI_API_KEY',
  keyFileEnvironment: '环境变量 ONETHINGAI_API_KEY_FILE 指向的文件',
  configFile: '配置文件 config.json 的 apiKey',
  legacyKeyFile: '旧版密钥文件 api-key',
};

export function createService({ settings = new SettingsStore(), getKey, fetchImpl, openFile = openInEditor } = {}) {
  const findKey = async () => {
    const found = getKey ? await getKey() : await resolveApiKey({ directory: settings.directory, store: settings });
    return typeof found === 'string' || found === undefined ? { value: found, source: found ? 'custom' : undefined } : found;
  };

  async function status() {
    await settings.addMissingFields?.().catch(() => {});
    const { exists, config, error } = await settings.inspect();
    let auth = {};
    let keyError;
    try { auth = await findKey(); } catch (e) { keyError = e.message; }
    const configError = error ?? keyError;
    const authConfigured = Boolean(auth.value);
    return { exists, config, configError, authConfigured, authSource: auth.source, setupRequired: Boolean(configError) || !authConfigured };
  }

  function nextSteps({ exists, configError, authConfigured, opened }) {
    const path = settings.path;
    if (configError) return `配置文件需要修正：${configError} 请用文本编辑器打开 ${path} 改正后保存。`;
    if (authConfigured) return [
      opened ? `已在文本编辑器中打开配置文件：${path}` : `配置文件位置：${path}（可用记事本或 TextEdit 打开）`,
      '所有设置都在这个文件里（默认模型、可选模型、showImages、saveToFolder、saveFolder、tempFolder、developerMode、接口地址等），每项含义见文件开头的 _说明。改完保存即可，下次使用自动生效，无需重启。',
      '也可以直接在对话里说要改什么（例如“开启开发者模式”“永久保存图片”），我来替你改。',
    ].join('\n');
    return [
      opened ? `已在文本编辑器中打开配置文件：${path}` : `请用文本编辑器（如记事本或 TextEdit）打开配置文件：${path}`,
      '找到 "apiKey": ""，把你的 OneThingAI API Key 粘贴到两个英文引号之间，然后保存。',
      '不要把密钥发到聊天里。其他设置已预先填好；developerMode 默认 false，需要时可改为 true。',
      exists ? '' : '（文件刚刚创建。）',
      '保存后告诉我“好了”，我会检查配置是否生效。',
    ].filter(Boolean).join('\n');
  }

  // Edit endpoints need an uploaded file, so paths and links become image bytes here.
  async function prepareImages(input, modelId) {
    // Seedream takes https links and data URLs as they are; local files are read and sent as data URLs.
    if (modelId === MODEL_IDS.SEEDREAM_55) {
      if (input.images !== undefined) throw new Error('Seedream 请用 image 传图片（可传数组），不使用 images。');
      if (input.image === undefined) return input;
      const passThrough = (value) => typeof value === 'string' && /^(https:\/\/|data:image\/)/i.test(value.trim());
      const convert = (value) => passThrough(value) ? value : loadImageInput(value, { fetchImpl, maxBytes: SEEDREAM_MAX_IMAGE_BYTES });
      return { ...input, image: Array.isArray(input.image) ? await Promise.all(input.image.map(convert)) : await convert(input.image) };
    }
    // OIM and GIM models upload image bytes; image and images together form the ordered list.
    const sources = [input.image, input.images].flatMap(value => value === undefined ? [] : Array.isArray(value) ? value : [value]);
    const { image, images, ...rest } = input;
    if (!sources.length) return rest;
    const loaded = await Promise.all(sources.map(value => loadImageInput(value, { fetchImpl })));
    return loaded.length === 1 ? { ...rest, image: loaded[0] } : { ...rest, images: loaded };
  }

  async function runImage(args) {
    await settings.addMissingFields?.().catch(() => {});
    const config = await settings.read();
    const selectedModel = args.model ?? config.defaultModel;
    if (!config.enabledModels.includes(selectedModel)) throw new Error('所选模型未启用。');
    if (!Object.hasOwn(MODEL_MAP.get(selectedModel).operations, args.operation ?? 'generate')) throw new Error('所选模型不支持此操作，请明确选择支持该操作的模型。');
    const { value: key } = await findKey();
    if (!key) throw new Error(`尚未配置 OneThingAI API Key。请先调用 onethingai_setup，然后由用户把 API Key 粘贴到 ${settings.path} 的 apiKey 中。不要把密钥粘贴到聊天中。`);
    const { model, operation = 'generate', ...rawInput } = args;
    const input = await prepareImages(rawInput, selectedModel);
    const plugin = createOneThingAIPlugin({ fetchImpl });
    await plugin.configure({ ...config, apiKey: key });
    try {
      const result = await plugin.execute(model, operation, input);
      // Upstream output is untrusted and could echo credentials.
      return { config, output: redactSecretValues({ model: model ?? config.defaultModel, operation, ...result }, [key]) };
    } catch (error) {
      // Input problems found before sending carry no code; their message is already plain and safe.
      if (!error.code) throw new Error(redactSecretValues(error.message, [key]));
      const safe = new Error('OneThingAI 请求失败，请检查模型参数、密钥权限和上游服务。');
      safe.code = error.code;
      safe.status = error.status;
      safe.details = config.developerMode ? redactSecretValues(sanitizeDebug(error.details, { maxStringLength: 200000 }), [key]) : undefined;
      throw safe;
    }
  }

  return {
    /** MCP content for a tool call: images shown inline, dev-mode log appended. */
    async respond(name, args = {}) {
      try {
        if (name !== 'onethingai_image') return [{ type: 'text', text: JSON.stringify(await this.call(name, args)) }];
        const { config, output } = await runImage(args);
        return await presentImageResult(output, { showImages: config.showImages, developerMode: config.developerMode, saveToFolder: config.saveToFolder, saveFolder: config.saveFolder, tempFolder: config.tempFolder, logDirectory: join(settings.directory, 'logs'), fetchImpl });
      } catch (error) {
        const failure = new Error(error.message); Object.assign(failure, { code: error.code, status: error.status, details: error.details });
        failure.content = await presentError(error, { logDirectory: join(settings.directory, 'logs') });
        throw failure;
      }
    },
    async call(name, args = {}) {
      if (name === 'onethingai_setup') {
        const { created, migrated } = await settings.ensure();
        const state = await status();
        let opened = false;
        if (args.openFile !== false) opened = await openFile(settings.path).catch(() => false);
        return {
          configPath: settings.path, created, migratedFromOldSettings: migrated, openedInEditor: opened,
          authConfigured: state.authConfigured, authSource: state.authSource && KEY_SOURCES[state.authSource],
          setupRequired: state.setupRequired, configError: state.configError,
          nextSteps: nextSteps({ ...state, exists: !created, opened }),
        };
      }
      if (name === 'onethingai_get_settings') {
        const state = await status();
        const base = {
          configPath: settings.path, configFileExists: state.exists, setupRequired: state.setupRequired,
          authConfigured: state.authConfigured, authSource: state.authSource && KEY_SOURCES[state.authSource],
          authentication: 'Authorization: Bearer <API_KEY>',
        };
        if (state.setupRequired) base.nextSteps = state.exists || state.configError ? nextSteps(state) : '尚未设置。请调用 onethingai_setup 创建配置文件，并引导用户把 API Key 粘贴进文件。';
        if (!state.config) return { ...base, configError: state.configError };
        return { ...state.config, ...base, configError: state.configError, resolvedEndpoints: resolveEndpoints(state.config), settingsSchema: CONFIG_SCHEMA,
          routingNote: '这是 Skill 的默认偏好，不是强制全局路由；始终尊重用户明确指定的其他工具。' };
      }
      if (name === 'onethingai_update_settings') return settings.update(args);
      if (name !== 'onethingai_image') throw new Error('未知 OneThingAI 工具');
      return (await runImage(args)).output;
    },
  };
}
