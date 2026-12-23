import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { normalizeContentTask } from '../src/video.js';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SettingsStore } from '../src/settings.js';
import { createService, TOOL_DEFINITIONS } from '../src/service.js';
import { defaultFolders } from '../src/folders.js';

const KEY = 'video-test-secret-key';
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(64, 5)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24, 1)]);
const MP3 = Buffer.concat([Buffer.from('ID3'), Buffer.alloc(64, 2)]);
const TASKS = 'https://api-model.onethingai.com/api/v3/contents/generations/tasks';
const json = (body, status = 200) => ({ ok: status < 300, status, url: '', headers: new Headers({ 'content-type': 'application/json', 'x-request-id': 'r-1' }), text: async () => JSON.stringify(body) });
const file = (bytes, type) => ({ ok: true, status: 200, url: 'https://cdn.example.com/x', headers: new Headers({ 'content-type': type }), arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) });

async function setup(t, { statuses = [], edits = {}, createBody } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'onethingai-video-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const settings = new SettingsStore(directory);
  await settings.ensure();
  const raw = JSON.parse(await readFile(settings.path, 'utf8'));
  await writeFile(settings.path, JSON.stringify({ ...raw, apiKey: KEY, tempFolder: join(directory, 'temp'), saveFolder: join(directory, 'saved'), ...edits }));
  const calls = [];
  let time = 0;
  const queue = [...statuses];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body, auth: init.headers?.Authorization });
    if (url === TASKS && init.method === 'POST') return json(createBody ?? { code: 0, message: 'success', request_id: 'q', data: { id: 'cgt-up-1', job_id: 'job-1' } });
    if (url.startsWith(`${TASKS}/`) && init.method === 'DELETE') return json({ code: 0, message: 'success', data: {} });
    if (url.startsWith(`${TASKS}/`)) return json({ code: 0, message: 'success', data: queue.length > 1 ? queue.shift() : queue[0] });
    if (url === 'https://cdn.example.com/video.mp4') return file(MP4, 'video/mp4');
    if (url === 'https://cdn.example.com/last.png') return file(PNG, 'image/png');
    throw new Error(`unexpected ${url}`);
  };
  const service = createService({ settings, fetchImpl, sleep: async (ms) => { time += ms; }, clock: () => time, pollIntervalMs: 10000 });
  return { directory, service, calls, settings, elapsed: () => time };
}
const done = { job_id: 'job-1', status: 'succeeded', content: { video_url: 'https://cdn.example.com/video.mp4' }, duration: 5, resolution: '720p', ratio: '16:9' };

test('text-to-video: creates the task, waits, downloads the video and links it', async t => {
  const { service, calls, directory } = await setup(t, { statuses: [{ job_id: 'job-1', status: 'processing', progress: 0.3 }, { job_id: 'job-1', status: 'processing', progress: 0.8 }, done] });
  const content = await service.respond('onethingai_video', { prompt: '一只戴墨镜的猫在天台跳舞', resolution: '720p', ratio: '16:9', duration: 5, generate_audio: true });
  const create = calls.find(c => c.method === 'POST');
  assert.equal(create.url, TASKS);
  assert.equal(create.auth, `Bearer ${KEY}`);
  assert.deepEqual(JSON.parse(create.body), { model: 'doubao-seedance-2-0-fast-260128', content: [{ type: 'text', text: '一只戴墨镜的猫在天台跳舞' }], resolution: '720p', ratio: '16:9', duration: 5, generate_audio: true });
  assert.equal(calls.filter(c => c.url === `${TASKS}/job-1`).length, 3, 'status checked until finished, by job_id');
  const files = await readdir(join(directory, 'temp'));
  assert.equal(files.length, 1);
  assert.deepEqual(await readFile(join(directory, 'temp', files[0])), MP4);
  const instructions = content[0].text;
  const link = instructions.match(/\[▶ 打开视频（5 秒，720p，16:9）\]\((file:\/\/[^)]+\.mp4)\)/);
  assert.ok(link, instructions);
  assert.equal(fileURLToPath(link[1]), join(directory, 'temp', files[0]));
  assert.match(instructions, /\[下载视频\]\(https:\/\/cdn\.example\.com\/video\.mp4\)/);
  assert.equal(JSON.stringify(content).includes(KEY), false);
});

test('a task still running after the wait returns the task ID and how to continue; status tool finishes it without re-creating', async t => {
  const { service, calls, elapsed } = await setup(t, { statuses: [{ job_id: 'job-1', status: 'processing', progress: 0.42 }], edits: { videoWaitSeconds: 60 } });
  const first = await service.respond('onethingai_video', { prompt: 'x' });
  assert.match(first[0].text, /视频还在生成中（状态：生成中，进度约 42%）。任务 ID：job-1/);
  assert.match(first[0].text, /onethingai_video_status/);
  assert.match(first[0].text, /不要重新调用 onethingai_video/);
  assert.ok(elapsed() <= 60000, `waited ${elapsed()} ms`);
  assert.equal(calls.filter(c => c.method === 'POST').length, 1);

  const { service: later, calls: laterCalls } = await setup(t, { statuses: [done] });
  const second = await later.respond('onethingai_video_status', { task_id: 'job-1' });
  assert.match(second[0].text, /▶ 打开视频/);
  assert.equal(laterCalls.filter(c => c.method === 'POST').length, 0, 'status never creates a task');
});

test('wait_seconds 0 checks once and returns immediately', async t => {
  const { service, calls } = await setup(t, { statuses: [{ job_id: 'job-1', status: 'queued' }] });
  const content = await service.respond('onethingai_video_status', { task_id: 'job-1', wait_seconds: 0 });
  assert.equal(calls.length, 1);
  assert.match(content[0].text, /状态：排队中/);
});

test('first and last frame from local files are sent as data URLs with their roles', async t => {
  const { service, calls, directory } = await setup(t, { statuses: [done] });
  const first = join(directory, 'first.png');
  await writeFile(first, PNG);
  await service.respond('onethingai_video', { prompt: '从首帧过渡到尾帧', first_frame: first, last_frame: 'https://cdn.example.com/last-frame.png', ratio: 'adaptive' });
  const body = JSON.parse(calls.find(c => c.method === 'POST').body);
  assert.deepEqual(body.content.slice(1), [
    { type: 'image_url', image_url: { url: `data:image/png;base64,${PNG.toString('base64')}` }, role: 'first_frame' },
    { type: 'image_url', image_url: { url: 'https://cdn.example.com/last-frame.png' }, role: 'last_frame' },
  ]);
});

test('multimodal references: images, local audio and asset:// video, plus web search', async t => {
  const { service, calls, directory } = await setup(t, { statuses: [done], edits: { developerMode: true } });
  const audio = join(directory, 'music.mp3');
  await writeFile(audio, MP3);
  const content = await service.respond('onethingai_video', { prompt: '果茶广告', reference_images: ['asset://asset-1'], reference_videos: ['asset://asset-2'], reference_audios: [audio], web_search: true, safety_identifier: 'hashed-user' });
  const body = JSON.parse(calls.find(c => c.method === 'POST').body);
  assert.deepEqual(body.content.slice(1).map(c => [c.type, c.role]), [['image_url', 'reference_image'], ['video_url', 'reference_video'], ['audio_url', 'reference_audio']]);
  assert.equal(body.content[3].audio_url.url, `data:audio/mpeg;base64,${MP3.toString('base64')}`);
  assert.deepEqual(body.tools, [{ type: 'web_search' }]);
  assert.equal(body.safety_identifier, 'hashed-user');
  const log = content.at(-1).text;
  assert.match(log, /创建视频任务/);
  assert.match(log, /查询任务状态（第 1 次）/);
  assert.match(log, /"mediaType": "audio\/mpeg"/);
  assert.match(log, /\[media bytes omitted\]/);
  assert.equal(log.includes(MP3.toString('base64')), false);
  assert.equal(log.includes(KEY), false);
});

test('return_last_frame shows the last frame image; saveToFolder keeps the video', async t => {
  const { service, directory } = await setup(t, { statuses: [{ ...done, content: { ...done.content, last_frame_url: 'https://cdn.example.com/last.png' } }], edits: { saveToFolder: true, imagesToAI: true } });
  const content = await service.respond('onethingai_video', { prompt: 'x', return_last_frame: true });
  const saved = (await readdir(join(directory, 'saved'))).sort();
  assert.deepEqual(saved.map(n => n.split('.').pop()), ['mp4', 'png']);
  assert.ok(content.some(b => b.type === 'image' && b.mimeType === 'image/png'));
  assert.match(content[0].text, /!\[视频尾帧\]\(file:/);
  assert.match(content[0].text, /保存位置：.*\.mp4/);
  assert.match(content[0].text, /保存位置：.*\.png/);
});

test('API rules are checked before any paid request', async t => {
  const { service, calls, directory } = await setup(t);
  const text = join(directory, 'notes.txt');
  await writeFile(text, 'not media');
  const cases = [
    [{ prompt: '' }, /prompt/],
    [{ prompt: 'x', resolution: '1080p' }, /resolution 只能是 480p、720p/],
    [{ prompt: 'x', ratio: '2:1' }, /ratio/],
    [{ prompt: 'x', duration: 3 }, /4 到 15/],
    [{ prompt: 'x', duration: 16 }, /4 到 15/],
    [{ prompt: 'x', last_frame: 'https://a.example.com/b.png' }, /也需要首帧/],
    [{ prompt: 'x', first_frame: 'https://a.example.com/a.png', reference_images: ['https://a.example.com/b.png'] }, /不同的模式/],
    [{ prompt: 'x', reference_videos: [text] }, /不是支持的视频格式/],
    [{ prompt: 'x', reference_audios: ['http://insecure.example.com/a.mp3'] }, /https/],
    [{ prompt: 'x', wait_seconds: 999 }, /0 到 360/],
  ];
  for (const [args, message] of cases) await assert.rejects(service.respond('onethingai_video', args), e => message.test(e.message), JSON.stringify(args));
  assert.equal(calls.length, 0);
});

test('failures: envelope error on create, failed task, and cancel', async t => {
  const rejected = await setup(t, { createBody: { code: 40001, message: 'content policy violation', data: null } });
  await assert.rejects(rejected.service.respond('onethingai_video', { prompt: 'x' }), /创建视频任务失败：content policy violation/);

  const failed = await setup(t, { statuses: [{ job_id: 'job-1', status: 'failed', error: { code: 'OutputVideoSensitive', message: 'output video may contain sensitive content' } }] });
  await assert.rejects(failed.service.respond('onethingai_video', { prompt: 'x' }), /视频生成失败：output video may contain sensitive content（任务 ID：job-1）/);

  const cancel = await setup(t);
  const result = await cancel.service.call('onethingai_video_cancel', { task_id: 'job-1' });
  assert.deepEqual(result, { taskId: 'job-1', cancelled: true });
  assert.equal(cancel.calls[0].method, 'DELETE');
  assert.equal(cancel.calls[0].url, `${TASKS}/job-1`);
});

test('video can be turned off; older config files gain the video settings', async t => {
  const off = await setup(t, { edits: { enabledVideoModels: [] } });
  await assert.rejects(off.service.respond('onethingai_video', { prompt: 'x' }), /视频生成已关闭/);

  const directory = await mkdtemp(join(tmpdir(), 'onethingai-video-old-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const settings = new SettingsStore(directory);
  await writeFile(settings.path, JSON.stringify({ apiKey: 'keep-this-key', showImages: true, saveToFolder: false, saveFolder: '', tempFolder: '', developerMode: false, endpoints: { imageGenerations: '/v2/openai/images/generations' } }));
  await createService({ settings }).call('onethingai_get_settings');
  const upgraded = JSON.parse(await readFile(settings.path, 'utf8'));
  assert.equal(upgraded.enabledVideoModels.length, 6, 'new video models are switched on');
  assert.equal(upgraded.defaultVideoModel, 'doubao-seedance-2-0-fast-260128');
  assert.equal(upgraded.videoWaitSeconds, 360);
  assert.equal(upgraded.endpoints.videoTasks, '/api/v3/contents/generations/tasks');
  assert.equal(upgraded.apiKey, 'keep-this-key');
  assert.equal(upgraded.saveFolder, defaultFolders().saveFolder);
});

test('files still on the old waits (120 / 240 seconds) move to 360; other values stay', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'onethingai-waits-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const settings = new SettingsStore(directory);
  await settings.ensure();
  const current = JSON.parse(await readFile(settings.path, 'utf8'));
  await writeFile(settings.path, JSON.stringify({ ...current, apiKey: 'keep-this-key', requestTimeoutSeconds: 120, videoWaitSeconds: 240 }));
  await createService({ settings }).call('onethingai_get_settings');
  let file = JSON.parse(await readFile(settings.path, 'utf8'));
  assert.equal(file.requestTimeoutSeconds, 360);
  assert.equal(file.videoWaitSeconds, 360);
  assert.equal(file.apiKey, 'keep-this-key');

  await writeFile(settings.path, JSON.stringify({ ...file, requestTimeoutSeconds: 500, videoWaitSeconds: 100 }));
  await createService({ settings }).call('onethingai_get_settings');
  file = JSON.parse(await readFile(settings.path, 'utf8'));
  assert.equal(file.requestTimeoutSeconds, 500);
  assert.equal(file.videoWaitSeconds, 100);
});

test('the three video tools are listed', () => {
  const names = TOOL_DEFINITIONS.map(tool => tool.name);
  for (const name of ['onethingai_video', 'onethingai_video_status', 'onethingai_video_cancel']) assert.ok(names.includes(name));
});

test('new video models: Seedance variants differ in limits; MiniMax and Wan use their own protocols', async t => {
  const MINIMAX = 'https://api-model.onethingai.com/v2/video_generation';
  const WAN = 'https://api-model.onethingai.com/api/v1/services/aigc/video-generation/video-synthesis';
  const directory = await mkdtemp(join(tmpdir(), 'onethingai-video-models-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const settings = new SettingsStore(directory);
  await settings.ensure();
  const raw = JSON.parse(await readFile(settings.path, 'utf8'));
  await writeFile(settings.path, JSON.stringify({ ...raw, apiKey: KEY, tempFolder: join(directory, 'temp') }));
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body && JSON.parse(init.body) });
    if (url === TASKS) return json({ code: 0, data: { id: 'up', job_id: 'job-s' } });
    if (url.startsWith(`${TASKS}/`)) return json({ code: 0, data: { job_id: 'job-s', status: 'processing' } });
    if (url === MINIMAX && init.method === 'POST') return json({ id: 'mm-1', status: 'queued' });
    if (url.endsWith('/v2/query/video_generation/mm-1')) return json({ id: 'mm-1', status: 'succeeded', content: { video_url: 'https://cdn.example.com/video.mp4' }, duration: 5, resolution: '2K' });
    if (url === WAN) return json({ request_id: 'r', output: { task_id: 'wan-1', task_status: 'PENDING' } });
    if (url.endsWith('/api/v1/tasks/wan-1')) return json({ request_id: 'r', output: { task_id: 'wan-1', task_status: 'FAILED', code: 'DataInspectionFailed', message: 'input data may contain inappropriate content' } });
    if (url === 'https://cdn.example.com/video.mp4') return file(MP4, 'video/mp4');
    throw new Error(`unexpected ${url}`);
  };
  const service = createService({ settings, fetchImpl, sleep: async () => {}, clock: () => 0, pollIntervalMs: 10000 });
  const wait0 = { wait_seconds: 0 };

  // Seedance 2.0 allows 1080p (2.0 Fast does not); 2.5 allows 30 s, draft mode and seed.
  await service.respond('onethingai_video', { model: 'doubao-seedance-2-0-260128', prompt: 'x', resolution: '1080p', ...wait0 });
  assert.equal(calls.at(-2).body.model, 'doubao-seedance-2-0-260128');
  assert.equal(calls.at(-2).body.resolution, '1080p');
  await service.respond('onethingai_video', { model: 'doubao-seedance-2-5-260628', prompt: 'x', duration: 30, draft: true, seed: 7, ...wait0 });
  assert.deepEqual({ duration: calls.at(-2).body.duration, draft: calls.at(-2).body.draft, seed: calls.at(-2).body.seed }, { duration: 30, draft: true, seed: 7 });
  await service.respond('onethingai_video', { model: 'doubao-seedance-2-5-260628', draft_task_id: 'draft-9', ...wait0 });
  assert.deepEqual(calls.at(-2).body.content, [{ type: 'draft_task', draft_task: { id: 'draft-9' } }]);
  await assert.rejects(service.respond('onethingai_video', { model: 'doubao-seedance-2-0-mini-260615', prompt: 'x', reference_images: Array(10).fill('https://a.example.com/i.png') }), /最多 9 个参考图片/);
  await assert.rejects(service.respond('onethingai_video', { model: 'doubao-seedance-2-0-260128', prompt: 'x', duration: 30 }), /4 到 15/);
  await assert.rejects(service.respond('onethingai_video', { model: 'doubao-seedance-2-0-fast-260128', prompt: 'x', draft: true }), /不支持 draft/);

  // MiniMax-H3: own endpoint, 2K, aigc_watermark, plain JSON; status by its own id.
  const minimax = await service.respond('onethingai_video', { model: 'MiniMax-H3', prompt: '太空歌剧', resolution: '2k', duration: 5, watermark: true, first_frame: 'https://a.example.com/f.png' });
  const created = calls.find(c => c.url === MINIMAX);
  assert.deepEqual(created.body, { model: 'MiniMax-H3', content: [{ type: 'text', text: '太空歌剧' }, { type: 'image_url', image_url: { url: 'https://a.example.com/f.png' }, role: 'first_frame' }], resolution: '2K', duration: 5, aigc_watermark: true });
  assert.match(minimax[0].text, /▶ 打开视频（5 秒，2K）/);
  await assert.rejects(service.respond('onethingai_video', { model: 'MiniMax-H3', prompt: 'x', duration: -1 }), /4 到 15/);

  // Wan 3.0: DashScope body with input/media/parameters; failed task reports the reason; no cancel.
  await assert.rejects(service.respond('onethingai_video', { model: 'wan3.0-video', prompt: '猫', resolution: '720p', duration: 5, enable_thinking: false, reference_images: ['https://a.example.com/c.jpg'] }), /视频生成失败：input data may contain inappropriate content/);
  assert.deepEqual(calls.find(c => c.url === WAN).body, { model: 'wan3.0-video', input: { prompt: '猫', media: [{ type: 'reference_image', url: 'https://a.example.com/c.jpg' }] }, parameters: { resolution: '720P', duration: 5, enable_thinking: false } });
  await assert.rejects(service.call('onethingai_video_cancel', { task_id: 'wan-1', model: 'wan3.0-video' }), /不支持取消/);
  await assert.rejects(service.respond('onethingai_video', { model: 'wan3.0-video', prompt: 'x', reference_images: ['asset://a-1'] }), /不支持 asset/);
});

test('MiniMax-H3 query: status and video URL nested under task', () => {
  const payload = { id: 'job-1', job_id: 'job-1', model: 'MiniMax-H3', task: { status: 'succeeded', content: { url: 'https://files.example/v.mp4' }, duration: 4, resolution: '768P' }, task_id: 'task_x' };
  const task = normalizeContentTask(payload, 'job-1');
  assert.equal(task.status, 'succeeded');
  assert.equal(task.videoUrl, 'https://files.example/v.mp4');
  assert.equal(task.taskId, 'job-1');
  assert.equal(normalizeContentTask({ id: 'job-2', task: { status: 'running' } }, 'job-2').status, 'running');
});
