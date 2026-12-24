// Turns service results into MCP content. Hosts such as Codex hand image blocks
// to the model, not the chat, so images are also saved to files and the model is
// told to put a ready-made Markdown image (file:// URL) into its reply.
import { mkdir, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defaultFolders, resolveFolder } from './folders.js';
import { pathToFileURL } from 'node:url';
import { makePreview, PREVIEW_SKIP_BYTES } from './preview.js';

const MAX_IMAGES = 8;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
// Results carry the saved file's address, not the image bytes: bytes cost tokens, many models cannot
// read images, and big results make hosts drop the connection ("MCP connection closed"). Bytes are
// added only where the user would otherwise not see the image (Claude apps) or when imagesToAI is on,
// never in WorkBuddy / CodeBuddy / DeepSeek Harness; images over 1 MB travel as a small JPEG preview,
// and nothing above 3.5 MB is ever sent (many models take at most 5 MB of base64).
export const MAX_INLINE_IMAGE_BYTES = 3.5 * 1024 * 1024;
export function hostNeedsImageData() { return /claude/i.test(hostClient); }
export function inlineImageAllowed(bytes, imagesToAI = false) {
  return !hostShowsLocalFiles() && (imagesToAI || hostNeedsImageData()) && bytes.length <= MAX_INLINE_IMAGE_BYTES;
}
// What is shown: images over 1 MB as a small JPEG preview (long side 1600 px); the original stays on
// disk and the reply links to its folder. Without a preview the original is shown.
let previewMaker = makePreview;
export function setPreviewMaker(fn) { previewMaker = fn || makePreview; }
export async function shownImage(image) {
  if (image.bytes.length <= PREVIEW_SKIP_BYTES) return image;
  return (await previewMaker(image.bytes, image.mimeType).catch(() => undefined)) ?? image;
}
/** The image data block for a result, when one is wanted and small enough. */
export function imageDataBlock(shown, imagesToAI = false) {
  if (!inlineImageAllowed(shown.bytes, imagesToAI)) return undefined;
  return { type: 'image', data: shown.bytes.toString('base64'), mimeType: shown.mimeType };
}
// Every reply ends with where the files are on the user's computer, in every host, with or without
// developer mode: plain text, last, after any developer log.
export function savedPathsLine(paths, permanent) {
  if (!paths.length) return undefined;
  const note = permanent ? '' : '（临时文件，24 小时后自动删除；要长期保留，可在配置文件中把 saveToFolder 改为 true）';
  return ['- 回复的最后（开发者日志之后）单独写出文件在电脑上的绝对路径，原样纯文本，不要做成链接，也不要放进代码块：',
    ...paths.map(path => `保存位置：${path}`), ...(note ? [note] : [])].join('\n');
}
function folderLine(folder) {
  return hostNeedsImageData() ? `📂 原图保存在：\`${folder}\`` : `[📂 打开原图所在文件夹](${localMediaLink(folder)})`;
}
const IMAGE_DATA_KEY = /^(b64_json|b64Json|base64)$/;
const DATA_URL = /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/is;

const TEMP_RETENTION_MS = 24 * 60 * 60 * 1000;
const MEDIA_FILE = /^onethingai-\d{8}-\d{6}-\d{3}-\d+(-preview)?\.[a-z0-9]+$/;

// WorkBuddy / CodeBuddy and DeepSeek Harness show Markdown images from plain local paths (C:/… or
// /Users/…) but not from file:// URLs; other hosts take file:// URLs. ONETHINGAI_IMAGE_LINKS=path|file overrides.
const PATH_LINK_HOSTS = /workbuddy|codebuddy|deepseek|dsh|harness|opencode/i;
let hostClient = '';
export function setHostClient(name) { hostClient = typeof name === 'string' ? name : ''; }
export function hostClientName() { return hostClient; }
function linkStyle(env = process.env) {
  const forced = String(env.ONETHINGAI_IMAGE_LINKS || '').trim().toLowerCase();
  return forced === 'path' || forced === 'file' ? forced : PATH_LINK_HOSTS.test(hostClient) ? 'path' : 'file';
}
// WorkBuddy / CodeBuddy show images from the local file themselves and refuse large tool results, so there the
// result carries the path only, never the image bytes (a 1024×1024 PNG is megabytes of base64).
export function hostShowsLocalFiles(env = process.env) { return linkStyle(env) === 'path'; }
export function localMediaLink(path, env = process.env) {
  const style = linkStyle(env);
  if (style === 'file') return pathToFileURL(path).href;
  const plain = path.replace(/\\/g, '/');
  return /[\s()<>]/.test(plain) ? `<${plain}>` : plain;
}

/** Permanent folder when saveToFolder is true, otherwise the temp folder (display only). */
export function mediaFolder({ saveToFolder = false, saveFolder, tempFolder } = {}) {
  const defaults = defaultFolders();
  return saveToFolder
    ? { path: resolveFolder(saveFolder, defaults.saveFolder), permanent: true }
    : { path: resolveFolder(tempFolder, defaults.tempFolder), permanent: false };
}

/** Deletes this plugin's own media files older than the retention period from the temp folder. */
export async function cleanTempFolder(folder, now = Date.now(), retentionMs = TEMP_RETENTION_MS) {
  let names;
  try { names = await readdir(folder); } catch { return 0; }
  let removed = 0;
  for (const name of names) {
    if (!MEDIA_FILE.test(name)) continue;
    const path = join(folder, name);
    try {
      const info = await stat(path);
      if (info.isFile() && now - info.mtimeMs > retentionMs) { await unlink(path); removed++; }
    } catch { /* already gone or locked */ }
  }
  return removed;
}

export async function presentImageResult(output, { showImages = true, imagesToAI = false, developerMode = false, saveToFolder = false, saveFolder, tempFolder, logDirectory, fetchImpl = globalThis.fetch, now = new Date() } = {}) {
  const images = Array.isArray(output?.result?.images) ? output.result.images : [];
  const stamp = timestamp(now);
  const saved = [];
  const blocks = [];
  const folder = mediaFolder({ saveToFolder, saveFolder, tempFolder });
  if (!folder.permanent) await cleanTempFolder(folder.path, now.getTime());
  // Without saveToFolder and without display there is nothing to write: nothing is saved.
  if (showImages || folder.permanent) {
    const directory = folder.path;
    for (const [index, image] of images.slice(0, MAX_IMAGES).entries()) {
      const loaded = await loadImage(image, fetchImpl).catch(() => undefined);
      if (!loaded) continue;
      const path = join(directory, `onethingai-${stamp}-${index + 1}.${EXTENSIONS[loaded.mimeType]}`);
      const shown = showImages ? await shownImage(loaded) : loaded;
      try {
        await mkdir(directory, { recursive: true });
        await writeFile(path, loaded.bytes);
        let shownPath = path;
        if (shown !== loaded) {
          // Previews live in the temp folder (cleaned after 24 hours), even when originals are kept.
          const previewDirectory = mediaFolder({ tempFolder }).path;
          const previewPath = join(previewDirectory, `onethingai-${stamp}-${index + 1}-preview.jpg`);
          try { await mkdir(previewDirectory, { recursive: true }); await writeFile(previewPath, shown.bytes); shownPath = previewPath; } catch { /* show the original */ }
        }
        saved.push({ index, path, permanent: folder.permanent, markdown: `![OneThingAI 图片 ${index + 1}](${localMediaLink(shownPath)})` });
      } catch { /* not saved: the URL below is still given */ }
      // Claude apps: when no preview could be made (Windows PowerShell slow or blocked), never send the full
      // multi-megabyte original inline; big results make the host drop the connection. The path is given instead.
      const previewMissing = shown === loaded && loaded.bytes.length > PREVIEW_SKIP_BYTES;
      if (showImages && !(previewMissing && hostNeedsImageData())) { const block = imageDataBlock(shown, imagesToAI); if (block) blocks.push(block); }
    }
  }
  const fullLog = output.debug ? formatDevLog(output.debug) : undefined;
  const logFile = fullLog ? await saveLog(fullLog, logDirectory, stamp, developerMode ? 'devlog' : 'calllog') : undefined;
  const devLog = developerMode ? fullLog : undefined;
  const devLogFile = developerMode ? logFile : undefined;

  const markdown = !showImages ? [] : images.map((image, index) => saved.find(item => item.index === index)?.markdown
    ?? (typeof image.url === 'string' && /^https:\/\//i.test(image.url) ? `![OneThingAI 图片 ${index + 1}](${image.url})` : undefined)).filter(Boolean);
  // Claude apps cannot show local files in a reply (broken image); they show the image data in the tool result.
  const shownInResult = hostNeedsImageData() && blocks.length > 0;
  // Claude apps with nothing to show in the result: local file links would only be broken images there.
  const notShown = hostNeedsImageData() && showImages && !blocks.length && saved.length > 0;
  if (shownInResult || notShown) markdown.splice(0, markdown.length, ...markdown.filter(line => /\]\(https:\/\//.test(line)));
  else if (markdown.length && saved.length) markdown.push(folderLine(folder.path));
  const instructions = replyInstructions({ markdown, showImages, notShown, imageCount: images.length, devLog, devLogFile, callLogFile: developerMode ? undefined : logFile, savedPaths: saved.map(item => item.path), permanent: folder.permanent, shownInResult, aiSeesImages: blocks.length > 0 });
  const summary = {
    model: output.model,
    operation: output.operation,
    imageCount: images.length,
    images: images.map((image, index) => ({
      index: index + 1,
      savedTo: saved.find(item => item.index === index && item.permanent)?.path,
      tempFile: saved.find(item => item.index === index && !item.permanent)?.path,
      url: typeof image.url === 'string' && !image.url.startsWith('data:') ? image.url : undefined,
      size: image.size, revisedPrompt: image.revisedPrompt, name: image.name, zIndex: image.zIndex,
      textRecognition: image.textRecognition,
    })),
    usage: output.result?.usage,
    provisional: output.result?.provisional || undefined,
  };
  const content = [{ type: 'text', text: instructions }, { type: 'text', text: JSON.stringify(stripImageData(summary), null, 2) }, ...blocks];
  if (devLog) content.push({ type: 'text', text: devLog });
  return content;
}

function replyInstructions({ markdown, showImages, notShown = false, imageCount, devLog, devLogFile, callLogFile, savedPaths = [], permanent = false, shownInResult = false, aiSeesImages = true }) {
  const lines = ['【回复要求｜请严格照做】'];
  if (!imageCount) lines.push('- 接口没有返回图片，如实告诉用户。');
  else if (shownInResult) {
    lines.push('- 图片已在工具结果里显示给用户。回复里不要放 Markdown 图片或本地文件链接（这里显示不了，只会出现坏图标）。');
    if (markdown.length) lines.push('- 下面是网络链接，可以原样放进回复：', ...markdown);
  } else if (notShown) {
    lines.push('- 图片已生成并保存，但太大且无法生成预览，不能在对话里直接显示。告诉用户这一点，并给出下面的文件路径，请他在电脑上打开查看。不要放 Markdown 图片或本地文件链接（这里只会显示坏图标）。');
    if (markdown.length) lines.push('- 下面是网络链接，可以原样放进回复：', ...markdown);
  } else if (markdown.length) {
    lines.push(`- 用户只有在你的回复里看到下面的 Markdown 才能看到图片（工具结果里的图片用户看不到）。把下面每一行原样放进回复，单独成行，不要改写路径：`, ...markdown);
    if (markdown.filter(line => line.startsWith('!')).length < imageCount) lines.push('- 部分图片无法保存或显示，请说明并附上结果中的 url。');
  } else lines.push(showImages ? '- 图片无法保存，也没有可用链接，请如实说明。' : '- showImages 已关闭：只把结果中的 url 告诉用户。');
  if (imageCount && !aiSeesImages) lines.push('- 本结果只有图片地址，你看不到图片内容：不要描述或评价图里画了什么；用户想让你检查图片时，请他把图片发给你，或在配置中开启 imagesToAI。');
  if (devLog) lines.push('- 开发者模式已开启：在回复末尾，用一个代码块原样输出本结果最后一个文本块（“OneThingAI 开发者模式：请求与响应”），不要删减、改写或总结。' + (devLogFile ? `并附上日志文件：${pathToFileURL(devLogFile).href}` : ''));
  if (callLogFile) lines.push(selfCheckLine(callLogFile));
  if (!shownInResult && !notShown) lines.push('- 不要声称图片“已显示在上方”，除非你已在回复中放入上面的 Markdown。');
  const pathsLine = savedPathsLine(savedPaths, permanent);
  if (pathsLine) lines.push(pathsLine);
  return lines.join('\n');
}

const LOG_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const LOG_FILE = /^(devlog|calllog)-\d{8}-\d{6}-\d{3}\.txt$/;
const CALL_LOG_RETENTION_MS = 24 * 60 * 60 * 1000;

/** Deletes this plugin's developer logs older than seven days. */
export async function pruneLogs(directory, now = Date.now(), retentionMs = LOG_RETENTION_MS) {
  if (!directory) return 0;
  let names;
  try { names = await readdir(directory); } catch { return 0; }
  let removed = 0;
  for (const name of names) {
    if (!LOG_FILE.test(name)) continue;
    try {
      const info = await stat(join(directory, name));
      if (info.isFile() && now - info.mtimeMs > (name.startsWith('calllog-') ? Math.min(retentionMs, CALL_LOG_RETENTION_MS) : retentionMs)) { await unlink(join(directory, name)); removed++; }
    } catch { /* already gone or locked */ }
  }
  return removed;
}

async function saveLog(text, directory, stamp, kind = 'devlog') {
  if (!directory) return undefined;
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const path = join(directory, `${kind}-${stamp}.txt`);
    await writeFile(path, text + '\n', { mode: 0o600 });
    await pruneLogs(directory);
    return path;
  } catch { return undefined; }
}

function selfCheckLine(file) {
  return `- 本次完整的请求与响应已存到：${file}（24 小时后自动删除）。结果与预期不符或出错时，先读取这个文件找出原因再自行纠正；不要把它贴进回复，也不必告诉用户。`;
}

function timestamp(date) {
  const pad = (n, width = 2) => String(n).padStart(width, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}-${pad(date.getMilliseconds(), 3)}`;
}

export async function presentError(error, { logDirectory, developerMode = true, now = new Date() } = {}) {
  const content = [{ type: 'text', text: JSON.stringify({ error: error.message, code: error.code, status: error.status, upstream: error.brief }) }];
  if (error.details && !developerMode) {
    const file = await saveLog(formatDevLog(error.details), logDirectory, timestamp(now), 'calllog');
    if (file) content.unshift({ type: 'text', text: '【回复要求｜请严格照做】\n' + selfCheckLine(file) });
  } else if (error.details) {
    const log = formatDevLog(error.details);
    const file = await saveLog(log, logDirectory, timestamp(now));
    content.unshift({ type: 'text', text: '【回复要求｜请严格照做】\n- 开发者模式已开启：向用户说明失败原因后，在回复末尾用一个代码块原样输出本结果最后一个文本块（请求与响应），不要删减、改写或总结。' + (file ? `并附上日志文件：${pathToFileURL(file).href}` : '') });
    content.push({ type: 'text', text: log });
  }
  return content;
}

const EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

async function loadImage(image, fetchImpl) {
  const inline = typeof image.b64Json === 'string' ? image.b64Json : typeof image.b64_json === 'string' ? image.b64_json : undefined;
  const dataUrl = typeof image.url === 'string' ? image.url.match(DATA_URL) : null;
  if (inline || dataUrl) {
    const match = inline ? inline.match(DATA_URL) : dataUrl;
    const bytes = Buffer.from((match ? match[2] : inline).replace(/\s+/g, ''), 'base64');
    return checked(bytes, match?.[1]?.toLowerCase() ?? mimeFromFormat(image.outputFormat));
  }
  if (typeof image.url !== 'string' || !/^https:\/\//i.test(image.url) || typeof fetchImpl !== 'function') return undefined;
  const response = await fetchImpl(image.url, { redirect: 'follow', signal: AbortSignal.timeout(60000) });
  if (!response.ok || (response.url && !/^https:\/\//i.test(response.url))) return undefined;
  if (Number(response.headers?.get?.('content-length')) > MAX_IMAGE_BYTES) return undefined;
  const bytes = Buffer.from(await response.arrayBuffer());
  const declared = String(response.headers?.get?.('content-type') ?? '').split(';')[0].trim().toLowerCase();
  return checked(bytes, declared);
}

// Only real PNG/JPEG/WebP/GIF bytes are saved or shown, whatever the server claims.
function checked(bytes, declared) {
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES) return undefined;
  const mimeType = sniffMime(bytes);
  if (!mimeType) return undefined;
  return { bytes, mimeType: mimeType ?? declared };
}

function sniffMime(bytes) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (bytes.length >= 6 && bytes.toString('ascii', 0, 3) === 'GIF') return 'image/gif';
  return undefined;
}

function mimeFromFormat(format) {
  const value = String(format ?? '').toLowerCase();
  return { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[value];
}

function stripImageData(value) {
  if (Array.isArray(value)) return value.map(stripImageData);
  if (value && typeof value === 'object') {
    const result = {};
    for (const [key, item] of Object.entries(value)) {
      if (item === undefined) continue;
      result[key] = IMAGE_DATA_KEY.test(key) && typeof item === 'string' ? `[图片数据 ${item.length} 字符，已省略]` : stripImageData(item);
    }
    return result;
  }
  if (typeof value === 'string' && DATA_URL.test(value)) return `[图片数据 ${value.length} 字符，已省略]`;
  return value;
}

/** Developer-mode log: every request/response header and body (secrets redacted, image data omitted). */
export function formatDevLog(debug = {}) {
  if (Array.isArray(debug)) return debug.filter(Boolean).map(formatDevLog).join('\n\n');
  const lines = [`===== OneThingAI 开发者模式：请求与响应${debug.label ? `｜${debug.label}` : ''} =====`];
  const { request, response, error, timing } = debug;
  if (request) {
    lines.push('', `▶ 请求${timing?.startedAt ? `（${timing.startedAt}）` : ''}`, `${request.method ?? ''} ${request.url ?? ''}`.trim(), '请求头：');
    lines.push(...headerLines(request.headers));
    if (request.contentNote) lines.push(`  (${request.contentNote})`);
    lines.push('请求体：', formatBody(request.body));
  }
  if (response) {
    lines.push('', `◀ 响应：HTTP ${response.status}${timing?.durationMs !== undefined ? `（耗时 ${timing.durationMs} ms）` : ''}`, '响应头：');
    lines.push(...headerLines(response.headers));
    lines.push('响应体：', formatBody(response.body));
  }
  if (error) {
    lines.push('', `✖ ${response ? '下载响应时连接中断' : '网络错误'}${timing?.durationMs !== undefined ? `（耗时 ${timing.durationMs} ms）` : ''}：${error.name ?? 'Error'}: ${error.message ?? ''}`);
    if (error.cause) lines.push(`  原因：${error.cause}`);
    if (response) lines.push('  上游已返回响应头，任务很可能已执行并计费；排查时把上面的 x-request-id 提供给 OneThingAI。');
  }
  lines.push('', '（Authorization 等密钥已隐藏；图片 base64 数据已省略。）');
  return lines.join('\n');
}

function headerLines(headers) {
  const entries = Object.entries(headers ?? {});
  return entries.length ? entries.map(([key, value]) => `  ${key}: ${value}`) : ['  （无）'];
}

function formatBody(body) {
  if (body === undefined || body === null || body === '') return '  （空）';
  if (typeof body === 'string') return body.split('\n').map(line => `  ${line}`).join('\n');
  return JSON.stringify(body, null, 2).split('\n').map(line => `  ${line}`).join('\n');
}

const MAX_VIDEO_BYTES = 500 * 1024 * 1024;

/** Video results: finished videos are downloaded and linked (Codex cannot play them inline); running tasks get follow-up instructions. */
export async function presentVideoResult(output, { imagesToAI = false, saveToFolder = false, saveFolder, tempFolder, developerMode = false, logDirectory, fetchImpl = globalThis.fetch, now = new Date() } = {}) {
  const task = output.task;
  const folder = mediaFolder({ saveToFolder, saveFolder, tempFolder });
  if (!folder.permanent) await cleanTempFolder(folder.path, now.getTime());
  const stamp = timestamp(now);
  const lines = ['【回复要求｜请严格照做】'];
  const blocks = [];
  const videoPaths = [];
  const summary = { model: output.model, taskId: task.taskId, status: task.status, seed: task.seed, draft: task.draft, progress: task.progress, duration: task.duration, resolution: task.resolution, ratio: task.ratio, framesPerSecond: task.framesPerSecond, generateAudio: task.generateAudio, usage: task.usage };
  if (task.status === 'succeeded') {
    const video = task.videoUrl ? await saveRemote(task.videoUrl, folder.path, `onethingai-${stamp}-1`, fetchImpl, 'video') : undefined;
    summary.videoUrl = task.videoUrl;
    summary[folder.permanent ? 'savedTo' : 'tempFile'] = video?.path;
    lines.push('- 视频已生成。桌面应用不能在对话中直接播放视频，把下面的链接原样放进回复，用户点击即可打开：');
    if (video) lines.push(`[▶ 打开视频（${describe(task)}）](${localMediaLink(video.path)})`);
    if (task.videoUrl) lines.push(`[下载视频](${task.videoUrl})`);
    if (!video && !task.videoUrl) lines.push('（上游没有返回视频地址，请如实告诉用户。）');
    if (video) videoPaths.push(video.path);
    if (task.lastFrameUrl) {
      const frame = await saveRemote(task.lastFrameUrl, folder.path, `onethingai-${stamp}-2`, fetchImpl, 'image');
      summary.lastFrameUrl = task.lastFrameUrl;
      if (frame) {
        const block = imageDataBlock(await shownImage(frame), imagesToAI);
        if (block) blocks.push(block);
        if (hostNeedsImageData() && block) lines.push('- 尾帧图片已在工具结果里显示给用户，回复里不要放它的 Markdown 图片。');
        else lines.push('- 尾帧图片：把这行也原样放进回复：', `![视频尾帧](${localMediaLink(frame.path)})`);
        videoPaths.push(frame.path);
      }
    }
  } else if (task.status === 'cancelled') {
    lines.push(`- 这个视频任务已被取消（任务 ID：${task.taskId}），如实告诉用户。`);
  } else {
    const percent = typeof task.progress === 'number' ? `，进度约 ${Math.round(task.progress <= 1 ? task.progress * 100 : task.progress)}%` : '';
    lines.push(
      `- 视频还在生成中（状态：${task.status === 'queued' ? '排队中' : '生成中'}${percent}）。任务 ID：${task.taskId}`,
      `- 告诉用户视频还在生成，并给出任务 ID。之后调用 onethingai_video_status 继续查询，参数 task_id 为 "${task.taskId}"，model 为 "${output.model}"（必须与创建时相同）；用户要求时或你还在同一轮工作时可以直接继续查询。`,
      '- 不要重新调用 onethingai_video 创建新任务：那会再次计费。',
    );
  }
  if (output.upstream?.length) { summary.upstream = output.upstream; lines.push(`- 上游原始响应摘要：${output.upstream.join('；')}。插件的判断（例如“生成中”）与这里的上游状态不一致时，以上游为准，并如实告诉用户。`); }
  const fullLog = output.debug?.length ? formatDevLog(output.debug) : undefined;
  const logFile = fullLog ? await saveLog(fullLog, logDirectory, stamp, developerMode ? 'devlog' : 'calllog') : undefined;
  const devLog = developerMode ? fullLog : undefined;
  const devLogFile = developerMode ? logFile : undefined;
  if (!developerMode && logFile) lines.push(selfCheckLine(logFile));
  if (devLog) lines.push('- 开发者模式已开启：在回复末尾，用一个代码块原样输出本结果最后一个文本块（请求与响应），不要删减、改写或总结。' + (devLogFile ? `并附上日志文件：${pathToFileURL(devLogFile).href}` : ''));
  const pathsLine = savedPathsLine(videoPaths, folder.permanent);
  if (pathsLine) lines.push(pathsLine);
  const content = [{ type: 'text', text: lines.join('\n') }, { type: 'text', text: JSON.stringify(stripImageData(summary), null, 2) }, ...blocks];
  if (devLog) content.push({ type: 'text', text: devLog });
  return content;
}

function describe(task) {
  return [task.duration > 0 ? `${task.duration} 秒` : undefined, task.resolution, task.ratio].filter(Boolean).join('，') || 'MP4';
}

async function saveRemote(url, directory, base, fetchImpl, kind) {
  try {
    if (!/^https:\/\//i.test(url) || typeof fetchImpl !== 'function') return undefined;
    const response = await fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(300000) });
    if (!response.ok || (response.url && !/^https:\/\//i.test(response.url))) return undefined;
    const limit = kind === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
    if (Number(response.headers?.get?.('content-length')) > limit) return undefined;
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!bytes.length || bytes.length > limit) return undefined;
    let mimeType; let extension;
    if (kind === 'video') {
      if (bytes.toString('ascii', 4, 8) === 'ftyp') { mimeType = 'video/mp4'; extension = bytes.toString('ascii', 8, 10) === 'qt' ? 'mov' : 'mp4'; }
      else if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) { mimeType = 'video/webm'; extension = 'webm'; }
      else return undefined;
    } else {
      mimeType = sniffMime(bytes); if (!mimeType) return undefined; extension = EXTENSIONS[mimeType];
    }
    await mkdir(directory, { recursive: true });
    const path = join(directory, `${base}.${extension}`);
    await writeFile(path, bytes);
    return { path, bytes, mimeType };
  } catch { return undefined; }
}
