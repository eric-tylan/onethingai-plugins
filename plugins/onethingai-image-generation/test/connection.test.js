// Connection problems: a response cut off mid-download, the user stopping a call, and Claude without a preview.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SettingsStore } from '../src/settings.js';
import { createService } from '../src/service.js';
import { HttpExecutor } from '../src/http.js';
import { formatDevLog, setHostClient, setPreviewMaker } from '../src/present.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]);
const KEY = 'connection-test-secret-key';

async function setup(t, fileEdits = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'onethingai-connection-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const settings = new SettingsStore(directory);
  await settings.ensure();
  const raw = JSON.parse(await readFile(settings.path, 'utf8'));
  await writeFile(settings.path, JSON.stringify({ ...raw, apiKey: KEY, tempFolder: join(directory, 'temp'), saveFolder: join(directory, 'saved'), ...fileEdits }));
  return settings;
}
function api(body) {
  return { ok: true, status: 200, url: '', headers: new Headers({ 'content-type': 'application/json', 'x-request-id': 'req-123' }), text: async () => JSON.stringify(body) };
}
// Headers arrive, then the body download dies the way Node's fetch reports it.
function cutOff() {
  return {
    ok: true, status: 200, url: '', headers: new Headers({ 'content-type': 'application/json', 'x-request-id': 'req-cut' }),
    text: async () => { throw new TypeError('terminated', { cause: Object.assign(new Error('other side closed'), { code: 'UND_ERR_SOCKET' }) }); },
  };
}
// A fetch that waits until its signal aborts.
function hanging(seen) {
  return (url, init) => new Promise((resolve, reject) => {
    seen.signal = init.signal;
    init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
  });
}

test('a body cut off mid-download keeps status, request ID and cause', async () => {
  const http = new HttpExecutor({ fetchImpl: async () => cutOff() });
  const error = await http.request({ url: 'https://api.example.com/x', method: 'POST', body: '{}' }, { apiKey: KEY, developerMode: true }).catch(e => e);
  assert.equal(error.code, 'NETWORK_ERROR');
  assert.equal(error.interrupted, true);
  assert.equal(error.status, 200);
  assert.match(error.brief, /HTTP 200 · 请求 ID req-cut · 下载结果时连接中断/);
  const log = formatDevLog(error.details);
  assert.match(log, /◀ 响应：HTTP 200/);
  assert.match(log, /x-request-id: req-cut/);
  assert.match(log, /下载响应时连接中断.*TypeError: terminated/);
  assert.match(log, /原因：UND_ERR_SOCKET: other side closed/);
  assert.equal(log.includes(KEY), false);
});

test('a request that never got headers is still a plain network error', async () => {
  const http = new HttpExecutor({ fetchImpl: async () => { throw new TypeError('fetch failed', { cause: Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }) }); } });
  const error = await http.request({ url: 'https://api.example.com/x', method: 'POST', body: '{}' }, { apiKey: KEY, developerMode: true }).catch(e => e);
  assert.equal(error.code, 'NETWORK_ERROR');
  assert.equal(error.interrupted, undefined);
  const log = formatDevLog(error.details);
  assert.match(log, /✖ 网络错误/);
  assert.match(log, /原因：ENOTFOUND: getaddrinfo ENOTFOUND/);
});

test('the image tool tells the model the result was cut off, not to retry', async t => {
  const settings = await setup(t);
  const service = createService({ settings, fetchImpl: async () => cutOff() });
  const error = await service.respond('onethingai_image', { prompt: 'cat' }).catch(e => e);
  const summary = JSON.parse(error.content.find(block => block.text?.startsWith('{')).text);
  assert.match(summary.error, /HTTP 200.*下载结果时连接中断.*不要自动重试/);
  assert.match(summary.upstream, /req-cut/);
});

test('Claude: stopping the tool call aborts the OneThingAI request', async t => {
  const settings = await setup(t);
  const seen = {};
  const service = createService({ settings, fetchImpl: hanging(seen) });
  const stop = new AbortController();
  setHostClient('claude-ai');
  try {
    const pending = service.respond('onethingai_image', { prompt: 'cat' }, { signal: stop.signal }).catch(e => e);
    await new Promise(resolve => setImmediate(resolve));
    while (!seen.signal) await new Promise(resolve => setTimeout(resolve, 5));
    stop.abort();
    const error = await pending;
    assert.equal(error.code, 'CANCELLED');
    assert.match(error.message, /已按用户要求取消/);
  } finally { setHostClient(''); }
});

test('without a host signal the request is unchanged (other hosts)', async t => {
  const settings = await setup(t);
  let init;
  const service = createService({ settings, fetchImpl: async (url, options) => { init = options; return api({ data: [{ b64_json: PNG.toString('base64') }] }); } });
  await service.respond('onethingai_image', { prompt: 'cat' });
  assert.ok(init.signal instanceof AbortSignal);
  assert.equal(init.signal.aborted, false);
});

test('Claude: a large image without a preview is not sent inline; other hosts unchanged', async t => {
  const settings = await setup(t);
  const big = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);
  const service = createService({ settings, fetchImpl: async () => api({ data: [{ b64_json: big.toString('base64') }] }) });
  setPreviewMaker(async () => undefined);
  try {
    setHostClient('claude-ai');
    let content = await service.respond('onethingai_image', { prompt: 'cat' });
    assert.equal(content.filter(block => block.type === 'image').length, 0);
    assert.match(content[0].text, /太大且无法生成预览/);
    assert.equal(/!\[OneThingAI 图片/.test(content[0].text), false);
    assert.match(content[0].text, /保存位置：\//);

    setHostClient('codex-mcp-client');
    content = await service.respond('onethingai_image', { prompt: 'cat' });
    assert.match(content[0].text, /!\[OneThingAI 图片 1\]/);
    assert.equal(/太大且无法生成预览/.test(content[0].text), false);
  } finally { setHostClient(''); setPreviewMaker(); }
});

test('Claude: a large image with a preview still shows the preview inline', async t => {
  const settings = await setup(t);
  const big = Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]);
  const preview = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 2)]);
  const service = createService({ settings, fetchImpl: async () => api({ data: [{ b64_json: big.toString('base64') }] }) });
  setPreviewMaker(async () => ({ bytes: preview, mimeType: 'image/jpeg' }));
  try {
    setHostClient('claude-ai');
    const content = await service.respond('onethingai_image', { prompt: 'cat' });
    const images = content.filter(block => block.type === 'image');
    assert.equal(images.length, 1);
    assert.equal(images[0].mimeType, 'image/jpeg');
  } finally { setHostClient(''); setPreviewMaker(); }
});
