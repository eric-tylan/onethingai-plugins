import { createOneThingAIPlugin } from './plugin.js';
import { MODEL_IDS, CONFIG_SCHEMA, resolveEndpoints } from './config.js';
import { MODEL_MAP, SEEDREAM_MAX_IMAGE_BYTES } from './models.js';
import { SettingsStore, resolveApiKey } from './settings.js';
import { openInEditor } from './editor.js';
import { sanitizeDebug, redactSecretValues } from './sanitize.js';
import { presentImageResult, presentError, hostClientName, cleanTempFolder, mediaFolder, pruneLogs } from './present.js';
import { join } from 'node:path';
import { loadImageInput, loadMediaForVideo } from './image-input.js';
import { VIDEO_MODEL_IDS, buildCreateVideoRequest, buildVideoStatusRequest, buildVideoCancelRequest, isFinished, videoModelSpec } from './video.js';
import { HttpExecutor } from './http.js';
import { presentVideoResult } from './present.js';

export const settingsProperties = {
  defaultModel: { type: 'string', enum: Object.values(MODEL_IDS), description: '未显式指定模型时使用的默认模型。' },
  enabledModels: { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', enum: Object.values(MODEL_IDS) } },
  showImages: { type: 'boolean', description: '是否把生成的图片直接显示在桌面应用中。默认 true。' },
  imagesToAI: { type: 'boolean', description: '是否把小于 3.5 MB 的图片也发给 AI 看（默认 false，只给文件地址）。Claude 系列软件始终发送。' },
  saveToFolder: { type: 'boolean', description: '是否把图片永久保存到 saveFolder。默认 false（只临时存放用于显示，24 小时后自动删除）。' },
  developerMode: { type: 'boolean', description: '是否在每次调用后打印完整的请求/响应头和请求/响应体（密钥隐藏、图片数据省略）。默认 false。' },
  preferForAllImages: { type: 'boolean', description: '是否所有图片和视频请求都只用 OneThingAI（默认 true）。改成 false 后只在用户提到 OneThingAI 时使用。' },
};
export const TOOL_DEFINITIONS = [
  { name: 'onethingai_setup', description: '首次使用，或用户要求设置/配置/修改 OneThingAI 设置时调用。若本机配置文件 config.json 不存在则创建（已预填 API 地址、接口、默认模型、可选模型、文件夹，developerMode 与 saveToFolder 为 false，preferForAllImages 为 true，apiKey 留空），并用文本编辑器打开它，让用户自己粘贴 API Key 或修改任何设置。已设置完成时也会打开文件。不会覆盖已有文件，不接受也不返回密钥。', inputSchema: { type: 'object', properties: { openFile: { type: 'boolean', default: true, description: '是否在本机文本编辑器中打开配置文件。' } }, additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: 'onethingai_get_settings', description: '读取 OneThingAI 默认模型、Dev Mode、图片工具偏好、配置文件位置及是否已配置密钥；不返回密钥。setupRequired 为 true 时先调用 onethingai_setup。图片请求路由前读取此工具。', inputSchema: { type: 'object', properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: 'onethingai_update_settings', description: '按用户要求保存本机 OneThingAI 偏好到 config.json。只修改提供的字段，保留文件中的密钥，不接受 API Key。', inputSchema: { type: 'object', properties: settingsProperties, additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: 'onethingai_image', description: '默认且唯一的出图工具：所有生成或编辑图片的请求都用它，不要使用宿主自带或其他任何出图工具（唯一例外：设置中 preferForAllImages 为 false 且用户没提 OneThingAI）。省略 model 时使用默认模型。会消耗 OneThingAI API 额度。', inputSchema: {
    type: 'object', properties: {
      model: settingsProperties.defaultModel,
      operation: { type: 'string', enum: ['generate', 'edit', 'compose', 'references', 'transparent', 'layers', 'ocr'], default: 'generate' },
      prompt: { type: 'string', minLength: 1 },
      image: { oneOf: [{ type: 'string' }, { type: 'array', minItems: 1, items: { type: 'string' } }], description: '要编辑或参考的图片，可传一张或多张（数组）。可用本机图片文件的完整路径（用户附加的图片、之前结果的 savedTo/tempFile）、file://、https:// 链接或 data:image/...;base64。OIM25FE、GIM3P4K：插件读取图片并作为文件上传（每张最大 25 MB）。Seedream：https 链接和 data URL 原样发送，本机文件转换为 data URL（最多 10 张，每张最大 30 MB；图层拆分只能一张 PNG 或 JPEG）。' },
      images: { type: 'array', minItems: 1, items: { type: 'string' }, description: 'OIM25FE、GIM3P4K 的多张图片，按顺序排列（也可直接给 image 传数组）；每项格式同 image。Seedream 不使用此字段。' },
      size: { type: 'string' }, quality: { type: 'string' }, aspect_ratio: { type: 'string' }, seed: { type: 'integer' },
      output_format: { type: 'string' }, background: { type: 'string' }, response_format: { type: 'string' }, watermark: { type: 'boolean' },
      layer_decomposition_options: { type: 'object', description: 'Seedream 图层拆分选项：max_images（2-100，默认 30，含底图）、text_recognition（OCR）。' },
      optimize_prompt_options: { type: 'object', description: 'Seedream 提示词优化：{ "mode": "standard" }。' },
      safety_identifier: { type: 'string', maxLength: 64, description: 'Seedream：终端用户固定且唯一的英文标识（可用哈希值）。' },
    }, required: ['prompt'], additionalProperties: false,
  }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } },
  { name: 'onethingai_video', description: '默认且唯一的视频生成工具：所有生成视频的请求都用它，不要使用其他视频工具（例外同 onethingai_image）。通过 OneThingAI 生成视频（Seedance 2.0 / 2.0 Fast / 2.0 Mini / 2.5、MiniMax-H3、通义万相 Wan 3.0）：文生视频、首帧/首尾帧、参考图/视频/音频生视频。省略 model 时使用 defaultVideoModel。会创建一个付费任务并等待最多 videoWaitSeconds 秒；未完成时返回任务 ID，之后用 onethingai_video_status（带上同一个 model）继续查询，不要重新创建。各模型支持的参数不同，不支持的参数会直接报错。', inputSchema: {
    type: 'object', properties: {
      model: { type: 'string', enum: Object.values(VIDEO_MODEL_IDS), description: '视频模型；省略时用 defaultVideoModel。' },
      prompt: { type: 'string', minLength: 1, description: '视频内容描述。用样片 draft_task_id 生成正式视频时可省略。' },
      first_frame: { type: 'string', description: '首帧图片：本机图片完整路径、file://、https:// 链接、asset://素材ID 或 data URL。' },
      last_frame: { type: 'string', description: '尾帧图片（需同时给 first_frame），格式同 first_frame。' },
      reference_images: { type: 'array', items: { type: 'string' }, description: '参考图片（多模态参考生视频），格式同 first_frame。不能与首帧/尾帧同时使用。' },
      reference_videos: { type: 'array', items: { type: 'string' }, description: '参考视频：本机视频完整路径（MP4/MOV/WebM/AVI，≤50 MB）、file://、https:// 链接、asset://素材ID 或 data URL。' },
      reference_audios: { type: 'array', items: { type: 'string' }, description: '参考音频：本机音频完整路径（MP3/WAV/M4A/AAC/OGG/FLAC，≤50 MB）、file://、https:// 链接、asset://素材ID 或 data URL。' },
      resolution: { type: 'string', description: 'Seedance 2.0 Fast/Mini：480p、720p；Seedance 2.0/2.5：480p、720p、1080p；MiniMax-H3：768P、2K；Wan 3.0：480P、720P、1080P。' },
      ratio: { type: 'string', enum: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9', 'adaptive'], description: '默认 adaptive（按首帧或参考图的比例）。MiniMax-H3 纯文字生成时必须是具体比例，不指定则用 16:9。Wan 3.0 不支持 21:9。' },
      duration: { type: 'integer', description: '时长（秒）：Seedance 2.0 系列与 MiniMax-H3 为 4–15，Seedance 2.5 为 4–30，Wan 3.0 为 2–30；-1 表示智能时长（MiniMax-H3 不支持）。' },
      generate_audio: { type: 'boolean', description: '是否生成有声视频，默认 true。' },
      watermark: { type: 'boolean', description: '是否加水印，默认 false。' },
      return_last_frame: { type: 'boolean', description: '是否返回尾帧图片，默认 false。' },
      web_search: { type: 'boolean', description: 'Seedance：是否允许联网搜索辅助生成。' },
      seed: { type: 'integer', description: 'Seedance 2.5、MiniMax-H3：随机种子。' },
      draft: { type: 'boolean', description: 'Seedance 2.5：样片模式，低成本生成 480p 预览。' },
      draft_task_id: { type: 'string', description: 'Seedance 2.5：用已成功的样片任务 ID 生成正式视频。' },
      omni_reference_task_type: { type: 'string', enum: ['auto', 'reference', 'edit', 'extend'], description: 'Seedance 2.5：全模态参考任务类型（参考生视频、视频编辑、视频延长）。' },
      output_format: { type: 'string', enum: ['mp4', 'mov'], description: 'Seedance 2.5：输出格式。' },
      enable_thinking: { type: 'boolean', description: 'Wan 3.0：是否启用思考。' },
      prompt_extend: { type: 'boolean', description: 'Wan 3.0：是否智能改写提示词。' },
      safety_identifier: { type: 'string', description: '终端用户标识（建议哈希值），协助安全检测。' },
      wait_seconds: { type: 'integer', minimum: 0, maximum: 360, description: '本次最多等待多少秒，默认用配置中的 videoWaitSeconds。' },
    }, additionalProperties: false,
  }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } },
  { name: 'onethingai_video_status', description: '查询 OneThingAI 视频任务。最多等待 wait_seconds 秒（默认 videoWaitSeconds）；完成后下载视频并返回链接。查询不会重复计费。', inputSchema: { type: 'object', properties: { task_id: { type: 'string', minLength: 1 }, model: { type: 'string', enum: Object.values(VIDEO_MODEL_IDS), description: '创建任务时用的视频模型（必须相同）；省略时用 defaultVideoModel。' }, wait_seconds: { type: 'integer', minimum: 0, maximum: 360 } }, required: ['task_id'], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true } },
  { name: 'onethingai_video_cancel', description: '取消仍在排队（queued）的 OneThingAI 视频任务；正在生成（running）的任务不能取消，Wan 3.0 不支持取消。只在用户明确要求取消时调用。', inputSchema: { type: 'object', properties: { task_id: { type: 'string', minLength: 1 }, model: { type: 'string', enum: Object.values(VIDEO_MODEL_IDS), description: '创建任务时用的视频模型；省略时用 defaultVideoModel。' } }, required: ['task_id'], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true } },
];

const KEY_SOURCES = {
  environment: '环境变量 ONETHINGAI_API_KEY',
  keyFileEnvironment: '环境变量 ONETHINGAI_API_KEY_FILE 指向的文件',
  configFile: '配置文件 config.json 的 apiKey',
  legacyKeyFile: '旧版密钥文件 api-key',
};

export function createService({ settings = new SettingsStore(), getKey, fetchImpl, openFile = openInEditor, sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms)), clock = () => Date.now(), pollIntervalMs = 10000 } = {}) {
  const findKey = async () => {
    const found = getKey ? await getKey() : await resolveApiKey({ directory: settings.directory, store: settings });
    return typeof found === 'string' || found === undefined ? { value: found, source: found ? 'custom' : undefined } : found;
  };

  async function status() {
    await settings.addMissingFields?.().catch(() => {});
    const { exists, config, error } = await settings.inspect();
    let auth = {};
    let keyError;
    try { auth = await findKey(); } catch (e) { keyError = e.message; }
    const configError = error ?? keyError;
    const authConfigured = Boolean(auth.value);
    return { exists, config, configError, authConfigured, authSource: auth.source, setupRequired: Boolean(configError) || !authConfigured };
  }

  function nextSteps({ exists, configError, authConfigured, opened }) {
    const path = settings.path;
    if (configError) return `配置文件需要修正：${configError} 请用文本编辑器打开 ${path} 改正后保存。`;
    if (authConfigured) return [
      opened ? `已在文本编辑器中打开配置文件：${path}` : `配置文件位置：${path}（可用记事本或 TextEdit 打开）`,
      '所有设置都在这个文件里（默认模型、可选模型、showImages、imagesToAI、saveToFolder、saveFolder、tempFolder、developerMode、接口地址等），每项含义见文件开头的 _说明。改完保存即可，下次使用自动生效，无需重启。',
      '也可以直接在对话里说要改什么（例如“开启开发者模式”“永久保存图片”），我来替你改。',
    ].join('\n');
    return [
      opened ? `已在文本编辑器中打开配置文件：${path}` : `请用文本编辑器（如记事本或 TextEdit）打开配置文件：${path}`,
      '找到 "apiKey": ""，把你的 OneThingAI API Key 粘贴到两个英文引号之间，然后保存。',
      '不要把密钥发到聊天里。其他设置已预先填好；developerMode 默认 false，需要时可改为 true。',
      exists ? '' : '（文件刚刚创建。）',
      '保存后告诉我“好了”，我会检查配置是否生效。',
    ].filter(Boolean).join('\n');
  }

  // Edit endpoints need an uploaded file, so paths and links become image bytes here.
  async function prepareImages(input, modelId) {
    // Seedream takes https links and data URLs as they are; local files are read and sent as data URLs.
    if (modelId === MODEL_IDS.SEEDREAM_55) {
      if (input.images !== undefined) throw new Error('Seedream 请用 image 传图片（可传数组），不使用 images。');
      if (input.image === undefined) return input;
      const passThrough = (value) => typeof value === 'string' && /^(https:\/\/|data:image\/)/i.test(value.trim());
      const convert = (value) => passThrough(value) ? value : loadImageInput(value, { fetchImpl, maxBytes: SEEDREAM_MAX_IMAGE_BYTES });
      return { ...input, image: Array.isArray(input.image) ? await Promise.all(input.image.map(convert)) : await convert(input.image) };
    }
    // OIM and GIM models upload image bytes; image and images together form the ordered list.
    const sources = [input.image, input.images].flatMap(value => value === undefined ? [] : Array.isArray(value) ? value : [value]);
    const { image, images, ...rest } = input;
    if (!sources.length) return rest;
    const loaded = await Promise.all(sources.map(value => loadImageInput(value, { fetchImpl })));
    return loaded.length === 1 ? { ...rest, image: loaded[0] } : { ...rest, images: loaded };
  }

  // ---- Video (Seedance 2.0 Fast, Volcano protocol v3) ----
  async function videoContext(requested) {
    await settings.addMissingFields?.().catch(() => {});
    const config = await settings.read();
    if (!config.enabledVideoModels.length) throw new Error('视频生成已关闭（enabledVideoModels 为空）。可在配置文件中启用视频模型。');
    const model = requested ?? config.defaultVideoModel;
    videoModelSpec(model);
    if (!config.enabledVideoModels.includes(model)) throw new Error(`视频模型 ${model} 未启用。已启用：${config.enabledVideoModels.join('、')}`);
    const { value: key } = await findKey();
    if (!key) throw new Error(`尚未配置 OneThingAI API Key。请先调用 onethingai_setup，然后由用户把 API Key 粘贴到 ${settings.path} 的 apiKey 中。不要把密钥粘贴到聊天中。`);
    const http = new HttpExecutor({ fetchImpl });
    const endpoints = resolveEndpoints(config);
    const url = { seedance: endpoints.videoTasks, minimax: endpoints.minimaxVideo, minimaxQuery: endpoints.minimaxVideoQuery, wan: endpoints.wanVideo, wanTasks: endpoints.wanTasks };
    const briefs = [];
    const send = async (request) => {
      try { const reply = await http.request(request, { apiKey: key, developerMode: true, timeoutMs: config.requestTimeoutSeconds * 1000, parse: request.parse }); if (reply.brief) briefs.push(reply.brief); return reply; }
      catch (error) { if (error.brief) briefs.push(error.brief); throw error; }
    };
    return { config, model, key, url, send, briefs };
  }

  function videoFailure(error, key, debugs, config) {
    const failure = new Error(error.userFacing || !error.code ? redactSecretValues(error.message, [key]) : (error.upstreamMessage ? `OneThingAI 视频请求失败（HTTP ${error.status}）：${redactSecretValues(error.upstreamMessage, [key])}` : 'OneThingAI 视频请求失败，请检查参数、密钥权限和上游服务。'));
    failure.code = error.code; failure.status = error.status; failure.brief = error.brief;
    const records = [...debugs, error.details].filter(Boolean);
    failure.details = records.length ? redactSecretValues(records.map(record => sanitizeDebug(record, { maxStringLength: 200000 })), [key]) : undefined;
    return failure;
  }

  async function waitForVideo(ctx, taskId, waitSeconds, debugs) {
    const deadline = clock() + waitSeconds * 1000;
    let task;
    let checks = 0;
    for (;;) {
      const { result, debug } = await ctx.send(buildVideoStatusRequest(taskId, ctx.url, ctx.model));
      checks++;
      task = result;
      if (debug) debugs.splice(1, debugs.length - 1, { ...debug, label: `查询任务状态（第 ${checks} 次）` });
      if (isFinished(task) || clock() + pollIntervalMs > deadline) break;
      await sleep(pollIntervalMs);
    }
    return task;
  }

  function waitFrom(args, config) {
    const value = args.wait_seconds ?? config.videoWaitSeconds;
    if (!Number.isInteger(value) || value < 0 || value > 360) throw new Error('wait_seconds 必须是 0 到 360 之间的整数');
    return value;
  }

  async function prepareVideoInputs(args) {
    const options = { fetchImpl };
    const one = (value, kind) => value === undefined ? undefined : loadMediaForVideo(value, kind, options);
    const many = (value, kind) => value === undefined ? undefined : Promise.all((Array.isArray(value) ? value : [value]).map(item => loadMediaForVideo(item, kind, options)));
    return {
      ...args,
      first_frame: await one(args.first_frame, 'image'),
      last_frame: await one(args.last_frame, 'image'),
      reference_images: await many(args.reference_images, 'image'),
      reference_videos: await many(args.reference_videos, 'video'),
      reference_audios: await many(args.reference_audios, 'audio'),
    };
  }

  async function runVideo(args) {
    const ctx = await videoContext(args.model);
    const waitSeconds = waitFrom(args, ctx.config);
    const { wait_seconds, model, ...input } = args;
    const request = buildCreateVideoRequest(await prepareVideoInputs(input), ctx.url, ctx.model);
    const debugs = [];
    let created;
    try {
      const { result, debug } = await ctx.send(request);
      created = result;
      if (debug) debugs.push({ ...debug, label: '创建视频任务' });
    } catch (error) { throw videoFailure(error, ctx.key, debugs, ctx.config); }
    return finishVideo(ctx, created.taskId, waitSeconds, debugs, { created: true });
  }

  async function runVideoStatus(args) {
    const ctx = await videoContext(args.model);
    return finishVideo(ctx, args.task_id, waitFrom(args, ctx.config), [], { created: false });
  }

  async function finishVideo(ctx, taskId, waitSeconds, debugs, extra) {
    if (!debugs.length) debugs.push(null);
    let task;
    try { task = await waitForVideo(ctx, taskId, waitSeconds, debugs); }
    catch (error) {
      if (extra.created) error.message = `视频任务已创建（任务 ID：${taskId}），但查询状态失败：${error.message}。稍后可用 onethingai_video_status 继续查询，不要重新创建。`, error.userFacing = true;
      throw videoFailure(error, ctx.key, debugs.filter(Boolean), ctx.config);
    }
    if (task.status === 'failed') {
      const error = new Error(`视频生成失败：${task.error?.message || '上游没有给出原因'}（任务 ID：${taskId}）`);
      error.userFacing = true; error.code = 'VIDEO_FAILED';
      throw videoFailure(error, ctx.key, debugs.filter(Boolean), ctx.config);
    }
    const upstream = [...new Set([ctx.briefs[0], ctx.briefs.at(-1)].filter(Boolean))];
    const output = redactSecretValues({ model: ctx.model, ...extra, task, upstream, debug: debugs.filter(Boolean) }, [ctx.key]);
    return { config: ctx.config, output };
  }

  async function runVideoCancel(args) {
    const ctx = await videoContext(args.model);
    const request = buildVideoCancelRequest(args.task_id, ctx.url, ctx.model);
    try { return (await ctx.send(request)).result; }
    catch (error) { throw videoFailure(error, ctx.key, [], ctx.config); }
  }

  async function runImage(args, signal) {
    await settings.addMissingFields?.().catch(() => {});
    const config = await settings.read();
    const selectedModel = args.model ?? config.defaultModel;
    if (!config.enabledModels.includes(selectedModel)) throw new Error('所选模型未启用。');
    if (!Object.hasOwn(MODEL_MAP.get(selectedModel).operations, args.operation ?? 'generate')) throw new Error('所选模型不支持此操作，请明确选择支持该操作的模型。');
    const { value: key } = await findKey();
    if (!key) throw new Error(`尚未配置 OneThingAI API Key。请先调用 onethingai_setup，然后由用户把 API Key 粘贴到 ${settings.path} 的 apiKey 中。不要把密钥粘贴到聊天中。`);
    const { model, operation = 'generate', ...rawInput } = args;
    const input = await prepareImages(rawInput, selectedModel);
    const plugin = createOneThingAIPlugin({ fetchImpl });
    await plugin.configure({ ...config, apiKey: key });
    try {
      const result = await plugin.execute(model, operation, input, { signal });
      // Upstream output is untrusted and could echo credentials.
      return { config, output: redactSecretValues({ model: model ?? config.defaultModel, operation, ...result }, [key]) };
    } catch (error) {
      // Input problems found before sending carry no code; their message is already plain and safe.
      if (!error.code) throw new Error(redactSecretValues(error.message, [key]));
      const safe = new Error(error.upstreamMessage ? `OneThingAI 请求失败（HTTP ${error.status}）：${redactSecretValues(error.upstreamMessage, [key])}`
        : error.code === 'CANCELLED' ? 'OneThingAI 请求已按用户要求取消。'
        : error.interrupted ? `OneThingAI 已返回响应（HTTP ${error.status}），但下载结果时连接中断。图片很可能已生成并计费，只是没有收到；不要自动重试，先告诉用户并询问是否再试。`
        : 'OneThingAI 请求失败，请检查模型参数、密钥权限和上游服务。');
      safe.code = error.code;
      safe.status = error.status;
      safe.brief = error.brief;
      safe.details = error.details ? redactSecretValues(sanitizeDebug(error.details, { maxStringLength: 200000 }), [key]) : undefined;
      throw safe;
    }
  }

  return {
    /** Housekeeping when a host connects: old temp media (24 h) and old developer logs (7 days). Never throws. */
    async cleanup() {
      try {
        const config = await settings.read();
        if (!config.saveToFolder) await cleanTempFolder(mediaFolder(config).path);
        await pruneLogs(join(settings.directory, 'logs'));
      } catch { /* best effort */ }
    },
    /** MCP content for a tool call: images shown inline, dev-mode log appended. */
    async respond(name, args = {}, { signal } = {}) {
      try {
        if (name === 'onethingai_video' || name === 'onethingai_video_status') {
          const { config, output } = name === 'onethingai_video' ? await runVideo(args) : await runVideoStatus(args);
          return await presentVideoResult(output, { imagesToAI: config.imagesToAI, saveToFolder: config.saveToFolder, saveFolder: config.saveFolder, tempFolder: config.tempFolder, developerMode: config.developerMode, logDirectory: join(settings.directory, 'logs'), fetchImpl });
        }
        if (name !== 'onethingai_image') return [{ type: 'text', text: JSON.stringify(await this.call(name, args)) }];
        const { config, output } = await runImage(args, signal);
        return await presentImageResult(output, { showImages: config.showImages, imagesToAI: config.imagesToAI, developerMode: config.developerMode, saveToFolder: config.saveToFolder, saveFolder: config.saveFolder, tempFolder: config.tempFolder, logDirectory: join(settings.directory, 'logs'), fetchImpl });
      } catch (error) {
        const failure = new Error(error.message); Object.assign(failure, { code: error.code, status: error.status, details: error.details });
        failure.content = await presentError(error, { logDirectory: join(settings.directory, 'logs'), developerMode: Boolean((await settings.read().catch(() => ({}))).developerMode) });
        throw failure;
      }
    },
    async call(name, args = {}) {
      if (name === 'onethingai_setup') {
        const { created, migrated } = await settings.ensure();
        const state = await status();
        let opened = false;
        if (args.openFile !== false) opened = await openFile(settings.path).catch(() => false);
        return {
          configPath: settings.path, created, migratedFromOldSettings: migrated, openedInEditor: opened,
          authConfigured: state.authConfigured, authSource: state.authSource && KEY_SOURCES[state.authSource],
          setupRequired: state.setupRequired, configError: state.configError,
          nextSteps: nextSteps({ ...state, exists: !created, opened }),
        };
      }
      if (name === 'onethingai_get_settings') {
        const state = await status();
        const base = {
          configPath: settings.path, configFileExists: state.exists, setupRequired: state.setupRequired, hostClient: hostClientName() || undefined,
          authConfigured: state.authConfigured, authSource: state.authSource && KEY_SOURCES[state.authSource],
          authentication: 'Authorization: Bearer <API_KEY>',
        };
        if (state.setupRequired) base.nextSteps = state.exists || state.configError ? nextSteps(state) : '尚未设置。请调用 onethingai_setup 创建配置文件，并引导用户把 API Key 粘贴进文件。';
        if (!state.config) return { ...base, configError: state.configError };
        return { ...state.config, ...base, configError: state.configError, resolvedEndpoints: resolveEndpoints(state.config), settingsSchema: CONFIG_SCHEMA,
          routingNote: '这是 Skill 的默认偏好，不是强制全局路由；始终尊重用户明确指定的其他工具。' };
      }
      if (name === 'onethingai_update_settings') { await settings.addMissingFields?.().catch(() => {}); return settings.update(args); }
      if (name === 'onethingai_video') return (await runVideo(args)).output;
      if (name === 'onethingai_video_status') return (await runVideoStatus(args)).output;
      if (name === 'onethingai_video_cancel') return runVideoCancel(args);
      if (name !== 'onethingai_image') throw new Error('未知 OneThingAI 工具');
      return (await runImage(args)).output;
    },
  };
}
