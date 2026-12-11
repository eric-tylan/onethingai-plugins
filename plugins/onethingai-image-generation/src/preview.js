// Small JPEG previews for image data put into tool results (Claude apps, imagesToAI).
// The original stays on disk and every link points to it; only the preview travels in the result.
// Uses tools the system already has: sips on macOS, PowerShell + System.Drawing on Windows.
// Returns undefined when no preview can be made; callers then fall back.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const PREVIEW_MAX_SIDE = 1600;
// Images up to this size are sent as they are: already small, no preview needed.
export const PREVIEW_SKIP_BYTES = 1024 * 1024;

function run(command, args) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { timeout: 20000, windowsHide: true }, (error) => (error ? reject(error) : resolve()));
  });
}

const WINDOWS_SCRIPT = `
param($in, $out, $max)
Add-Type -AssemblyName System.Drawing
$src = [System.Drawing.Image]::FromFile($in)
try {
  $scale = [Math]::Min(1.0, [double]$max / [Math]::Max($src.Width, $src.Height))
  $w = [int][Math]::Max(1, [Math]::Round($src.Width * $scale)); $h = [int][Math]::Max(1, [Math]::Round($src.Height * $scale))
  $bmp = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.Clear([System.Drawing.Color]::White)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.DrawImage($src, 0, 0, $w, $h)
  $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
  $params = New-Object System.Drawing.Imaging.EncoderParameters 1
  $params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), 80L
  $bmp.Save($out, $codec, $params)
  $g.Dispose(); $bmp.Dispose()
} finally { $src.Dispose() }
`;

/** { bytes, mimeType } of a JPEG preview (long side ≤ 1600 px), or undefined. */
export async function makePreview(bytes, mimeType, { platform = process.platform } = {}) {
  if (platform !== 'darwin' && platform !== 'win32') return undefined;
  let directory;
  try {
    directory = await mkdtemp(join(tmpdir(), 'onethingai-preview-'));
    const input = join(directory, `in.${mimeType === 'image/jpeg' ? 'jpg' : mimeType === 'image/webp' ? 'webp' : mimeType === 'image/gif' ? 'gif' : 'png'}`);
    const output = join(directory, 'preview.jpg');
    await writeFile(input, bytes);
    if (platform === 'darwin') {
      await run('/usr/bin/sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '80', '-Z', String(PREVIEW_MAX_SIDE), input, '--out', output]);
    } else {
      const script = join(directory, 'preview.ps1');
      await writeFile(script, WINDOWS_SCRIPT, 'utf8');
      await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, input, output, String(PREVIEW_MAX_SIDE)]);
    }
    const preview = await readFile(output);
    // Must be a real JPEG and actually smaller.
    if (preview.length < 4 || preview[0] !== 0xff || preview[1] !== 0xd8 || preview.length >= bytes.length) return undefined;
    return { bytes: preview, mimeType: 'image/jpeg' };
  } catch {
    return undefined;
  } finally {
    if (directory) await rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}
