import { CONFIG_SCHEMA, resolveEndpoints, validateConfig } from './config.js';
import { CredentialManager, MemoryCredentialStore } from './credentials.js';
import { HttpExecutor } from './http.js';
import { MODEL_MAP } from './models.js';
import { getToolDefinitions } from './tools.js';

export function createOneThingAIPlugin({ credentialStore = new MemoryCredentialStore(), sdk, fetchImpl } = {}) {
  let config = validateConfig();
  const credentials = new CredentialManager(credentialStore);
  const http = new HttpExecutor({ sdk, fetchImpl });

  return {
    id: 'onethingai-image-generation',
    name: CONFIG_SCHEMA.title,
    description: CONFIG_SCHEMA.description,
    configSchema: CONFIG_SCHEMA,
    getConfig: () => ({ ...config, enabledModels: [...config.enabledModels], endpoints: { ...config.endpoints } }),
    async configure(nextConfig = {}) {
      const updated = validateConfig({ ...config, ...nextConfig });
      if (nextConfig.apiKey !== undefined) await credentials.setApiKey(nextConfig.apiKey);
      config = updated;
      return this.getConfig();
    },
    getModels: () => config.enabledModels.map((id) => MODEL_MAP.get(id)).filter(Boolean).map((adapter) => ({ id: adapter.id, displayName: adapter.displayName, description: adapter.description, operations: adapter.operations })),
    getTools: () => getToolDefinitions(config.enabledModels, MODEL_MAP),
    async register(registry) {
      if (registry?.registerPlugin) await registry.registerPlugin(this);
      if (registry?.registerTool) for (const tool of this.getTools()) await registry.registerTool(tool, (input) => this.execute(tool.model, tool.operation, input));
      return this;
    },
    async execute(modelId, operation, input = {}, { signal } = {}) {
      modelId ??= config.defaultModel;
      if (!config.enabledModels.includes(modelId)) throw new Error(`模型未启用: ${modelId}`);
      const adapter = MODEL_MAP.get(modelId);
      if (!adapter) throw new Error(`不支持的模型: ${modelId}`);
      const request = adapter.buildRequest(operation, input, resolveEndpoints(config));
      const apiKey = await credentials.getApiKey();
      return http.request(request, { apiKey, developerMode: true, timeoutMs: config.requestTimeoutSeconds * 1000, parse: request.parse, signal });
    },
  };
}
