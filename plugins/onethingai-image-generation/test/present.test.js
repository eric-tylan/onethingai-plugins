import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SettingsStore } from '../src/settings.js';
import { createService } from '../src/service.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(24, 2)]);
const KEY = 'present-test-secret-key';

async function setup(t, fileEdits = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'onethingai-present-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const settings = new SettingsStore(directory);
  await settings.ensure();
  const raw = JSON.parse(await readFile(settings.path, 'utf8'));
  await writeFile(settings.path, JSON.stringify({ ...raw, apiKey: KEY, tempFolder: join(directory, 'temp'), saveFolder: join(directory, 'saved'), ...fileEdits }));
  return settings;
}
function api(body, { status = 200, headers = { 'content-type': 'application/json', 'x-request-id': 'req-123', 'x-ratelimit-remaining-tokens': '999' } } = {}) {
  return { ok: status < 300, status, url: '', headers: new Headers(headers), text: async () => JSON.stringify(body) };
}
function file(bytes, type = 'image/png') {
  return { ok: true, status: 200, url: 'https://cdn.example.com/a.png', headers: new Headers({ 'content-type': type }), arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) };
}

test('by default results carry only file addresses; imagesToAI adds small images, never large ones', async t => {
  const settings = await setup(t);
  const big = Buffer.concat([PNG, Buffer.alloc(4 * 1024 * 1024)]);
  const fetchImpl = async () => api({ data: [{ b64_json: PNG.toString('base64') }, { b64_json: big.toString('base64') }] });
  const service = createService({ settings, fetchImpl });
  let content = await service.respond('onethingai_image', { prompt: 'cat' });
  assert.equal(content.some(block => block.type === 'image'), false);
  assert.match(content[0].text, /!\[OneThingAI 图片 1\]\(file:/);
  assert.match(content[0].text, /你看不到图片内容/);
  await settings.update({ imagesToAI: true });
  content = await service.respond('onethingai_image', { prompt: 'cat' });
  assert.equal(content.filter(block => block.type === 'image').length, 1);
});

test('with imagesToAI, images come from URLs and base64, without the key reaching the CDN', async t => {
  const settings = await setup(t);
  await settings.update({ imagesToAI: true });
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, auth: init?.headers?.Authorization });
    if (url.startsWith('https://api-model')) return api({ data: [{ url: 'https://cdn.example.com/a.png' }, { b64_json: JPEG.toString('base64') }] });
    return file(PNG);
  };
  const service = createService({ settings, fetchImpl });
  const content = await service.respond('onethingai_image', { prompt: 'cat' });
  const images = content.filter(block => block.type === 'image');
  assert.deepEqual(images.map(i => i.mimeType), ['image/png', 'image/jpeg']);
  assert.equal(images[0].data, PNG.toString('base64'));
  assert.equal(calls[1].url, 'https://cdn.example.com/a.png');
  assert.equal(calls[1].auth, undefined);
  const summary = JSON.parse(content[1].text);
  assert.equal(summary.imageCount, 2);
  assert.equal(summary.images[0].url, 'https://cdn.example.com/a.png');
  assert.equal(content[1].text.includes(JPEG.toString('base64')), false);
  // The user only sees images the reply embeds: files are saved and Markdown is handed to the model.
  const instructions = content[0].text;
  const links = [...instructions.matchAll(/!\[OneThingAI 图片 (\d)\]\((file:\/\/[^)]+)\)/g)];
  assert.equal(links.length, 2);
  assert.deepEqual(await readFile(fileURLToPath(links[0][2])), PNG);
  assert.deepEqual(await readFile(fileURLToPath(links[1][2])), JPEG);
  assert.match(links[1][2], /onethingai-\d{8}-\d{6}-\d{3}-2\.jpg$/);
  assert.equal(summary.images[0].tempFile, fileURLToPath(links[0][2]));
  assert.match(instructions, /不要声称/);
  assert.equal(content.some(block => block.type === 'text' && block.text.includes('开发者模式')), false);
});

test('showImages false gives links only; non-images and plain http are never embedded', async t => {
  const off = await setup(t, { showImages: false });
  let fetched = 0;
  const content = await createService({ settings: off, fetchImpl: async (url) => { fetched++; return api({ data: [{ url: 'https://cdn.example.com/a.png' }] }); } }).respond('onethingai_image', { prompt: 'cat' });
  assert.equal(content.some(b => b.type === 'image'), false);
  assert.equal(fetched, 1);
  assert.match(content[0].text, /showImages 已关闭/);

  const on = await setup(t);
  const fetchImpl = async (url) => url.startsWith('https://api-model')
    ? api({ data: [{ url: 'https://cdn.example.com/page.html' }, { url: 'http://insecure.example.com/a.png' }] })
    : file(Buffer.from('<html>not an image</html>'), 'text/html');
  const blocks = await createService({ settings: on, fetchImpl }).respond('onethingai_image', { prompt: 'cat' });
  assert.equal(blocks.some(b => b.type === 'image'), false);
  assert.match(blocks[0].text, /!\[OneThingAI 图片 1\]\(https:\/\/cdn\.example\.com\/page\.html\)/);
  assert.equal(blocks[0].text.includes('http://insecure'), false);
});

test('developer mode prints every request/response header and body after the result', async t => {
  const settings = await setup(t, { developerMode: true });
  const longPrompt = 'a detailed prompt '.repeat(400);
  const fetchImpl = async (url) => url.startsWith('https://api-model')
    ? api({ created: 1, data: [{ url: 'https://cdn.example.com/a.png', revised_prompt: 'r' }], usage: { total_tokens: 42 } })
    : file(PNG);
  const content = await createService({ settings, fetchImpl }).respond('onethingai_image', { prompt: longPrompt, size: '1024x1024' });
  const log = content.at(-1);
  assert.equal(log.type, 'text');
  for (const expected of ['POST https://api-model.onethingai.com/v2/openai/images/generations', 'Content-Type: application/json', 'Authorization: [REDACTED]',
    '"size": "1024x1024"', 'HTTP 200', 'x-request-id: req-123', 'x-ratelimit-remaining-tokens: 999', '"total_tokens": 42', '"revised_prompt": "r"', '耗时']) {
    assert.ok(log.text.includes(expected), `log should contain ${expected}`);
  }
  assert.ok(log.text.includes(longPrompt.trim()), 'long request body is printed in full');
  assert.equal(log.text.includes(KEY), false);
  assert.ok(content.findIndex(b => b.type === 'image') < content.length - 1, 'log comes after the images');
  const fileUrl = content[0].text.match(/日志文件：(file:\/\/\S+)/)[1];
  assert.equal((await readFile(fileURLToPath(fileUrl), 'utf8')).trim(), log.text.trim());
  assert.match(content[0].text, /开发者模式已开启/);
});

test('developer mode prints the exchange for failures too; off keeps only a 24-hour call log', async t => {
  const settings = await setup(t, { developerMode: true });
  const failing = async () => api({ error: { message: 'quota exceeded', echoed: KEY } }, { status: 429, headers: { 'retry-after': '30' } });
  const service = createService({ settings, fetchImpl: failing });
  await assert.rejects(service.respond('onethingai_image', { prompt: 'cat' }), error => {
    const text = error.content.map(b => b.text).join('\n');
    assert.match(text, /HTTP 429/); assert.match(text, /retry-after: 30/); assert.match(text, /quota exceeded/); assert.match(error.content[0].text, /开发者模式已开启/);
    assert.equal(text.includes(KEY), false);
    return true;
  });
  const network = createService({ settings, fetchImpl: async () => { throw new Error('connect ECONNREFUSED'); } });
  await assert.rejects(network.respond('onethingai_image', { prompt: 'cat' }), error => /网络错误/.test(error.content.at(-1).text) && /ECONNREFUSED/.test(error.content.at(-1).text));

  const quiet = await setup(t);
  await assert.rejects(createService({ settings: quiet, fetchImpl: failing }).respond('onethingai_image', { prompt: 'cat' }), error => error.content.length === 2 && /24 小时后自动删除/.test(error.content[0].text) && !/开发者模式已开启/.test(error.content[0].text));
});

test('config file has showImages true by default and it can be changed in chat', async t => {
  const settings = await setup(t);
  assert.equal(JSON.parse(await readFile(settings.path, 'utf8')).showImages, true);
  const service = createService({ settings });
  await service.call('onethingai_update_settings', { showImages: false });
  const file = JSON.parse(await readFile(settings.path, 'utf8'));
  assert.equal(file.showImages, false);
  assert.equal(file.apiKey, KEY);
});

test('developer logs older than seven days are pruned; other files stay', async () => {
  const { mkdtemp, writeFile, utimes, readdir } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { pruneLogs } = await import('../src/present.js');
  const dir = await mkdtemp(join(tmpdir(), 'onethingai-logs-'));
  for (const name of ['devlog-20261101-101010-001.txt', 'devlog-20261209-101010-001.txt', 'notes.txt']) await writeFile(join(dir, name), 'x');
  const old = new Date(Date.now() - 8 * 24 * 3600 * 1000);
  await utimes(join(dir, 'devlog-20261101-101010-001.txt'), old, old);
  await utimes(join(dir, 'notes.txt'), old, old);
  assert.equal(await pruneLogs(dir), 1);
  assert.deepEqual((await readdir(dir)).sort(), ['devlog-20261209-101010-001.txt', 'notes.txt']);
});

test('upstream brief: status, reason and request ID in one line', async () => {
  const { upstreamBrief } = await import('../src/http.js');
  assert.equal(upstreamBrief(200, { 'x-request-id': 'r1' }, { id: 'j', task: { status: 'succeeded' } }), 'HTTP 200 · 状态 succeeded · 请求 ID r1');
  assert.equal(upstreamBrief(400, {}, { error: { message: 'invalid params, ratio is required' } }), 'HTTP 400 · invalid params, ratio is required');
});

test('every host gets the absolute saved path last; Claude gets no local-file Markdown', async t => {
  const { setHostClient } = await import('../src/present.js');
  const settings = await setup(t);
  const service = createService({ settings, fetchImpl: async () => api({ data: [{ b64_json: PNG.toString('base64') }] }) });
  try {
    for (const host of ['claude-ai', 'codex-mcp-client', 'deepseek-harness', 'workbuddy']) {
      setHostClient(host);
      const content = await service.respond('onethingai_image', { prompt: 'cat' });
      const text = content[0].text;
      const lines = text.split('\n');
      const pathLine = lines.findIndex(line => line.startsWith('保存位置：/'));
      assert.ok(pathLine > 0, host);
      assert.ok(lines.slice(pathLine).every(line => !line.startsWith('- ')), `${host}: path instruction comes last`);
      if (host === 'claude-ai') {
        assert.equal(/!\[OneThingAI 图片/.test(text), false);
        assert.equal(content.filter(block => block.type === 'image').length, 1);
      } else assert.match(text, /!\[OneThingAI 图片 1\]/);
    }
  } finally { setHostClient(''); }
});
