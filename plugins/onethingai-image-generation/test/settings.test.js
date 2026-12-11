import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SettingsStore, writePrivateFile, readApiKey } from '../src/settings.js';
import { createService } from '../src/service.js';
import { createOneThingAIPlugin } from '../src/plugin.js';

async function temp(t) { const directory = await mkdtemp(join(tmpdir(), 'onethingai-test-')); t.after(() => rm(directory, { recursive: true, force: true })); return directory; }
function response(body, status = 200) { return { ok: status === 200, status, headers: new Headers(), text: async () => JSON.stringify(body) }; }

test('credentials never enter ordinary config and failed updates are atomic', async () => {
  const plugin = createOneThingAIPlugin();
  const config = await plugin.configure({ apiKey: 'private-test-key', defaultModel: 'GIM3P4K', developerMode: true });
  assert.equal(JSON.stringify(config).includes('private-test-key'), false);
  assert.equal('apiKey' in plugin.getConfig(), false);
  await assert.rejects(plugin.configure({ defaultModel: 'bad' }));
  assert.equal(plugin.getConfig().defaultModel, 'GIM3P4K');
  await assert.rejects(plugin.configure({ developerMode: 'false' }));
  assert.equal(plugin.getConfig().developerMode, true);
});

test('settings survive restart, preserve partial changes, and reject credential fields', async t => {
  const directory = await temp(t);
  const store = new SettingsStore(directory);
  assert.equal((await store.read()).preferForAllImages, true);
  await store.update({ defaultModel: 'GIM3P4K', developerMode: true, preferForAllImages: false });
  const restarted = new SettingsStore(directory);
  assert.equal((await restarted.read()).defaultModel, 'GIM3P4K');
  await restarted.update({ developerMode: false });
  assert.equal((await restarted.read()).preferForAllImages, false);
  await assert.rejects(store.update({ apiKey: 'private-test-key' }));
  await assert.rejects(store.update({ enabledModels: ['OIM25FE'] }));
  assert.equal((await store.read()).defaultModel, 'GIM3P4K');
  assert.equal((await readFile(join(directory, 'config.json'), 'utf8')).includes('private-test-key'), false);
  if (process.platform !== 'win32') assert.equal((await stat(join(directory, 'config.json'))).mode & 0o777, 0o600);
});

test('concurrent settings edits preserve independent preferences', async t => {
  const store = new SettingsStore(await temp(t));
  await Promise.all([store.update({ developerMode: true }), store.update({ preferForAllImages: false })]);
  assert.equal((await store.read()).developerMode, true);
  assert.equal((await store.read()).preferForAllImages, false);
});

test('default model, explicit override and bearer header work across all API endpoints', async t => {
  const settings = new SettingsStore(await temp(t));
  const requests = [];
  const service = createService({ settings, getKey: async () => 'private-test-key', fetchImpl: async (url, init) => { requests.push({ url, init }); return response({ data: [{ url: 'https://example.com/result.png' }] }); } });
  await service.call('onethingai_update_settings', { defaultModel: 'GIM3P4K' });
  const normal = await service.call('onethingai_image', { prompt: 'cat' });
  assert.equal(normal.model, 'GIM3P4K');
  // The exchange is always recorded (for the 24-hour call log), with the key hidden.
  assert.equal(normal.debug?.request?.headers?.Authorization, '[REDACTED]');
  assert.equal(JSON.parse(requests[0].init.body).model, 'GIM3P4K');
  await service.call('onethingai_image', { model: 'OIM25FE', operation: 'edit', image: `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]).toString('base64')}`, prompt: 'edit' });
  await service.call('onethingai_image', { model: 'doubao-seedream-5-5-261028', prompt: 'cat' });
  assert.deepEqual(requests.map(r => r.url), [
    'https://api-model.onethingai.com/v2/openai/images/generations',
    'https://api-model.onethingai.com/v2/openai/images/edits',
    'https://api-model.onethingai.com/api/v3/images/generations',
  ]);
  for (const { init } of requests) { assert.equal(init.headers.Authorization, 'Bearer private-test-key'); assert.equal(init.redirect, 'error'); }
  assert.equal((await settings.read()).defaultModel, 'GIM3P4K');
});

test('Dev Mode toggles debugging and redacts JSON, raw echoes and base64', async t => {
  const settings = new SettingsStore(await temp(t));
  const secret = 'test-sensitive-secret-12345';
  const service = createService({ settings, getKey: async () => secret, fetchImpl: async () => response({ apiKey: secret, arbitrary: secret, data: [{ b64_json: 'base64-test-content' }] }) });
  await settings.update({ developerMode: true });
  const result = await service.call('onethingai_image', { prompt: 'cat' });
  assert.equal(result.debug.request.headers.Authorization, '[REDACTED]');
  assert.equal(JSON.stringify(result).includes(secret), false);
  assert.equal(JSON.stringify(result.debug).includes('base64-test-content'), false);
  await settings.update({ developerMode: false });
  assert.equal((await service.call('onethingai_image', { prompt: 'cat' })).debug?.request?.headers?.Authorization, '[REDACTED]');
});

test('network/upstream error debugging never reveals the key', async t => {
  const settings = new SettingsStore(await temp(t));
  const secret = 'test-sensitive-secret-12345';
  await settings.update({ developerMode: true });
  for (const fetchImpl of [async () => { throw new Error(`echo ${secret}`); }, async () => response({ token: secret, message: secret }, 401)]) {
    const service = createService({ settings, getKey: async () => secret, fetchImpl });
    await assert.rejects(service.call('onethingai_image', { prompt: 'cat' }), error => {
      assert.equal(JSON.stringify({ message: error.message, details: error.details }).includes(secret), false); return true;
    });
  }
});

test('missing key makes no HTTP request; auth status does not expose key', async t => {
  const settings = new SettingsStore(await temp(t));
  let called = false;
  const service = createService({ settings, getKey: async () => undefined, fetchImpl: async () => { called = true; } });
  assert.equal((await service.call('onethingai_get_settings')).authConfigured, false);
  await assert.rejects(service.call('onethingai_image', { prompt: 'cat' }), /API Key/);
  assert.equal(called, false);
});

test('private key file and environment work without persisting a key in settings', async t => {
  const directory = await temp(t);
  const path = join(directory, 'api-key');
  assert.equal(await readApiKey({ env: {}, directory }), undefined);
  await writePrivateFile(path, 'local-test-key');
  assert.equal(await readApiKey({ env: {}, directory }), 'local-test-key');
  assert.equal(await readApiKey({ env: { ONETHINGAI_API_KEY: 'env-test-key' }, directory }), 'env-test-key');
  assert.equal(await readApiKey({ env: { ONETHINGAI_API_KEY: 'Bearer pasted-with-prefix' }, directory }), 'pasted-with-prefix');
  await assert.rejects(readApiKey({ env: { ONETHINGAI_API_KEY: 'two\nlines' }, directory }));
  if (process.platform !== 'win32') {
    await chmod(path, 0o644);
    await assert.rejects(readApiKey({ env: {}, directory }), /权限/);
  }
});
