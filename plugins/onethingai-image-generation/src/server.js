import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import Ajv from 'ajv';
import { createService, TOOL_DEFINITIONS } from './service.js';

const server = new Server({ name: 'onethingai', version: '0.3.1' }, { capabilities: { tools: {} }, instructions: 'Use onethingai_get_settings before routing an image request. If it reports setupRequired, or the user asks to set up OneThingAI, call onethingai_setup and guide the user to paste their API key into the apiKey field of the config file it reports. Never ask for API keys in chat or tool arguments.' });
const service = createService();
const ajv = new Ajv({ strict: false, allErrors: false });
const validators = new Map(TOOL_DEFINITIONS.map(tool => [tool.name, ajv.compile(tool.inputSchema)]));
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOL_DEFINITIONS }));
server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
  try {
    const validate = validators.get(params.name);
    if (!validate || !validate(params.arguments ?? {})) throw new Error('工具参数无效，请根据工具字段重试。');
    const result = await service.call(params.name, params.arguments ?? {});
    return { content: [{ type: 'text', text: JSON.stringify(result) }] };
  } catch (error) {
    return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: error.message, code: error.code, status: error.status, debug: error.details }) }] };
  }
});
server.connect(new StdioServerTransport()).catch(() => { console.error('OneThingAI MCP server failed to start.'); process.exitCode = 1; });
