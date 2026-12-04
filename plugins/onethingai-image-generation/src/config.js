export const MODEL_IDS = Object.freeze({
  OIM25FE: 'OIM25FE',
  GIM3P4K: 'GIM3P4K',
  SEEDREAM_55: 'doubao-seedream-5-5-261028',
});

export const DEFAULT_CONFIG = Object.freeze({
  authorizationMethod: 'bearer',
  sdk: null,
  enabledModels: [MODEL_IDS.OIM25FE, MODEL_IDS.GIM3P4K, MODEL_IDS.SEEDREAM_55],
  developerMode: false,
});

const ALL_MODELS = new Set(Object.values(MODEL_IDS));

export function validateConfig(input = {}) {
  const config = {
    ...DEFAULT_CONFIG,
    ...input,
    enabledModels: Array.isArray(input.enabledModels) ? [...input.enabledModels] : [...DEFAULT_CONFIG.enabledModels],
  };
  if (config.authorizationMethod !== 'bearer') {
    throw new Error('当前仅支持 Bearer Token 授权方式');
  }
  if (!config.enabledModels.every((model) => ALL_MODELS.has(model))) {
    throw new Error('包含不受支持的模型');
  }
  config.enabledModels = [...new Set(config.enabledModels)];
  config.developerMode = Boolean(config.developerMode);
  return config;
}

export const CONFIG_SCHEMA = Object.freeze({
  title: 'OneThingAI 图像生成',
  description: '集成 OneThingAI 提供的多种图像生成模型，支持文本生成图像、图像编辑、多参考图生成、透明背景、图层拆分及文字识别等功能。',
  fields: [
    { key: 'authorizationMethod', label: '授权方式', type: 'select', options: [{ value: 'bearer', label: 'Bearer Token' }] },
    { key: 'apiKey', label: 'API 密钥', type: 'secret', description: 'OneThingAI API 密钥将通过宿主凭据存储安全保存。' },
    { key: 'sdk', label: 'SDK 配置', type: 'object', description: '使用宿主应用已注册的 SDK 或 HTTP 执行器。' },
    { key: 'enabledModels', label: '模型选择', type: 'checkbox-group' },
    { key: 'developerMode', label: '开发者模式', type: 'boolean', description: '显示经过脱敏的请求和响应详情。' },
  ],
});
