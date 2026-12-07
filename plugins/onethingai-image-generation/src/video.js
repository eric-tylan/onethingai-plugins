// Seedance 2.0 Fast video tasks over the Volcano-compatible protocol (v3):
// POST creates a task, GET {id} reports its status, DELETE {id} cancels a queued task.
// Responses use OneThingAI's envelope: { code, message, request_id, data }.

export const VIDEO_MODEL_IDS = Object.freeze({ SEEDANCE_20_FAST: 'doubao-seedance-2-0-fast-260128' });
export const VIDEO_MODEL_SUMMARIES = Object.freeze({
  [VIDEO_MODEL_IDS.SEEDANCE_20_FAST]: 'Seedance 2.0 Fast（视频）：文生视频、首帧/首尾帧生视频、参考图/视频/音频生视频，可同步生成声音；480p/720p，4–15 秒',
});

const RESOLUTIONS = ['480p', '720p'];
const RATIOS = ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9', 'adaptive'];
const MEDIA_URL = /^(https:\/\/\S+|asset:\/\/\S+|data:(image|video|audio)\/[a-z0-9.+-]+;base64,[a-z0-9+/=\s]+)$/i;

/** Builds the create-task request. Media values are https/asset:// links, data URLs, or loaded files { dataUrl, debug }. */
export function buildCreateVideoRequest(input = {}, url, model = VIDEO_MODEL_IDS.SEEDANCE_20_FAST) {
  const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
  if (!prompt) throw new Error('视频生成需要 prompt（描述想要的视频内容）');
  const frames = input.first_frame !== undefined || input.last_frame !== undefined;
  const references = ['reference_images', 'reference_videos', 'reference_audios'].some(key => listOf(input[key]).length);
  if (input.last_frame !== undefined && input.first_frame === undefined) throw new Error('使用尾帧（last_frame）时也需要首帧（first_frame）');
  if (frames && references) throw new Error('首帧/首尾帧生视频与参考图/参考视频/参考音频生视频是不同的模式，不能同时使用');

  const content = [{ type: 'text', text: prompt }];
  const debugContent = [{ type: 'text', text: prompt }];
  const add = (type, value, role) => {
    const media = mediaValue(value, type);
    content.push({ type, [type]: { url: media.url }, role });
    debugContent.push({ type, [type]: { url: media.debug }, role });
  };
  if (input.first_frame !== undefined) add('image_url', input.first_frame, 'first_frame');
  if (input.last_frame !== undefined) add('image_url', input.last_frame, 'last_frame');
  for (const value of listOf(input.reference_images)) add('image_url', value, 'reference_image');
  for (const value of listOf(input.reference_videos)) add('video_url', value, 'reference_video');
  for (const value of listOf(input.reference_audios)) add('audio_url', value, 'reference_audio');

  const body = { model, content };
  if (input.resolution !== undefined) {
    if (!RESOLUTIONS.includes(input.resolution)) throw new Error('resolution 只能是 480p 或 720p（Seedance 2.0 Fast 不支持 1080p）');
    body.resolution = input.resolution;
  }
  if (input.ratio !== undefined) {
    if (!RATIOS.includes(input.ratio)) throw new Error(`ratio 只能是 ${RATIOS.join('、')}`);
    body.ratio = input.ratio;
  }
  if (input.duration !== undefined) {
    if (!Number.isInteger(input.duration) || !(input.duration === -1 || (input.duration >= 4 && input.duration <= 15))) throw new Error('duration 必须是 4 到 15 之间的整数秒，或 -1（智能时长）');
    body.duration = input.duration;
  }
  for (const key of ['generate_audio', 'watermark', 'return_last_frame']) {
    if (input[key] === undefined) continue;
    if (typeof input[key] !== 'boolean') throw new Error(`${key} 只能是 true 或 false`);
    body[key] = input[key];
  }
  if (input.web_search !== undefined) {
    if (typeof input.web_search !== 'boolean') throw new Error('web_search 只能是 true 或 false');
    if (input.web_search) body.tools = [{ type: 'web_search' }];
  }
  if (input.safety_identifier !== undefined) {
    if (typeof input.safety_identifier !== 'string' || !input.safety_identifier.trim()) throw new Error('safety_identifier 必须是非空字符串');
    body.safety_identifier = input.safety_identifier;
  }
  return {
    url, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    debugBody: { ...body, content: debugContent },
    parse: (payload) => {
      const data = envelope(payload, '创建视频任务失败');
      const taskId = data?.job_id || data?.id;
      if (!taskId) throw upstreamError('创建视频任务失败：响应中没有任务 ID');
      return { taskId, upstreamId: data.id, jobId: data.job_id };
    },
  };
}

export function buildVideoStatusRequest(taskId, url) {
  return { url: `${url.replace(/\/+$/, '')}/${encodeURIComponent(requireTaskId(taskId))}`, method: 'GET', headers: {}, parse: (payload) => normalizeTask(envelope(payload, '查询视频任务失败'), taskId) };
}

export function buildVideoCancelRequest(taskId, url) {
  return { url: `${url.replace(/\/+$/, '')}/${encodeURIComponent(requireTaskId(taskId))}`, method: 'DELETE', headers: {}, parse: (payload) => { envelope(payload, '取消视频任务失败'); return { taskId, cancelled: true }; } };
}

/** Maps the platform task to one shape. processing / queued / running all count as still running. */
export function normalizeTask(data = {}, requestedId) {
  const raw = String(data.status ?? '').toLowerCase();
  const status = raw === 'succeeded' ? 'succeeded' : raw === 'failed' ? 'failed' : raw === 'cancelled' ? 'cancelled' : raw === 'queued' ? 'queued' : 'running';
  const progress = typeof data.progress === 'number' ? data.progress : undefined;
  return {
    taskId: data.job_id || requestedId || data.id,
    upstreamId: data.cgtId || data.id,
    status,
    progress,
    videoUrl: data.content?.video_url || data.result?.data?.[0]?.url,
    lastFrameUrl: data.content?.last_frame_url,
    error: data.error ? { code: data.error.code, message: data.error.message } : undefined,
    duration: data.duration, resolution: data.resolution, ratio: data.ratio, framesPerSecond: data.framespersecond,
    generateAudio: data.generate_audio, usage: data.usage,
  };
}

export const isFinished = (task) => ['succeeded', 'failed', 'cancelled'].includes(task.status);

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

function envelope(payload, fallback) {
  const parsed = typeof payload === 'string' ? safeJson(payload) : payload;
  if (!parsed || typeof parsed !== 'object') throw upstreamError(`${fallback}：响应格式无法识别`);
  if (parsed.code !== undefined && parsed.code !== 0) throw upstreamError(`${fallback}：${parsed.message || `错误码 ${parsed.code}`}`);
  return parsed.data ?? parsed;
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

function listOf(value) {
  return value === undefined ? [] : Array.isArray(value) ? value : [value];
}

function safeJson(text) {
  try { return JSON.parse(text); } catch { return undefined; }
}
