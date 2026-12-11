import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile, utimes, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultFolders } from '../src/folders.js';
import { cleanTempFolder } from '../src/present.js';
import { SettingsStore } from '../src/settings.js';
import { createService } from '../src/service.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]);
async function temp(t) { const d = await mkdtemp(join(tmpdir(), 'onethingai-folders-')); t.after(() => rm(d, { recursive: true, force: true })); return d; }
const api = () => ({ ok: true, status: 200, url: '', headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify({ data: [{ b64_json: PNG.toString('base64') }] }) });
const list = (dir) => readdir(dir).catch(() => []);

async function configured(t, edits = {}) {
  const directory = await temp(t);
  const settings = new SettingsStore(directory);
  await settings.ensure();
  const raw = JSON.parse(await readFile(settings.path, 'utf8'));
  const folders = { saveFolder: join(directory, 'saved'), tempFolder: join(directory, 'temp') };
  await writeFile(settings.path, JSON.stringify({ ...raw, apiKey: 'k', ...folders, ...edits }));
  return { settings, service: createService({ settings, fetchImpl: api }), ...folders };
}

test('default folders differ per operating system', () => {
  assert.deepEqual(defaultFolders({ platform: 'darwin', env: {}, home: '/Users/amy' }), {
    saveFolder: '/Users/amy/Pictures/OneThingAI', tempFolder: '/Users/amy/Library/Caches/OneThingAI/temp' });
  assert.deepEqual(defaultFolders({ platform: 'win32', env: { USERPROFILE: 'C:\\Users\\amy', LOCALAPPDATA: 'C:\\Users\\amy\\AppData\\Local' }, home: 'C:\\Users\\amy' }), {
    saveFolder: 'C:\\Users\\amy\\Pictures\\OneThingAI', tempFolder: 'C:\\Users\\amy\\AppData\\Local\\OneThingAI\\Temp' });
  assert.deepEqual(defaultFolders({ platform: 'linux', env: {}, home: '/home/amy' }), {
    saveFolder: '/home/amy/Pictures/OneThingAI', tempFolder: '/home/amy/.cache/onethingai/temp' });
  assert.deepEqual(defaultFolders({ platform: 'linux', env: { XDG_PICTURES_DIR: '/data/pics', XDG_CACHE_HOME: '/data/cache' }, home: '/home/amy' }), {
    saveFolder: '/data/pics/OneThingAI', tempFolder: '/data/cache/onethingai/temp' });
});

test('new config has saveToFolder false and this system\'s real default folders', async t => {
  const directory = await temp(t);
  const settings = new SettingsStore(directory);
  await settings.ensure();
  const file = JSON.parse(await readFile(settings.path, 'utf8'));
  assert.equal(file.saveToFolder, false);
  assert.deepEqual({ saveFolder: file.saveFolder, tempFolder: file.tempFolder }, defaultFolders());
});

test('saveToFolder false: image goes to the temp folder only, never the save folder', async t => {
  const { service, saveFolder, tempFolder } = await configured(t);
  const content = await service.respond('onethingai_image', { prompt: 'cat' });
  assert.deepEqual(await list(saveFolder), []);
  const files = await list(tempFolder);
  assert.equal(files.length, 1);
  const link = content[0].text.match(/\((file:\/\/[^)]+)\)/)[1];
  assert.equal(fileURLToPath(link), join(tempFolder, files[0]));
  assert.match(content[0].text, /24 小时后自动删除/);
  assert.ok(content[0].text.includes(`保存位置：${join(tempFolder, files[0])}`));
  assert.equal(JSON.parse(content[1].text).images[0].savedTo, undefined);
});

test('saveToFolder true: image is kept in the save folder and the reply says where', async t => {
  const { service, saveFolder, tempFolder } = await configured(t, { saveToFolder: true });
  const content = await service.respond('onethingai_image', { prompt: 'cat' });
  const files = await list(saveFolder);
  assert.equal(files.length, 1);
  assert.deepEqual(await list(tempFolder), []);
  assert.deepEqual(await readFile(join(saveFolder, files[0])), PNG);
  assert.ok(content[0].text.includes(join(saveFolder, files[0])));
  assert.equal(JSON.parse(content[1].text).images[0].savedTo, join(saveFolder, files[0]));
});

test('saveToFolder false and showImages false: nothing is written anywhere', async t => {
  const { service, saveFolder, tempFolder } = await configured(t, { showImages: false });
  await service.respond('onethingai_image', { prompt: 'cat' });
  assert.deepEqual(await list(saveFolder), []);
  assert.deepEqual(await list(tempFolder), []);
});

test('temp cleanup removes only this plugin\'s files older than 24 hours', async t => {
  const folder = join(await temp(t), 'temp');
  await mkdir(folder, { recursive: true });
  const old = join(folder, 'onethingai-20261201-101010-000-1.png');
  const fresh = join(folder, 'onethingai-20261204-101010-000-1.png');
  const foreign = join(folder, 'holiday.png');
  for (const path of [old, fresh, foreign]) await writeFile(path, PNG);
  const twoDaysAgo = new Date(Date.now() - 48 * 3600 * 1000);
  await utimes(old, twoDaysAgo, twoDaysAgo); await utimes(foreign, twoDaysAgo, twoDaysAgo);
  assert.equal(await cleanTempFolder(folder), 1);
  assert.deepEqual((await list(folder)).sort(), ['holiday.png', 'onethingai-20261204-101010-000-1.png']);
});

test('older config files gain the new fields; 0.4.1 imageDirectory becomes saveFolder; key kept', async t => {
  const directory = await temp(t);
  const settings = new SettingsStore(directory);
  await writeFile(settings.path, JSON.stringify({ apiKey: 'keep-me', defaultModel: 'GIM3P4K', imageDirectory: '/srv/my-images', showImages: true }));
  const status = await createService({ settings }).call('onethingai_get_settings');
  assert.equal(status.saveFolder, '/srv/my-images');
  const file = JSON.parse(await readFile(settings.path, 'utf8'));
  assert.equal(file.apiKey, 'keep-me');
  assert.equal(file.defaultModel, 'GIM3P4K');
  assert.equal(file.saveToFolder, false);
  assert.equal(file.saveFolder, '/srv/my-images');
  assert.equal(file.tempFolder, defaultFolders().tempFolder);
  assert.equal('imageDirectory' in file, false);
});

test('folders must be full paths or start with ~', async t => {
  const { service } = await configured(t, { saveFolder: 'pictures/here' });
  assert.match((await service.call('onethingai_get_settings')).configError, /saveFolder/);
  const windows = await configured(t, { saveFolder: 'D:\\Media\\OneThingAI', tempFolder: '~/tmp/onething' });
  assert.equal((await windows.service.call('onethingai_get_settings')).configError, undefined);
});
