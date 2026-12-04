import { homedir } from 'node:os';
import { isAbsolute, join, win32 } from 'node:path';

/**
 * Default folders per operating system.
 * saveFolder: where media is kept permanently when saveToFolder is true.
 * tempFolder: where media is written only so the desktop app can display it; cleaned automatically.
 */
export function defaultFolders({ platform = process.platform, env = process.env, home = homedir() } = {}) {
  if (platform === 'win32') {
    const profile = env.USERPROFILE || home;
    const localAppData = env.LOCALAPPDATA || win32.join(profile, 'AppData', 'Local');
    return {
      saveFolder: win32.join(profile, 'Pictures', 'OneThingAI'),
      tempFolder: win32.join(localAppData, 'OneThingAI', 'Temp'),
    };
  }
  if (platform === 'darwin') {
    return {
      saveFolder: join(home, 'Pictures', 'OneThingAI'),
      tempFolder: join(home, 'Library', 'Caches', 'OneThingAI', 'temp'),
    };
  }
  const pictures = env.XDG_PICTURES_DIR && isAbsolute(env.XDG_PICTURES_DIR) ? env.XDG_PICTURES_DIR : join(home, 'Pictures');
  const cache = env.XDG_CACHE_HOME && isAbsolute(env.XDG_CACHE_HOME) ? env.XDG_CACHE_HOME : join(home, '.cache');
  return {
    saveFolder: join(pictures, 'OneThingAI'),
    tempFolder: join(cache, 'onethingai', 'temp'),
  };
}

/** Resolves a folder from config.json: empty means the default; ~ means the home folder. */
export function resolveFolder(value, fallback, home = homedir()) {
  const text = String(value ?? '').trim();
  if (!text) return fallback;
  if (text === '~') return home;
  if (text.startsWith('~/') || text.startsWith('~\\')) return join(home, text.slice(2));
  return text;
}

/** True for paths config.json may hold: empty, ~-based, or absolute on any OS. */
export function isAcceptableFolder(value) {
  const text = String(value ?? '').trim();
  return !text || text === '~' || text.startsWith('~/') || text.startsWith('~\\') || isAbsolute(text) || win32.isAbsolute(text);
}
