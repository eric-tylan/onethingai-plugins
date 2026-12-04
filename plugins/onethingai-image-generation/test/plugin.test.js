import test from 'node:test';
import assert from 'node:assert/strict';
import { createOneThingAIPlugin, MemoryCredentialStore, sanitizeDebug } from '../src/index.js';

function response(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(body) };
}

test('configuration and enabled-model tool registration are independent', async () => {
  const store = new MemoryCredentialStore();
  const plugin = createOneThingAIPlugin({ credentialStore: store, fetchImpl: async () => response({ data: [] }) });
  await plugin.configure({ apiKey: 'secret-key', enabledModels: ['OIM25FE'], developerMode: true });
  assert.equal(plugin.getModels().length, 1);
  assert.ok(plugin.getTools().every((tool) => tool.model === 'OIM25FE'));
  await assert.rejects(() => plugin.execute('GIM3P4K', 'generate', { prompt: 'x' }), /模型未启用/);
});

test('OIM25FE generation uses JSON endpoint and never exposes credential in debug', async () => {
  let captured;
  const plugin = createOneThingAIPlugin({
    credentialStore: new MemoryCredentialStore(),
    fetchImpl: async (url, init) => { captured = { url, init }; return response({ data: [{ url: 'https://example.com/a.png' }] }); },
  });
  await plugin.configure({ apiKey: 'secret-key', enabledModels: ['OIM25FE'], developerMode: true });
  const result = await plugin.execute('OIM25FE', 'generate', { prompt: 'a cat', size: '1024x1024' });
  assert.equal(captured.url, 'https://api-model.onethingai.com/v2/openai/images/generations');
  assert.equal(captured.init.headers.Authorization, 'Bearer secret-key');
  assert.deepEqual(JSON.parse(captured.init.body), { model: 'OIM25FE', prompt: 'a cat', size: '1024x1024' });
  assert.equal(result.result.images[0].url, 'https://example.com/a.png');
  assert.equal(result.debug.request.headers.Authorization, '[REDACTED]');
});

test('GIM3P4K compose preserves repeated image[] multipart fields', async () => {
  let captured;
  const plugin = createOneThingAIPlugin({ credentialStore: new MemoryCredentialStore(), fetchImpl: async (url, init) => { captured = { url, init }; return response({ data: [{ url: 'https://example.com/a.png' }] }); } });
  await plugin.configure({ apiKey: 'key', enabledModels: ['GIM3P4K'], defaultModel: 'GIM3P4K' });
  await plugin.execute('GIM3P4K', 'compose', { images: ['https://example.com/1.png', 'https://example.com/2.png'], prompt: '融合' });
  assert.equal(captured.url, 'https://api-model.onethingai.com/v2/openai/images/edits');
  assert.equal(captured.init.body.getAll('image[]').length, 2);
  assert.equal(captured.init.body.get('image'), null);
});

test('Seedream layer OCR keeps operation-specific response metadata', async () => {
  let sent;
  const plugin = createOneThingAIPlugin({ credentialStore: new MemoryCredentialStore(), fetchImpl: async (url, init) => { sent = JSON.parse(init.body); return response({ model: sent.model, data: [{ url: 'https://example.com/layer.png', z_index: 1, text_recognition: { text: '标题' } }] }); } });
  await plugin.configure({ apiKey: 'key', enabledModels: ['doubao-seedream-5-5-261028'], defaultModel: 'doubao-seedream-5-5-261028' });
  const result = await plugin.execute('doubao-seedream-5-5-261028', 'ocr', { image: 'https://example.com/source.png', prompt: '拆分' });
  assert.equal(sent.layer_decomposition, true);
  assert.equal(sent.layer_decomposition_options.text_recognition, true);
  assert.equal(result.result.images[0].zIndex, 1);
  assert.equal(result.result.images[0].textRecognition.text, '标题');
});

test('debug sanitization redacts nested secrets and omits large/base64 values without mutating input', () => {
  const original = { Authorization: 'Bearer secret', nested: { apiKey: 'secret', b64_json: 'abc' }, data: 'x'.repeat(5000) };
  const sanitized = sanitizeDebug(original, { maxStringLength: 100 });
  assert.equal(original.nested.apiKey, 'secret');
  assert.equal(sanitized.Authorization, '[REDACTED]');
  assert.equal(sanitized.nested.apiKey, '[REDACTED]');
  assert.match(sanitized.nested.b64_json, /OMITTED/);
  assert.match(sanitized.data, /OMITTED/);
});
