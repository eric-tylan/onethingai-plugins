import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SettingsStore } from '../src/settings.js';
import { createService } from '../src/service.js';
import { loadImageInput } from '../src/image-input.js';

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(394127, 3)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
async function temp(t) { const d = await mkdtemp(join(tmpdir(), 'onethingai-input-')); t.after(() => rm(d, { recursive: true, force: true })); return d; }
const ok = (body) => ({ ok: true, status: 200, url: '', headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(body) });

async function service(t, fetchImpl, edits = {}) {
  const directory = await temp(t);
  const settings = new SettingsStore(directory);
  await settings.ensure();
  const raw = JSON.parse(await readFile(settings.path, 'utf8'));
  await writeFile(settings.path, JSON.stringify({ ...raw, apiKey: 'k', tempFolder: join(directory, 'temp'), saveFolder: join(directory, 'saved'), ...edits }));
  return { directory, service: createService({ settings, fetchImpl }) };
}

test('edit with a local file path uploads the image bytes as a multipart file', async t => {
  const sent = [];
  const { directory, service: s } = await service(t, async (url, init) => { sent.push({ url, init }); return ok({ data: [{ b64_json: PNG.toString('base64') }] }); }, { developerMode: true });
  const photo = join(directory, 'original photo.jpeg');
  await writeFile(photo, JPEG);
  const prompt = 'Add exactly one small watermark reading AI GENERATED in the bottom-right corner.';
  const content = await s.respond('onethingai_image', { operation: 'edit', prompt, size: '1024x1024', quality: 'auto', image: photo });
  assert.equal(sent[0].url, 'https://api-model.onethingai.com/v2/openai/images/edits');
  const form = sent[0].init.body;
  const file = form.get('image');
  assert.equal(typeof file, 'object');
  assert.equal(file.type, 'image/jpeg');
  assert.equal(file.name, 'original photo.jpg');
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), JPEG);
  assert.equal(form.get('prompt'), prompt);
  assert.equal(form.get('size'), '1024x1024');
  assert.equal(form.get('quality'), 'auto');
  const log = content.at(-1).text;
  assert.match(log, /"mediaType": "image\/jpeg"/);
  assert.match(log, /"bytes": 394131/);
  assert.match(log, /"content": "\[image bytes omitted\]"/);
  assert.match(log, /"quality": "auto"/);
  assert.ok(log.includes(prompt), 'prompt is printed intact (short test key is not redacted inside words)');
});

test('file:// links, https links and data URLs also become uploaded files', async t => {
  const sent = [];
  const fetchImpl = async (url, init) => {
    if (url === 'https://cdn.example.com/in.png') return { ok: true, status: 200, url, headers: new Headers({ 'content-type': 'image/png' }), arrayBuffer: async () => PNG.buffer.slice(PNG.byteOffset, PNG.byteOffset + PNG.length) };
    sent.push(init.body); return ok({ data: [] });
  };
  const { directory, service: s } = await service(t, fetchImpl, { showImages: false });
  const path = join(directory, 'a.png');
  await writeFile(path, PNG);
  for (const image of [pathToFileURL(path).href, 'https://cdn.example.com/in.png', `data:image/png;base64,${PNG.toString('base64')}`]) {
    await s.respond('onethingai_image', { operation: 'edit', prompt: 'x', image });
  }
  for (const form of sent) {
    const file = form.get('image');
    assert.equal(file.type, 'image/png');
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), PNG);
  }
});

test('GIM3P4K compose uploads several local files in order', async t => {
  const sent = [];
  const { directory, service: s } = await service(t, async (url, init) => { sent.push(init.body); return ok({ data: [] }); }, { showImages: false });
  const a = join(directory, 'a.png'); const b = join(directory, 'b.jpg');
  await writeFile(a, PNG); await writeFile(b, JPEG);
  await s.respond('onethingai_image', { model: 'GIM3P4K', operation: 'compose', prompt: 'merge', images: [a, b] });
  const files = sent[0].getAll('image[]');
  assert.deepEqual(files.map(f => f.type), ['image/png', 'image/jpeg']);
});

test('Seedream image: https links and data URLs pass through; local files become data URLs; string or array', async t => {
  const sent = [];
  const { directory, service: s } = await service(t, async (url, init) => { sent.push(JSON.parse(init.body)); return ok({ data: [] }); }, { showImages: false, developerMode: true });
  const local = join(directory, 'ref.jpeg');
  await writeFile(local, JPEG);
  const dataUrl = `data:image/png;base64,${PNG.toString('base64')}`;
  const content = await s.respond('onethingai_image', { model: 'doubao-seedream-5-5-261028', operation: 'references', prompt: 'x', image: ['https://cdn.example.com/r1.png', dataUrl, local] });
  assert.deepEqual(sent[0].image, ['https://cdn.example.com/r1.png', dataUrl, `data:image/jpeg;base64,${JPEG.toString('base64')}`]);
  await s.respond('onethingai_image', { model: 'doubao-seedream-5-5-261028', operation: 'references', prompt: 'x', image: local });
  assert.equal(sent[1].image, `data:image/jpeg;base64,${JPEG.toString('base64')}`);
  const log = content.at(-1).text;
  assert.equal(log.includes(PNG.toString('base64')), false, 'image data is never printed');
  assert.match(log, /"mediaType": "image\/jpeg"/);
  assert.match(log, /"bytes": 394131/);
  assert.match(log, /https:\/\/cdn\.example\.com\/r1\.png/);
});

test('Seedream rules from the API spec are checked before sending', async t => {
  let calls = 0;
  const { directory, service: s } = await service(t, async () => { calls++; return ok({ data: [] }); }, { showImages: false });
  const gif = join(directory, 'anim.gif');
  await writeFile(gif, Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(16)]));
  const seed = (args) => s.respond('onethingai_image', { model: 'doubao-seedream-5-5-261028', ...args });
  const eleven = Array.from({ length: 11 }, (_, i) => `https://cdn.example.com/${i}.png`);
  const cases = [
    [{ operation: 'references', prompt: 'x', image: eleven }, /最多支持 10 张/],
    [{ operation: 'layers', image: ['https://cdn.example.com/a.png', 'https://cdn.example.com/b.png'] }, /只能有一张/],
    [{ operation: 'layers', image: gif }, /PNG 或 JPEG/],
    [{ operation: 'layers', image: 'https://cdn.example.com/a.png', background: 'auto' }, /不能设置 background/],
    [{ operation: 'generate', prompt: 'x', background: 'transparent', output_format: 'jpeg' }, /需要 output_format 为 png/],
    [{ operation: 'generate', prompt: 'x', output_format: 'webp' }, /png 或 jpeg/],
    [{ operation: 'layers', image: 'https://cdn.example.com/a.png', layer_decomposition_options: { max_images: 1 } }, /2 到 100/],
    [{ operation: 'generate', prompt: 'x', safety_identifier: 'u'.repeat(65) }, /64/],
    [{ operation: 'generate', prompt: 'x', optimize_prompt_options: { mode: 'fast' } }, /standard/],
    [{ operation: 'references', prompt: 'x', image: 'http://insecure.example.com/a.png' }, /https/],
    [{ operation: 'generate' }, /prompt/],
  ];
  for (const [args, message] of cases) await assert.rejects(seed(args), error => message.test(error.message), JSON.stringify(args).slice(0, 80));
  assert.equal(calls, 0);
});

test('Seedream layer decomposition: prompt optional, options and new fields sent', async t => {
  const sent = [];
  const { service: s } = await service(t, async (url, init) => { sent.push(JSON.parse(init.body)); return ok({ data: [] }); }, { showImages: false });
  await s.respond('onethingai_image', { model: 'doubao-seedream-5-5-261028', operation: 'ocr', image: 'https://cdn.example.com/a.png', size: 'auto', layer_decomposition_options: { max_images: 12 } });
  assert.deepEqual(sent[0], { model: 'doubao-seedream-5-5-261028', image: 'https://cdn.example.com/a.png', size: 'auto', layer_decomposition: true, layer_decomposition_options: { max_images: 12, text_recognition: true } });
  await s.respond('onethingai_image', { model: 'doubao-seedream-5-5-261028', prompt: 'a cat', optimize_prompt_options: {}, safety_identifier: 'user-hash-1' });
  assert.deepEqual(sent[1].optimize_prompt_options, { mode: 'standard' });
  assert.equal(sent[1].safety_identifier, 'user-hash-1');
});

test('OIM25FE edit uploads several images in order as image[] parts (image array or images)', async t => {
  const sent = [];
  const { directory, service: s } = await service(t, async (url, init) => { sent.push({ url, form: init.body }); return ok({ data: [] }); }, { showImages: false, developerMode: true });
  const a = join(directory, 'a.png'); const b = join(directory, 'b.jpg');
  await writeFile(a, PNG); await writeFile(b, JPEG);
  const content = await s.respond('onethingai_image', { operation: 'edit', prompt: 'combine', image: [a, b] });
  await s.respond('onethingai_image', { operation: 'edit', prompt: 'combine', images: [a, b] });
  for (const { url, form } of sent) {
    assert.equal(url, 'https://api-model.onethingai.com/v2/openai/images/edits');
    assert.equal(form.get('model'), 'OIM25FE');
    assert.deepEqual(form.getAll('image[]').map(f => f.type), ['image/png', 'image/jpeg']);
    assert.equal(form.get('image'), null);
  }
  const log = content.at(-1).text;
  assert.match(log, /"image\[\]": \[/);
  assert.equal((log.match(/\[image bytes omitted\]/g) || []).length, 2);
});

test('GIM3P4K edit also accepts several images', async t => {
  const sent = [];
  const { directory, service: s } = await service(t, async (url, init) => { sent.push(init.body); return ok({ data: [] }); }, { showImages: false });
  const a = join(directory, 'a.png');
  await writeFile(a, PNG);
  await s.respond('onethingai_image', { model: 'GIM3P4K', operation: 'edit', prompt: 'x', image: [a, a, a] });
  assert.equal(sent[0].getAll('image[]').length, 3);
});

test('bad inputs fail clearly before any request is sent', async t => {
  let called = false;
  const { directory, service: s } = await service(t, async () => { called = true; return ok({ data: [] }); });
  const text = join(directory, 'notes.txt');
  await writeFile(text, 'secret notes, not an image');
  const cases = [[text, /不是支持的图片格式/], [join(directory, 'missing.png'), /找不到图片文件/], ['relative/a.png', /完整路径/], ['http://insecure.example.com/a.png', /https/]];
  for (const [image, message] of cases) {
    await assert.rejects(s.respond('onethingai_image', { operation: 'edit', prompt: 'x', image }), error => message.test(error.message));
  }
  assert.equal(called, false);
});

test('~ paths are expanded', async t => {
  const directory = await temp(t);
  await writeFile(join(directory, 'x.png'), PNG);
  const loaded = await loadImageInput('~/x.png', { home: directory });
  assert.equal(loaded.contentType, 'image/png');
  assert.equal(loaded.size, PNG.length);
});

test('new image models: OIM family and Gemini family send their own model ID', async t => {
  const sent = [];
  const { service: s } = await service(t, async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return ok({ data: [] }); }, { showImages: false });
  for (const model of ['OIM25SBT', 'OIM2', 'GIM3P', 'GIM31F4K', 'GIM31F2K', 'gemini-3.1-flash-image']) await s.respond('onethingai_image', { model, prompt: 'cat' });
  assert.deepEqual(sent.map(c => c.body.model), ['OIM25SBT', 'OIM2', 'GIM3P', 'GIM31F4K', 'GIM31F2K', 'gemini-3.1-flash-image']);
  assert.ok(sent.every(c => c.url === 'https://api-model.onethingai.com/v2/openai/images/generations'));
});
