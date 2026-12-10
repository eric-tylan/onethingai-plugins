// Video models on OneThingAI. Three request protocols:
// - seedance: Volcano-compatible v3, POST /api/v3/contents/generations/tasks, GET/DELETE …/{id},
//   responses wrapped in { code, message, data }.
// - minimax: MiniMax v2, POST /v2/video_generation, GET /v2/query/video_generation/{id},
//   DELETE /v2/video_generation/{id}, plain JSON.
// - wan: Alibaba DashScope native async, POST …/video-generation/video-synthesis, GET /api/v1/tasks/{id};
//   no cancel endpoint.

export const VIDEO_MODEL_IDS = Object.freeze({
  SEEDANCE_20_FAST: 'doubao-seedance-2-0-fast-260128',
  SEEDANCE_20: 'doubao-seedance-2-0-260128',
  SEEDANCE_20_MINI: 'doubao-seedance-2-0-mini-260615',
  SEEDANCE_25: 'doubao-seedance-2-5-260628',
  MINIMAX_H3: 'MiniMax-H3',
  WAN_30: 'wan3.0-video',
});

const SEEDANCE_RATIOS = ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9', 'adaptive'];
const SEEDANCE_20_OPTIONS = ['generate_audio', 'watermark', 'return_last_frame', 'web_search', 'safety_identifier'];

/** What each model accepts, taken from its OneThingAI API page. */
export const VIDEO_MODELS = Object.freeze({
  [VIDEO_MODEL_IDS.SEEDANCE_20_FAST]: { name: 'Seedance 2.0 Fast', protocol: 'seedance', resolutions: ['480p', '720p'], ratios: SEEDANCE_RATIOS, duration: [4, 15], smartDuration: true, options: SEEDANCE_20_OPTIONS },
  [VIDEO_MODEL_IDS.SEEDANCE_20]: { name: 'Seedance 2.0', protocol: 'seedance', resolutions: ['480p', '720p', '1080p'], ratios: SEEDANCE_RATIOS, duration: [4, 15], smartDuration: true, options: SEEDANCE_20_OPTIONS },
  [VIDEO_MODEL_IDS.SEEDANCE_20_MINI]: { name: 'Seedance 2.0 Mini', protocol: 'seedance', resolutions: ['480p', '720p'], ratios: SEEDANCE_RATIOS, duration: [4, 15], smartDuration: true, options: SEEDANCE_20_OPTIONS, limits: { images: 9, videos: 3, audios: 3 } },
  [VIDEO_MODEL_IDS.SEEDANCE_25]: { name: 'Seedance 2.5', protocol: 'seedance', resolutions: ['480p', '720p', '1080p'], ratios: SEEDANCE_RATIOS, duration: [4, 30], smartDuration: true, options: [...SEEDANCE_20_OPTIONS, 'seed', 'draft', 'draft_task_id', 'omni_reference_task_type', 'output_format'], limits: { images: 30, videos: 10, audios: 10 } },
  [VIDEO_MODEL_IDS.MINIMAX_H3]: { name: 'MiniMax-H3', protocol: 'minimax', resolutions: ['768P', '2K'], ratios: ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'], duration: [4, 15], smartDuration: false, options: ['generate_audio', 'watermark', 'seed'] },
  [VIDEO_MODEL_IDS.WAN_30]: { name: '通义万相 Wan 3.0', protocol: 'wan', resolutions: ['480P', '720P', '1080P'], ratios: ['16:9', '4:3', '1:1', '3:4', '9:16', 'adaptive'], duration: [2, 30], smartDuration: true, options: ['enable_thinking', 'prompt_extend'], limits: { total: 20 }, noAssets: true, noCancel: true },
});

export const VIDEO_MODEL_SUMMARIES = Object.freeze({
  [VIDEO_MODEL_IDS.SEEDANCE_20_FAST]: 'Seedance 2.0 Fast：文生视频、首帧/首尾帧、参考图/视频/音频生视频，可同步生成声音；480p/720p，4–15 秒',
  [VIDEO_MODEL_IDS.SEEDANCE_20]: 'Seedance 2.0：同 Fast，另支持 1080p，指令遵循更强；4–15 秒',
  [VIDEO_MODEL_IDS.SEEDANCE_20_MINI]: 'Seedance 2.0 Mini：轻量版；480p/720p，4–15 秒；最多 9 图、3 视频、3 音频参考',
  [VIDEO_MODEL_IDS.SEEDANCE_25]: 'Seedance 2.5：480p–1080p，4–30 秒；样片模式、视频编辑/延长、mp4/mov；最多 30 图、10 视频、10 音频参考',
  [VIDEO_MODEL_IDS.MINIMAX_H3]: 'MiniMax-H3：文本/图片/视频/音频输入；768P/2K，4–15 秒',
  [VIDEO_MODEL_IDS.WAN_30]: '通义万相 Wan 3.0：文生视频、首帧/首尾帧、多模态参考、视频编辑/延长；480P–1080P，2–30 秒，30fps；不支持取消任务',
});

const MEDIA_URL = /^(https:\/\/\S+|asset:\/\/\S+|data:(image|video|audio)\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+)$/i;
const ALL_OPTIONS = { generate_audio: 'boolean', watermark: 'boolean', return_last_frame: 'boolean', web_search: 'boolean', safety_identifier: 'string', seed: 'integer', draft: 'boolean', draft_task_id: 'string', omni_reference_task_type: 'string', output_format: 'string', enable_thinking: 'boolean', prompt_extend: 'boolean' };

export function videoModelSpec(model) {
  const spec = VIDEO_MODELS[model];
  if (!spec) throw new Error(`不支持的视频模型：${model}。可选：${Object.keys(VIDEO_MODELS).join('、')}`);
  return spec;
}

/**
 * Builds the create-task request for any video model.
 * Media values: https/asset:// links, data URLs, or loaded local files { dataUrl, debug }.
 * urls: { seedance, minimax, minimaxQuery, wan, wanTasks } full URLs.
 */
export function buildCreateVideoRequest(input = {}, urls, model = VIDEO_MODEL_IDS.SEEDANCE_20_FAST) {
  const spec = videoModelSpec(model);
  const common = checkCommon(input, spec, model);
  if (spec.protocol === 'wan') return buildWan(input, common, urls, model, spec);
  return buildContentProtocol(input, common, urls, model, spec);
}

function checkCommon(input, spec, model) {
  for (const [key, type] of Object.entries(ALL_OPTIONS)) {
    if (input[key] === undefined) continue;
    if (!spec.options.includes(key)) throw new Error(`${spec.name} 不支持 ${key}。它支持的选项：${spec.options.join('、') || '无'}`);
    if (type === 'boolean' && typeof input[key] !== 'boolean') throw new Error(`${key} 只能是 true 或 false`);
    if (type === 'integer' && !Number.isInteger(input[key])) throw new Error(`${key} 必须是整数`);
    if (type === 'string' && (typeof input[key] !== 'string' || !input[key].trim())) throw new Error(`${key} 必须是非空字符串`);
  }
  const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
  const draftTask = input.draft_task_id !== undefined;
  if (!prompt && !draftTask) throw new Error('视频生成需要 prompt（描述想要的视频内容）');
  const lists = { images: listOf(input.reference_images), videos: listOf(input.reference_videos), audios: listOf(input.reference_audios) };
  const frames = input.first_frame !== undefined || input.last_frame !== undefined;
  const references = lists.images.length + lists.videos.length + lists.audios.length > 0;
  if (input.last_frame !== undefined && input.first_frame === undefined) throw new Error('使用尾帧（last_frame）时也需要首帧（first_frame）');
  if (frames && references) throw new Error('首帧/首尾帧生视频与参考图/参考视频/参考音频生视频是不同的模式，不能同时使用');
  if (draftTask && (frames || references)) throw new Error('用样片（draft_task_id）生成正式视频时，会复用样片的素材，不要再传图片、视频或音频');
  const limits = spec.limits || {};
  for (const [key, label] of [['images', '参考图片'], ['videos', '参考视频'], ['audios', '参考音频']]) {
    if (limits[key] !== undefined && lists[key].length > limits[key]) throw new Error(`${spec.name} 最多 ${limits[key]} 个${label}`);
  }
  const total = lists.images.length + lists.videos.length + lists.audios.length + (input.first_frame !== undefined) + (input.last_frame !== undefined);
  if (limits.total !== undefined && total > limits.total) throw new Error(`${spec.name} 最多 ${limits.total} 个素材`);

  const out = { prompt, frames, lists };
  if (input.resolution !== undefined) {
    const match = spec.resolutions.find((value) => value.toLowerCase() === String(input.resolution).toLowerCase());
    if (!match) throw new Error(`${spec.name} 的 resolution 只能是 ${spec.resolutions.join('、')}`);
    out.resolution = match;
  }
  if (input.ratio !== undefined) {
    if (!spec.ratios.includes(input.ratio)) throw new Error(`${spec.name} 的 ratio 只能是 ${spec.ratios.join('、')}`);
    out.ratio = input.ratio;
  }
  if (input.duration !== undefined) {
    const [min, max] = spec.duration;
    const ok = Number.isInteger(input.duration) && ((input.duration >= min && input.duration <= max) || (spec.smartDuration && input.duration === -1));
    if (!ok) throw new Error(`${spec.name} 的 duration 必须是 ${min} 到 ${max} 之间的整数秒${spec.smartDuration ? '，或 -1（智能时长）' : ''}`);
    out.duration = input.duration;
  }
  if (spec.noAssets) {
    const all = [input.first_frame, input.last_frame, ...lists.images, ...lists.videos, ...lists.audios];
    if (all.some((value) => typeof value === 'string' && /^asset:\/\//i.test(value.trim()))) throw new Error(`${spec.name} 不支持 asset:// 素材，请改用 https 链接或本机文件`);
  }
  return out;
}

// Seedance and MiniMax share the content-array format.
function buildContentProtocol(input, common, urls, model, spec) {
  const content = [];
  const debugContent = [];
  if (common.prompt) { content.push({ type: 'text', text: common.prompt }); debugContent.push({ type: 'text', text: common.prompt }); }
  const add = (type, value, role) => {
    const media = mediaValue(value, type);
    content.push({ type, [type]: { url: media.url }, role });
    debugContent.push({ type, [type]: { url: media.debug }, role });
  };
  if (input.first_frame !== undefined) add('image_url', input.first_frame, 'first_frame');
  if (input.last_frame !== undefined) add('image_url', input.last_frame, 'last_frame');
  for (const value of common.lists.images) add('image_url', value, 'reference_image');
  for (const value of common.lists.videos) add('video_url', value, 'reference_video');
  for (const value of common.lists.audios) add('audio_url', value, 'reference_audio');
  if (input.draft_task_id !== undefined) {
    content.push({ type: 'draft_task', draft_task: { id: input.draft_task_id.trim() } });
    debugContent.push({ type: 'draft_task', draft_task: { id: input.draft_task_id.trim() } });
  }

  const body = { model, content };
  for (const key of ['resolution', 'ratio', 'duration']) if (common[key] !== undefined) body[key] = common[key];
  // MiniMax-H3 text-to-video (no image to take the shape from): "ratio is required for text-to-video and must not be adaptive".
  if (spec.protocol === 'minimax' && !common.frames && !common.lists.images.length) {
    if (body.ratio === 'adaptive') throw new Error('MiniMax-H3 纯文字生成视频不能用 adaptive 比例，请指定 16:9、9:16、1:1 等比例（不指定时默认 16:9）');
    if (body.ratio === undefined) body.ratio = '16:9';
  }

  if (spec.protocol === 'minimax') {
    if (input.seed !== undefined) body.seed = input.seed;
    if (input.generate_audio !== undefined) body.generate_audio = input.generate_audio;
    if (input.watermark !== undefined) body.aigc_watermark = input.watermark;
    return request(urls.minimax, body, debugContent, (payload) => {
      const data = unwrap(payload, '创建视频任务失败');
      if (!data?.id) throw upstreamError('创建视频任务失败：响应中没有任务 ID');
      return { taskId: data.id, task: normalizeContentTask(data, data.id) };
    });
  }

  for (const key of ['generate_audio', 'watermark', 'return_last_frame', 'seed', 'draft']) if (input[key] !== undefined) body[key] = input[key];
  if (input.web_search) body.tools = [{ type: 'web_search' }];
  if (input.safety_identifier !== undefined) body.safety_identifier = input.safety_identifier;
  if (input.omni_reference_task_type !== undefined) {
    if (!['auto', 'reference', 'edit', 'extend'].includes(input.omni_reference_task_type)) throw new Error('omni_reference_task_type 只能是 auto、reference、edit 或 extend');
    body.omni_reference_task_type = input.omni_reference_task_type;
  }
  if (input.output_format !== undefined) {
    if (!['mp4', 'mov'].includes(input.output_format)) throw new Error('output_format 只能是 mp4 或 mov');
    body.output_format = input.output_format;
  }
  // Seedance 2.5 rules from its API page.
  const editing = ['edit', 'extend'].includes(input.omni_reference_task_type);
  if ((editing || common.frames) && body.ratio !== undefined && body.ratio !== 'adaptive') throw new Error('首帧/首尾帧、视频编辑和视频延长只支持 ratio 为 adaptive');
  if (input.omni_reference_task_type === 'edit' && body.duration !== undefined && body.duration !== -1) throw new Error('视频编辑的 duration 必须为 -1');
  if (input.draft && input.return_last_frame) throw new Error('样片模式（draft）不支持 return_last_frame');
  return request(urls.seedance, body, debugContent, (payload) => {
    const data = unwrap(payload, '创建视频任务失败');
    const taskId = data?.job_id || data?.id;
    if (!taskId) throw upstreamError('创建视频任务失败：响应中没有任务 ID');
    return { taskId };
  });
}

// Alibaba DashScope native: { model, input: { prompt, media }, parameters }.
function buildWan(input, common, urls, model) {
  const media = [];
  const debugMedia = [];
  const add = (value, type) => {
    if (value && typeof value === 'object' && value.dataUrl) {
      media.push({ type, data: value.dataUrl, mime_type: value.debug?.mediaType });
      debugMedia.push({ type, data: value.debug, mime_type: value.debug?.mediaType });
      return;
    }
    if (typeof value !== 'string' || !/^(https:\/\/\S+|data:[a-z]+\/[a-z0-9.+-]+;base64,)/i.test(value.trim())) throw new Error('通义万相的素材只接受 https:// 链接、data URL 或本机文件的完整路径');
    const text = value.trim();
    if (text.startsWith('data:')) {
      const mime = text.slice(5, text.indexOf(';'));
      media.push({ type, data: text, mime_type: mime });
      debugMedia.push({ type, data: { mediaType: mime, content: '[media bytes omitted]' }, mime_type: mime });
    } else { media.push({ type, url: text }); debugMedia.push({ type, url: text }); }
  };
  if (input.first_frame !== undefined) add(input.first_frame, 'first_frame');
  if (input.last_frame !== undefined) add(input.last_frame, 'last_frame');
  for (const value of common.lists.images) add(value, 'reference_image');
  for (const value of common.lists.videos) add(value, 'reference_video');
  for (const value of common.lists.audios) add(value, 'reference_audio');
  const parameters = {};
  for (const key of ['resolution', 'ratio', 'duration']) if (common[key] !== undefined) parameters[key] = common[key];
  for (const key of ['enable_thinking', 'prompt_extend']) if (input[key] !== undefined) parameters[key] = input[key];
  const body = { model, input: { prompt: common.prompt, ...(media.length ? { media } : {}) }, ...(Object.keys(parameters).length ? { parameters } : {}) };
  const debugBody = { ...body, input: { prompt: common.prompt, ...(media.length ? { media: debugMedia } : {}) } };
  return {
    url: urls.wan, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), debugBody,
    parse: (payload) => {
      const parsed = asObject(payload, '创建视频任务失败');
      if (parsed.code && !parsed.output) throw upstreamError(`创建视频任务失败：${parsed.message || parsed.code}`);
      const taskId = parsed.output?.task_id;
      if (!taskId) throw upstreamError('创建视频任务失败：响应中没有任务 ID');
      return { taskId, task: normalizeWanTask(parsed, taskId) };
    },
  };
}

export function buildVideoStatusRequest(taskId, urls, model = VIDEO_MODEL_IDS.SEEDANCE_20_FAST) {
  const spec = videoModelSpec(model);
  const id = encodeURIComponent(requireTaskId(taskId));
  if (spec.protocol === 'wan') return { url: `${trim(urls.wanTasks)}/${id}`, method: 'GET', headers: {}, parse: (payload) => normalizeWanTask(asObject(payload, '查询视频任务失败'), taskId) };
  if (spec.protocol === 'minimax') return { url: `${trim(urls.minimaxQuery)}/${id}`, method: 'GET', headers: {}, parse: (payload) => normalizeContentTask(unwrap(payload, '查询视频任务失败'), taskId) };
  return { url: `${trim(urls.seedance)}/${id}`, method: 'GET', headers: {}, parse: (payload) => normalizeContentTask(unwrap(payload, '查询视频任务失败'), taskId) };
}

export function buildVideoCancelRequest(taskId, urls, model = VIDEO_MODEL_IDS.SEEDANCE_20_FAST) {
  const spec = videoModelSpec(model);
  if (spec.noCancel) throw new Error(`${spec.name} 不支持取消任务`);
  const id = encodeURIComponent(requireTaskId(taskId));
  const base = spec.protocol === 'minimax' ? urls.minimax : urls.seedance;
  return { url: `${trim(base)}/${id}`, method: 'DELETE', headers: {}, parse: (payload) => { if (payload !== undefined && payload !== '') unwrap(payload, '取消视频任务失败', true); return { taskId, cancelled: true }; } };
}

/** Seedance and MiniMax tasks. processing / queued / running all count as not finished. */
export function normalizeContentTask(data = {}, requestedId) {
  // MiniMax-H3 queries answer { id, job_id, model, task: { status, content: { url }, ... } }: the state is one level down.
  if (data && typeof data.task === 'object' && data.task && data.status === undefined) data = { ...data.task, job_id: data.job_id || data.id };
  const raw = String(data.status ?? '').toLowerCase();
  const status = ['succeeded', 'failed', 'cancelled', 'queued'].includes(raw) ? raw : raw === 'canceled' ? 'cancelled' : 'running';
  return {
    taskId: data.job_id || requestedId || data.id,
    status,
    progress: typeof data.progress === 'number' ? data.progress : undefined,
    videoUrl: data.content?.video_url || data.content?.url || data.result?.data?.[0]?.url,
    lastFrameUrl: data.content?.last_frame_url,
    error: data.error ? { code: data.error.code, message: data.error.message } : undefined,
    duration: data.duration, resolution: data.resolution, ratio: data.ratio, framesPerSecond: data.framespersecond,
    generateAudio: data.generate_audio, seed: data.seed, draft: data.draft, usage: data.usage,
  };
}

export function normalizeWanTask(payload = {}, requestedId) {
  const output = payload.output || {};
  const raw = String(output.task_status ?? '').toUpperCase();
  const status = { SUCCEEDED: 'succeeded', FAILED: 'failed', CANCELED: 'cancelled', CANCELLED: 'cancelled', PENDING: 'queued', RUNNING: 'running', UNKNOWN: 'failed' }[raw] ?? 'running';
  const usage = payload.usage;
  return {
    taskId: output.task_id || requestedId,
    status,
    videoUrl: output.video_url,
    error: status === 'failed' ? { code: output.code, message: output.message || (raw === 'UNKNOWN' ? '任务不存在或已过期' : undefined) } : undefined,
    duration: usage?.output_video_duration ?? usage?.duration,
    resolution: usage?.SR ? `${usage.SR}P` : undefined,
    ratio: usage?.ratio, framesPerSecond: usage?.fps, usage,
  };
}

export const isFinished = (task) => ['succeeded', 'failed', 'cancelled'].includes(task.status);

function request(url, body, debugContent, parse) {
  return { url, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), debugBody: { ...body, content: debugContent }, parse };
}

function mediaValue(value, type) {
  if (value && typeof value === 'object' && value.dataUrl) return { url: value.dataUrl, debug: value.debug };
  if (typeof value !== 'string' || !MEDIA_URL.test(value.trim())) {
    const what = type === 'image_url' ? '图片' : type === 'video_url' ? '视频' : '音频';
    throw new Error(`${what}只接受 https:// 链接、asset://素材ID、data URL，或本机文件的完整路径`);
  }
  const text = value.trim();
  if (text.startsWith('data:')) {
    const mediaType = text.slice(5, text.indexOf(';')).toLowerCase();
    return { url: text, debug: { mediaType, bytes: Math.floor(text.slice(text.indexOf(',') + 1).replace(/\s+/g, '').length * 3 / 4), content: '[media bytes omitted]', source: 'data URL' } };
  }
  return { url: text, debug: text };
}

// OneThingAI envelope { code, message, data }, MiniMax base_resp, or a plain object.
function unwrap(payload, fallback, allowEmpty = false) {
  const parsed = asObject(payload, fallback, allowEmpty);
  if (parsed.code !== undefined && parsed.code !== 0 && parsed.code !== '0') throw upstreamError(`${fallback}：${parsed.message || `错误码 ${parsed.code}`}`);
  if (parsed.base_resp && parsed.base_resp.status_code !== undefined && parsed.base_resp.status_code !== 0) throw upstreamError(`${fallback}：${parsed.base_resp.status_msg || `错误码 ${parsed.base_resp.status_code}`}`);
  return parsed.data ?? parsed;
}

function asObject(payload, fallback, allowEmpty = false) {
  const parsed = typeof payload === 'string' ? safeJson(payload) : payload;
  if (parsed && typeof parsed === 'object') return parsed;
  if (allowEmpty) return {};
  throw upstreamError(`${fallback}：响应格式无法识别`);
}

function upstreamError(message) {
  const error = new Error(message);
  error.code = 'UPSTREAM_ERROR';
  error.userFacing = true;
  return error;
}

function requireTaskId(taskId) {
  if (typeof taskId !== 'string' || !taskId.trim() || /[\s/?#]/.test(taskId.trim())) throw new Error('需要有效的视频任务 ID（task_id）');
  return taskId.trim();
}

const trim = (url) => String(url).replace(/\/+$/, '');
const listOf = (value) => value === undefined ? [] : Array.isArray(value) ? value : [value];
function safeJson(text) { try { return JSON.parse(text); } catch { return undefined; } }
