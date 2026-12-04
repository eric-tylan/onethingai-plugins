import { mkdir, readFile, writeFile, rename, unlink, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { validateConfig } from './config.js';

export function dataDirectory(env = process.env) {
  return env.ONETHINGAI_CONFIG_DIR || join(homedir(), '.config', 'onethingai-plugin');
}
export class SettingsStore {
  constructor(directory = dataDirectory()) { this.directory = directory; this.queue = Promise.resolve(); }
  async read() {
    try { return validateConfig(JSON.parse(await readFile(join(this.directory, 'settings.json'), 'utf8'))); }
    catch (error) { if (error.code === 'ENOENT') return validateConfig(); throw new Error('无法读取有效的 OneThingAI 设置，请检查本机 settings.json。'); }
  }
  update(patch) {
    const operation = this.queue.then(async () => {
      const allowed = ['defaultModel', 'enabledModels', 'developerMode', 'preferForAllImages'];
      if (!patch || typeof patch !== 'object' || Array.isArray(patch) || Object.keys(patch).some(key => !allowed.includes(key))) throw new Error('设置只接受默认模型、启用模型、Dev Mode 和默认图片工具偏好。');
      const config = validateConfig({ ...await this.read(), ...patch });
      await writePrivateFile(join(this.directory, 'settings.json'), JSON.stringify(config, null, 2) + '\n');
      return config;
    });
    this.queue = operation.catch(() => {});
    return operation;
  }
}
export async function writePrivateFile(path, content) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temp = `${path}.${randomUUID()}.tmp`;
  try { await writeFile(temp, content, { mode: 0o600, flag: 'wx' }); await rename(temp, path); }
  finally { await unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
}
export async function readApiKey({ env = process.env, directory = dataDirectory(env) } = {}) {
  let value = env.ONETHINGAI_API_KEY;
  if (!value) {
    const path = env.ONETHINGAI_API_KEY_FILE || join(directory, 'api-key');
    try {
      const info = await stat(path);
      if (process.platform !== 'win32' && (info.mode & 0o077)) throw new Error('密钥文件权限过宽，请设置为仅当前用户可读写 (chmod 600)。');
      value = await readFile(path, 'utf8');
    } catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
  }
  value = value.trim();
  if (!value || /[\r\n]/.test(value) || /^Bearer\s/i.test(value)) throw new Error('请输入原始 API Key，不要包含 Bearer 前缀或换行。');
  return value;
}
