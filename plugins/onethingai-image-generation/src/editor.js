import { spawn } from 'node:child_process';

/**
 * Opens a file in the user's ordinary text editor (TextEdit, Notepad, or the
 * desktop default on Linux). No shell is involved. Resolves true if an editor started.
 */
export function openInEditor(path, platform = process.platform) {
  const [command, args] = platform === 'darwin' ? ['open', ['-t', path]]
    : platform === 'win32' ? ['notepad.exe', [path]]
      : ['xdg-open', [path]];
  return new Promise((resolve) => {
    let child;
    try { child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: false }); } catch { resolve(false); return; }
    child.once('error', () => resolve(false));
    child.once('spawn', () => { child.unref(); resolve(true); });
  });
}
