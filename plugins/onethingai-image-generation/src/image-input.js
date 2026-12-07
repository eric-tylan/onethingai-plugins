// Turns the image arguments an agent can send (local path, file:// URL, https URL,
// data URL) into real image bytes, so edit endpoints receive an uploaded file.
import { readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAX_INPUT_IMAGE_BYTES = 25 * 1024 * 1024;
const DATA_URL = /^data:(image\/[a-z0-9.+-]+);base64,(.*)$/is;
const EXTENSIONS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };

/** Returns { data, contentType, filename, size, source } for one image argument. */
export async function loadImageInput(value, { fetchImpl = globalThis.fetch, home = homedir(), maxBytes = MAX_INPUT_IMAGE_BYTES } = {}) {
  const limit = maxBytes;
  if (typeof value !== 'string' || !value.trim()) throw new Error('图片参数必须是本机文件路径、file:// 链接、https 链接或 data URL');
  const text = value.trim();
  const dataUrl = text.match(DATA_URL);
  if (dataUrl) return checked(Buffer.from(dataUrl[2].replace(/\s+/g, ''), 'base64'), 'image', 'data URL', limit);
  if (/^https:\/\//i.test(text)) {
    if (typeof fetchImpl !== 'function') throw new Error('无法下载图片');
    const response = await fetchImpl(text, { redirect: 'follow', signal: AbortSignal.timeout(60000) });
    if (!response.ok) throw new Error(`下载图片失败（HTTP ${response.status}）：${text}`);
    if (response.url && !/^https:\/\//i.test(response.url)) throw new Error('图片链接被重定向到非 https 地址');
    if (Number(response.headers?.get?.('content-length')) > limit) throw new Error(`图片超过 ${limit / 1024 / 1024} MB`);
    const name = basename(new URL(response.url || text).pathname) || 'image';
    return checked(Buffer.from(await response.arrayBuffer()), name, text, limit);
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text) && !/^file:\/\//i.test(text)) throw new Error('图片链接只支持 https:// 或 file://');
  const path = toLocalPath(text, home);
  let info;
  try { info = await stat(path); } catch { throw new Error(`找不到图片文件：${path}`); }
  if (!info.isFile()) throw new Error(`不是文件：${path}`);
  if (info.size > limit) throw new Error(`图片超过 ${limit / 1024 / 1024} MB`);
  return checked(await readFile(path), basename(path), path, limit);
}

function toLocalPath(text, home) {
  if (/^file:\/\//i.test(text)) return fileURLToPath(text);
  if (text === '~') return home;
  if (text.startsWith('~/') || text.startsWith('~\\')) return join(home, text.slice(2));
  if (isAbsolute(text) || win32.isAbsolute(text)) return text;
  throw new Error(`图片路径必须是完整路径（如 /Users/你/Pictures/a.png 或 C:\\Users\\你\\Pictures\\a.png）：${text}`);
}

// Only real PNG/JPEG/WebP/GIF bytes are ever uploaded, whatever the path or server claims.
function checked(bytes, name, source, limit = MAX_INPUT_IMAGE_BYTES) {
  if (!bytes.length) throw new Error('图片文件是空的');
  if (bytes.length > limit) throw new Error(`图片超过 ${limit / 1024 / 1024} MB`);
  const contentType = sniff(bytes);
  if (!contentType) throw new Error(`不是支持的图片格式（PNG、JPEG、WebP、GIF）：${source}`);
  const base = String(name).replace(/\.[^.]*$/, '') || 'image';
  return { data: bytes, contentType, filename: `${base}.${EXTENSIONS[contentType]}`, size: bytes.length, source };
}

function sniff(bytes) {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (bytes.length >= 6 && bytes.toString('ascii', 0, 3) === 'GIF') return 'image/gif';
  return undefined;
}

export const MAX_INPUT_MEDIA_BYTES = 50 * 1024 * 1024;

/**
 * For video tasks: links (https, asset://) and data URLs pass through; local files and
 * file:// links are read, checked by content and turned into { dataUrl, debug }.
 * kind is 'image', 'video' or 'audio'.
 */
export async function loadMediaForVideo(value, kind, { fetchImpl, home = homedir() } = {}) {
  if (typeof value === 'string' && /^(https:\/\/|asset:\/\/|data:)/i.test(value.trim())) return value.trim();
  if (kind === 'image') {
    const image = await loadImageInput(value, { fetchImpl, home, maxBytes: 30 * 1024 * 1024 });
    return { dataUrl: `data:${image.contentType};base64,${image.data.toString('base64')}`, debug: { mediaType: image.contentType, bytes: image.size, content: '[image bytes omitted]', source: image.source } };
  }
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${kind === 'video' ? '视频' : '音频'}参数必须是本机文件路径、file:// 链接、https:// 链接、asset://素材ID 或 data URL`);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value.trim()) && !/^file:\/\//i.test(value.trim())) throw new Error(`${kind === 'video' ? '视频' : '音频'}链接只支持 https://、asset:// 或 file://`);
  const path = toLocalPath(value.trim(), home);
  let info;
  try { info = await stat(path); } catch { throw new Error(`找不到文件：${path}`); }
  if (!info.isFile()) throw new Error(`不是文件：${path}`);
  if (info.size > MAX_INPUT_MEDIA_BYTES) throw new Error(`${kind === 'video' ? '视频' : '音频'}文件超过 50 MB，请改用 https 链接或素材库 asset://`);
  const bytes = await readFile(path);
  const mediaType = kind === 'video' ? sniffVideo(bytes) : sniffAudio(bytes);
  if (!mediaType) throw new Error(kind === 'video' ? `不是支持的视频格式（MP4、MOV、WebM、AVI）：${path}` : `不是支持的音频格式（MP3、WAV、M4A、AAC、OGG、FLAC）：${path}`);
  return { dataUrl: `data:${mediaType};base64,${bytes.toString('base64')}`, debug: { mediaType, bytes: bytes.length, content: '[media bytes omitted]', source: path } };
}

function sniffVideo(bytes) {
  if (bytes.length >= 12 && bytes.toString('ascii', 4, 8) === 'ftyp') return bytes.toString('ascii', 8, 10) === 'qt' ? 'video/quicktime' : 'video/mp4';
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'video/webm';
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 11) === 'AVI') return 'video/x-msvideo';
  return undefined;
}

function sniffAudio(bytes) {
  if (bytes.length >= 3 && bytes.toString('ascii', 0, 3) === 'ID3') return 'audio/mpeg';
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xf6) === 0xf0) return 'audio/aac';
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WAVE') return 'audio/wav';
  if (bytes.length >= 12 && bytes.toString('ascii', 4, 8) === 'ftyp') return 'audio/mp4';
  if (bytes.length >= 4 && bytes.toString('ascii', 0, 4) === 'OggS') return 'audio/ogg';
  if (bytes.length >= 4 && bytes.toString('ascii', 0, 4) === 'fLaC') return 'audio/flac';
  return undefined;
}
