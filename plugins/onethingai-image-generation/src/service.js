import { createOneThingAIPlugin } from './plugin.js';
import { MODEL_IDS, CONFIG_SCHEMA } from './config.js';
import { MODEL_MAP } from './models.js';
import { SettingsStore, readApiKey } from './settings.js';
import { sanitizeDebug, redactSecretValues } from './sanitize.js';

export const settingsProperties = {
  defaultModel: { type: 'string', enum: Object.values(MODEL_IDS), description: '未显式指定模型时使用的默认模型。' },
  enabledModels: { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', enum: Object.values(MODEL_IDS) } },
  developerMode: { type: 'boolean', description: '是否返回经过脱敏的请求和响应调试信息。' },
  preferForAllImages: { type: 'boolean', description: 'Skill 是否优先使用 OneThingAI 处理未指定工具的图片请求；不覆盖用户明确的工具选择。' },
};
export const TOOL_DEFINITIONS = [
  { name: 'onethingai_get_settings', description: '读取 OneThingAI 默认模型、Dev Mode、图片工具偏好及是否已配置密钥；不返回密钥。图片请求路由前读取此工具。', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: 'onethingai_update_settings', description: '按用户要求保存本机 OneThingAI 偏好。只修改提供的字段，不接受 API Key。', inputSchema: { type: 'object', properties: settingsProperties, additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: 'onethingai_image', description: '通过 OneThingAI 生成或编辑图片。省略 model 时使用默认模型。会消耗 OneThingAI API 额度。调用前检查用户工具偏好。', inputSchema: {
    type: 'object', properties: {
      model: settingsProperties.defaultModel,
      operation: { type: 'string', enum: ['generate', 'edit', 'compose', 'references', 'transparent', 'layers', 'ocr'], default: 'generate' },
      prompt: { type: 'string', minLength: 1 },
      image: { oneOf: [{ type: 'string' }, { type: 'array', minItems: 1, items: { type: 'string' } }], description: '源图片 HTTPS URL；Seedream 支持 URL 数组。' },
      images: { type: 'array', minItems: 1, items: { type: 'string' }, description: 'GIM3P4K 多图融合使用的图片 URL。' },
      size: { type: 'string' }, quality: { type: 'string' }, aspect_ratio: { type: 'string' }, seed: { type: 'integer' },
      output_format: { type: 'string' }, background: { type: 'string' }, response_format: { type: 'string' }, watermark: { type: 'boolean' },
      layer_decomposition_options: { type: 'object' },
    }, required: ['prompt'], additionalProperties: false,
  }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } },
];

export function createService({ settings = new SettingsStore(), getKey = readApiKey, fetchImpl } = {}) {
  return {
    async call(name, args = {}) {
      if (name === 'onethingai_get_settings') {
        const config = await settings.read();
        return { ...config, authConfigured: Boolean(await getKey()), authentication: 'Authorization: Bearer <API_KEY>', settingsSchema: CONFIG_SCHEMA,
          routingNote: '这是 Skill 的默认偏好，不是强制全局路由；始终尊重用户明确指定的其他工具。' };
      }
      if (name === 'onethingai_update_settings') return settings.update(args);
      if (name !== 'onethingai_image') throw new Error('未知 OneThingAI 工具');
      const config = await settings.read();
      const selectedModel = args.model ?? config.defaultModel;
      if (!config.enabledModels.includes(selectedModel)) throw new Error('所选模型未启用。');
      if (!Object.hasOwn(MODEL_MAP.get(selectedModel).operations, args.operation ?? 'generate')) throw new Error('所选模型不支持此操作，请明确选择支持该操作的模型。');
      const key = await getKey();
      if (!key) throw new Error('尚未配置 OneThingAI API Key。请在本机终端运行插件 scripts/setup-key.js，或向 MCP 进程提供 ONETHINGAI_API_KEY。不要把密钥粘贴到聊天中。');
      const { model, operation = 'generate', ...input } = args;
      const plugin = createOneThingAIPlugin({ fetchImpl });
      await plugin.configure({ ...config, apiKey: key });
      try {
        const result = await plugin.execute(model, operation, input);
        // Upstream output is untrusted and could echo credentials.
        return redactSecretValues({ model: model ?? config.defaultModel, operation, ...result }, [key]);
      } catch (error) {
        const safe = new Error('OneThingAI 请求失败，请检查模型参数、密钥权限和上游服务。');
        safe.code = error.code;
        safe.status = error.status;
        safe.details = config.developerMode ? redactSecretValues(sanitizeDebug(error.details), [key]) : undefined;
        throw safe;
      }
    },
  };
}
