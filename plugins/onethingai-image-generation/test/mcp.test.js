import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const entry = process.env.ONETHINGAI_TEST_SERVER || resolve('dist/server.cjs');
async function connect(directory) {
  const client = new Client({ name: 'onethingai-test', version: '1.0.0' });
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry], env: { ONETHINGAI_CONFIG_DIR: directory }, stderr: 'pipe' });
  await client.connect(transport);
  return client;
}
const result = value => JSON.parse(value.content[0].text);

test('packaged MCP starts, discovers tools, persists settings and rejects invalid/secret input', { timeout: 20000 }, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'onethingai-mcp-'));
  let client;
  try {
    client = await connect(directory);
    assert.deepEqual((await client.listTools()).tools.map(t => t.name), ['onethingai_setup', 'onethingai_get_settings', 'onethingai_update_settings', 'onethingai_image', 'onethingai_video', 'onethingai_video_status', 'onethingai_video_cancel']);
    assert.equal(result(await client.callTool({ name: 'onethingai_get_settings', arguments: {} })).authConfigured, false);
    const setup = result(await client.callTool({ name: 'onethingai_setup', arguments: { openFile: false } }));
    assert.equal(setup.created, true); assert.equal(setup.setupRequired, true);
    const updated = await client.callTool({ name: 'onethingai_update_settings', arguments: { defaultModel: 'GIM3P4K', developerMode: true, preferForAllImages: false } });
    assert.equal(result(updated).defaultModel, 'GIM3P4K');
    for (const args of [{ apiKey: 'not-a-real-key' }, { developerMode: 'true' }, { defaultModel: 'bad' }]) {
      assert.equal((await client.callTool({ name: 'onethingai_update_settings', arguments: args })).isError, true);
    }
    const missing = await client.callTool({ name: 'onethingai_image', arguments: { prompt: 'do not send request' } });
    assert.equal(missing.isError, true);
    assert.match(result(missing).error, /API Key/);
    await client.close(); client = await connect(directory);
    const restored = result(await client.callTool({ name: 'onethingai_get_settings', arguments: {} }));
    assert.equal(restored.defaultModel, 'GIM3P4K'); assert.equal(restored.preferForAllImages, false);
  } finally { if (client) await client.close(); await rm(directory, { recursive: true, force: true }); }
});
