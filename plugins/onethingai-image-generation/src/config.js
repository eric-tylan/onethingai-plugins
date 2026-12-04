export const MODEL_IDS = Object.freeze({
  OIM25FE: 'OIM25FE',
  GIM3P4K: 'GIM3P4K',
  SEEDREAM_55: 'doubao-seedream-5-5-261028',
});

export const DEFAULT_CONFIG = Object.freeze({
  authorizationMethod: 'bearer',
  defaultModel: MODEL_IDS.OIM25FE,
  preferForAllImages: false,
  enabledModels: [MODEL_IDS.OIM25FE, MODEL_IDS.GIM3P4K, MODEL_IDS.SEEDREAM_55],
  developerMode: false,
});

const ALL_MODELS = new Set(Object.values(MODEL_IDS));

export function validateConfig(input = {}) {
  const config = {};
  for (const key of Object.keys(DEFAULT_CONFIG)) config[key] = input[key] ?? DEFAULT_CONFIG[key];
  if (config.authorizationMethod !== 'bearer') throw new Error('当前仅支持 Bearer Token 授权方式');
  if (!Array.isArray(config.enabledModels) || !config.enabledModels.length || !config.enabledModels.every((model) => ALL_MODELS.has(model))) {
    throw new Error('至少启用一个有效模型');
  }
  config.enabledModels = [...new Set(config.enabledModels)];
  if (!config.enabledModels.includes(config.defaultModel)) throw new Error('默认模型必须是已启用的模型');
  for (const key of ['developerMode', 'preferForAllImages']) {
    if (typeof config[key] !== 'boolean') throw new Error(`${key} 必须为布尔值`);
  }
  return config;
}

export const CONFIG_SCHEMA = Object.freeze({
  title: 'OneThingAI 图像生成',
  description: '集成 OneThingAI 提供的多种图像生成模型，支持文本生成图像、图像编辑、多参考图生成、透明背景、图层拆分及文字识别等功能。',
  fields: [
    { key: 'authorizationMethod', label: '授权方式', type: 'select', options: [{ value: 'bearer', label: 'Bearer Token' }] },
    { key: 'apiKey', label: 'API 密钥', type: 'secret', description: '通过运行环境或本机私有密钥文件提供，不进入普通设置或聊天参数。' },
    { key: 'defaultModel', label: '默认模型', type: 'select', options: Object.values(MODEL_IDS).map(value => ({ value, label: value })) },
    { key: 'preferForAllImages', label: '默认使用 OneThingAI 处理图片请求', type: 'boolean', description: 'Skill 优先使用本插件；尊重用户明确指定的其他工具。' },
    { key: 'enabledModels', label: '模型选择', type: 'checkbox-group' },
    { key: 'developerMode', label: '开发者模式', type: 'boolean', description: '显示经过脱敏的请求和响应详情。' },
  ],
});
