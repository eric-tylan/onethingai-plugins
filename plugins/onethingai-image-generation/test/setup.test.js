import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SettingsStore, resolveApiKey } from '../src/settings.js';
import { createService } from '../src/service.js';

const POSIX = process.platform !== 'win32';
async function temp(t) { const directory = await mkdtemp(join(tmpdir(), 'onethingai-setup-')); t.after(() => rm(directory, { recursive: true, force: true })); return directory; }
function response(body, status = 200) { return { ok: status === 200, status, headers: new Headers(), text: async () => JSON.stringify(body) }; }
function setup(directory, extra = {}) {
  const opened = [];
  const settings = new SettingsStore(directory);
  const service = createService({ settings, openFile: async (path) => { opened.push(path); return true; }, ...extra });
  return { settings, service, opened, path: join(directory, 'config.json') };
}
async function pasteKey(path, key) {
  const raw = JSON.parse(await readFile(path, 'utf8'));
  raw.apiKey = key;
  await writeFile(path, JSON.stringify(raw, null, 2));
}

test('first run: settings report setup needed, setup creates a complete config and opens it', async t => {
  const directory = await temp(t);
  const { service, opened, path } = setup(directory);
  const before = await service.call('onethingai_get_settings');
  assert.equal(before.setupRequired, true);
  assert.equal(before.configFileExists, false);
  assert.match(before.nextSteps, /onethingai_setup/);

  const result = await service.call('onethingai_setup', {});
  assert.equal(result.created, true);
  assert.equal(result.openedInEditor, true);
  assert.deepEqual(opened, [path]);
  assert.equal(result.configPath, path);
  assert.match(result.nextSteps, /apiKey/);

  const file = JSON.parse(await readFile(path, 'utf8'));
  assert.equal(file.apiKey, '');
  assert.equal(file.developerMode, false);
  assert.equal(file.defaultModel, 'OIM25FE');
  assert.deepEqual(file.enabledModels, ['OIM25FE', 'OIM25SBT', 'OIM2', 'GIM3P4K', 'GIM3P', 'GIM31F4K', 'GIM31F2K', 'gemini-3.1-flash-image', 'doubao-seedream-5-5-261028']);
  assert.equal(file.baseUrl, 'https://api-model.onethingai.com');
  assert.deepEqual(Object.keys(file.endpoints), ['imageGenerations', 'imageEdits', 'seedreamGenerations', 'videoTasks', 'minimaxVideo', 'minimaxVideoQuery', 'wanVideo', 'wanTasks']);
  assert.ok(Object.keys(file.availableModels).length === 9);
  assert.ok(Array.isArray(file._说明));
  if (POSIX) assert.equal((await stat(path)).mode & 0o777, 0o600);
});

test('setup never overwrites an existing file and opens it again when asked to configure', async t => {
  const directory = await temp(t);
  const { service, opened, path } = setup(directory);
  await service.call('onethingai_setup', {});
  await pasteKey(path, 'user-pasted-key');
  const again = await service.call('onethingai_setup', {});
  assert.equal(again.created, false);
  assert.equal(again.setupRequired, false);
  assert.equal(opened.length, 2);
  assert.equal(again.openedInEditor, true);
  assert.match(again.nextSteps, /已在文本编辑器中打开配置文件/);
  assert.match(again.nextSteps, /saveToFolder/);
  const quiet = await service.call('onethingai_setup', { openFile: false });
  assert.equal(quiet.openedInEditor, false);
  assert.equal(opened.length, 2);
  assert.equal(JSON.parse(await readFile(path, 'utf8')).apiKey, 'user-pasted-key');
  assert.equal(JSON.stringify(again).includes('user-pasted-key'), false);
});

test('key pasted into the file is used, never returned, and kept by chat settings changes', async t => {
  const directory = await temp(t);
  const requests = [];
  const { service, path } = setup(directory, { fetchImpl: async (url, init) => { requests.push({ url, init }); return response({ data: [{ url: 'https://example.com/r.png' }] }); } });
  await service.call('onethingai_setup', { openFile: false });
  await pasteKey(path, '  Bearer user-pasted-key  ');
  const settings = await service.call('onethingai_get_settings');
  assert.equal(settings.setupRequired, false);
  assert.equal(settings.authConfigured, true);
  assert.match(settings.authSource, /config\.json/);
  assert.equal(JSON.stringify(settings).includes('user-pasted-key'), false);

  await service.call('onethingai_update_settings', { defaultModel: 'GIM3P4K' });
  assert.equal(JSON.parse(await readFile(path, 'utf8')).apiKey, '  Bearer user-pasted-key  ');
  const image = await service.call('onethingai_image', { prompt: 'cat' });
  assert.equal(image.model, 'GIM3P4K');
  assert.equal(requests[0].init.headers.Authorization, 'Bearer user-pasted-key');
  assert.equal(JSON.stringify(image).includes('user-pasted-key'), false);
});

test('API address, endpoints and timeout come from the config file', async t => {
  const directory = await temp(t);
  const urls = [];
  const { service, path } = setup(directory, { fetchImpl: async (url) => { urls.push(url); return response({ data: [] }); } });
  await service.call('onethingai_setup', { openFile: false });
  const raw = JSON.parse(await readFile(path, 'utf8'));
  Object.assign(raw, { apiKey: 'k', baseUrl: 'https://proxy.example.com/onething/', requestTimeoutSeconds: 30 });
  raw.endpoints.imageEdits = 'https://edits.example.com/v1/edits';
  await writeFile(path, JSON.stringify(raw));
  await service.call('onethingai_image', { prompt: 'cat' });
  await service.call('onethingai_image', { prompt: 'x', operation: 'edit', image: `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]).toString('base64')}` });
  await service.call('onethingai_image', { prompt: 'x', model: 'doubao-seedream-5-5-261028' });
  assert.deepEqual(urls, [
    'https://proxy.example.com/onething/v2/openai/images/generations',
    'https://edits.example.com/v1/edits',
    'https://proxy.example.com/onething/api/v3/images/generations',
  ]);
  raw.baseUrl = 'http://insecure.example.com';
  await writeFile(path, JSON.stringify(raw));
  const broken = await service.call('onethingai_get_settings');
  assert.equal(broken.setupRequired, true);
  assert.match(broken.configError, /https/);
  await assert.rejects(service.call('onethingai_image', { prompt: 'cat' }), /https/);
});

test('developerMode defaults to false and can be switched on by editing the file', async t => {
  const directory = await temp(t);
  const { service, path } = setup(directory, { fetchImpl: async () => response({ data: [] }, 500) });
  await service.call('onethingai_setup', { openFile: false });
  await pasteKey(path, 'k');
  await assert.rejects(service.call('onethingai_image', { prompt: 'cat' }), error => error.details?.request?.headers?.Authorization === '[REDACTED]');
  const raw = JSON.parse(await readFile(path, 'utf8'));
  raw.developerMode = true;
  await writeFile(path, JSON.stringify(raw));
  assert.equal((await service.call('onethingai_get_settings')).developerMode, true);
  await assert.rejects(service.call('onethingai_image', { prompt: 'cat' }), error => error.details?.request?.headers?.Authorization === '[REDACTED]');
});

test('a broken file is reported with a line number, without leaking the key, and is not overwritten', async t => {
  const directory = await temp(t);
  const { service, path } = setup(directory);
  await service.call('onethingai_setup', { openFile: false });
  const brokenText = '{\n  "apiKey": "secret-in-broken-file",\n  "developerMode": true,\n}\n';
  await writeFile(path, brokenText);
  const settings = await service.call('onethingai_get_settings');
  assert.equal(settings.setupRequired, true);
  assert.match(settings.configError, /第 \d+ 行/);
  assert.equal(JSON.stringify(settings).includes('secret-in-broken-file'), false);
  await assert.rejects(service.call('onethingai_update_settings', { developerMode: false }));
  const rerun = await service.call('onethingai_setup', { openFile: false });
  assert.equal(rerun.created, false);
  assert.equal(await readFile(path, 'utf8'), brokenText);
  await writeFile(path, '{ "enabledModels": ["nope"] }');
  assert.match((await service.call('onethingai_get_settings')).configError, /nope/);
});

test('old settings.json is carried over; old api-key file and environment still work', async t => {
  const directory = await temp(t);
  await writeFile(join(directory, 'settings.json'), JSON.stringify({ defaultModel: 'GIM3P4K', developerMode: true }));
  const { service, settings, path } = setup(directory);
  const result = await service.call('onethingai_setup', { openFile: false });
  assert.equal(result.migratedFromOldSettings, true);
  const file = JSON.parse(await readFile(path, 'utf8'));
  assert.equal(file.defaultModel, 'GIM3P4K');
  assert.equal(file.developerMode, true);

  await writeFile(join(directory, 'api-key'), 'legacy-key', { mode: 0o600 });
  assert.deepEqual(await resolveApiKey({ env: {}, directory, store: settings }), { value: 'legacy-key', source: 'legacyKeyFile' });
  await pasteKey(path, 'config-key');
  assert.equal((await resolveApiKey({ env: {}, directory, store: settings })).value, 'config-key');
  assert.equal((await resolveApiKey({ env: { ONETHINGAI_API_KEY: 'env-key' }, directory, store: settings })).value, 'env-key');
});

test('Windows BOM is accepted and a loosened file is locked back down', async t => {
  const directory = await temp(t);
  const { service, path } = setup(directory);
  await service.call('onethingai_setup', { openFile: false });
  const raw = JSON.parse(await readFile(path, 'utf8'));
  raw.apiKey = 'bom-key';
  await writeFile(path, '﻿' + JSON.stringify(raw));
  if (POSIX) await chmod(path, 0o644);
  assert.equal((await service.call('onethingai_get_settings')).authConfigured, true);
  if (POSIX) assert.equal((await stat(path)).mode & 0o777, 0o600);
});

test('a key with spaces inside is rejected with a plain message', async t => {
  const directory = await temp(t);
  const { service, path } = setup(directory);
  await service.call('onethingai_setup', { openFile: false });
  await pasteKey(path, 'abc def');
  const settings = await service.call('onethingai_get_settings');
  assert.equal(settings.authConfigured, false);
  assert.match(settings.configError, /空格/);
});
