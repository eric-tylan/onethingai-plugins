#!/usr/bin/env node
// Builds the plugin folders that other hosts install from the Codex plugin (plugins/onethingai-image-generation).
// Run after `npm run build` in the Codex plugin.
//
//   node scripts/sync-plugins.mjs                       writes claude/onethingai-media (Claude, in this repo)
//   node scripts/sync-plugins.mjs --workbuddy <dir>     also writes the WorkBuddy repo (eric-tylan/onethingai-workbuddy) checked out at <dir>
//   node scripts/sync-plugins.mjs --opencode <dir>      also writes the OpenCode repo (eric-tylan/onethingai-opencode) checked out at <dir>
//   add --check                                         only reports folders that are out of date
//
// Each folder holds everything it runs (the prebuilt MCP server and the skill), because hosts copy the folder.
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(repo, 'plugins', 'onethingai-image-generation');
const args = process.argv.slice(2);
const check = args.includes('--check');
const wbIndex = args.indexOf('--workbuddy');
const workbuddyRepo = wbIndex >= 0 ? resolve(args[wbIndex + 1] || '') : null;
if (wbIndex >= 0 && !args[wbIndex + 1]) { console.error('--workbuddy needs the folder of the WorkBuddy repo'); process.exit(2); }
const ocIndex = args.indexOf('--opencode');
const opencodeRepo = ocIndex >= 0 ? resolve(args[ocIndex + 1] || '') : null;
if (ocIndex >= 0 && !args[ocIndex + 1]) { console.error('--opencode needs the folder of the OpenCode repo'); process.exit(2); }
const pkg = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));
const json = (value) => Buffer.from(JSON.stringify(value, null, 2) + '\n');

const tree = (from, to, files) => {
  for (const name of readdirSync(from)) {
    const path = join(from, name);
    if (statSync(path).isDirectory()) tree(path, join(to, name), files);
    else files.set(join(to, name), readFileSync(path));
  }
};

const manifest = json({
  name: 'onethingai-media',
  version: pkg.version,
  description: 'OneThingAI 多媒体生成：生成和编辑图片、生成视频（OIM、Gemini、Seedream、Seedance、MiniMax、通义万相）。首次对话引导设置，单一配置文件包含密钥与全部设置。',
  author: { name: 'eric-tylan' },
  homepage: 'https://github.com/eric-tylan/onethingai-plugins',
  keywords: ['onethingai', 'image', 'video', 'seedream', 'seedance'],
});
// Claude, WorkBuddy and CodeBuddy all expand ${CLAUDE_PLUGIN_ROOT}. timeout (ms) covers one call:
// a request of up to 6 minutes (requestTimeoutSeconds) plus a video wait of up to 6 more.
const WORKBUDDY_MCP_DESCRIPTION = 'OneThingAI 多媒体生成：默认的出图、改图和生成视频工具（onethingai_image、onethingai_video），以及 OneThingAI 设置。';
// Claude: ONETHINGAI_NODE (full path to node, e.g. set in ~/.claude/settings.json "env") overrides plain "node";
// Claude Code expands ${VAR:-default} in MCP commands. Other hosts keep their own configuration below.
const mcp = json({ mcpServers: { onethingai: { type: 'stdio', command: '${ONETHINGAI_NODE:-node}', args: ['${CLAUDE_PLUGIN_ROOT}/dist/server.cjs'], timeout: 900000 } } });
// Claude only: Node finders and a SKILL.md section telling Claude what to do when the tools are missing.
const claudeExtras = join(repo, 'claude-extras');
const claudeSkill = Buffer.concat([readFileSync(join(source, 'skills', 'onethingai-media-generation', 'SKILL.md')), readFileSync(join(claudeExtras, 'SKILL-claude.md'))]);
// WorkBuddy / CodeBuddy show Markdown images from plain paths, not file:// URLs (the server also detects them by name).
// alwaysLoad true / defer_loading false: WorkBuddy / CodeBuddy defer MCP servers unless told otherwise, so a new
// conversation's first turn would not see the tools; these make the first prompt wait for the server and load its tools.
const mcpWorkBuddy = json({ mcpServers: { onethingai: { type: 'stdio', description: WORKBUDDY_MCP_DESCRIPTION, command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/dist/server.cjs'], env: { ONETHINGAI_IMAGE_LINKS: 'path' }, alwaysLoad: true, defer_loading: false, timeout: 900000 } } });

const pluginFiles = (prefix, extra) => {
  const files = new Map();
  tree(join(source, 'dist'), join(prefix, 'dist'), files);
  tree(join(source, 'skills'), join(prefix, 'skills'), files);
  for (const [path, bytes] of extra) files.set(join(prefix, path), bytes);
  return files;
};

// The skill alone, zipped with SKILL.md at the top, for WorkBuddy's 技能 → 上传技能. Fixed timestamps keep it reproducible.
const skillZip = () => {
  const work = mkdtempSync(join(tmpdir(), 'onethingai-skill-'));
  try {
    const names = [];
    const copy = (from, rel) => {
      for (const name of readdirSync(from).sort()) {
        const path = join(from, name);
        const to = join(work, rel, name);
        if (statSync(path).isDirectory()) { mkdirSync(to, { recursive: true }); copy(path, join(rel, name)); }
        else { writeFileSync(to, readFileSync(path)); names.push(join(rel, name)); }
      }
    };
    copy(join(source, 'skills', 'onethingai-media-generation'), '');
    const stamp = new Date('2026-01-01T00:00:00Z');
    for (const name of names) utimesSync(join(work, name), stamp, stamp);
    execFileSync('zip', ['-q', '-X', '-D', join(work, 'skill.zip'), ...names], { cwd: work, env: { ...process.env, TZ: 'UTC' } });
    return readFileSync(join(work, 'skill.zip'));
  } finally { rmSync(work, { recursive: true, force: true }); }
};

const targets = [];

// Claude (desktop app and Claude Code), installed from this repo's .claude-plugin/marketplace.json.
targets.push({ label: 'claude/onethingai-media', root: join(repo, 'claude', 'onethingai-media'), files: pluginFiles('', [
  [join('.claude-plugin', 'plugin.json'), manifest],
  ['.mcp.json', mcp],
  [join('skills', 'onethingai-media-generation', 'SKILL.md'), claudeSkill],
  [join('skills', 'onethingai-media-generation', 'scripts', 'find-node.sh'), readFileSync(join(claudeExtras, 'find-node.sh'))],
  [join('skills', 'onethingai-media-generation', 'scripts', 'find-node.ps1'), readFileSync(join(claudeExtras, 'find-node.ps1'))],
  [join('skills', 'onethingai-media-generation', 'scripts', 'diagnose.sh'), readFileSync(join(claudeExtras, 'diagnose.sh'))],
  [join('skills', 'onethingai-media-generation', 'scripts', 'diagnose.ps1'), readFileSync(join(claudeExtras, 'diagnose.ps1'))],
]) });

if (workbuddyRepo) {
  // WorkBuddy reads .workbuddy-plugin/plugin.json and mcp.json; CodeBuddy reads .claude-plugin/plugin.json and .mcp.json.
  const files = pluginFiles('onethingai-media', [
    [join('.workbuddy-plugin', 'plugin.json'), manifest],
    [join('.claude-plugin', 'plugin.json'), manifest],
    ['mcp.json', mcpWorkBuddy],
    ['.mcp.json', mcpWorkBuddy],
    [join('ai.workbuddy', 'assets', 'icon.svg'), Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#2563EB"/>' +
      '<rect x="12" y="16" width="26" height="20" rx="3" fill="none" stroke="#fff" stroke-width="3"/><circle cx="20" cy="23" r="3" fill="#fff"/>' +
      '<path d="M14 34l8-7 6 5 4-3 6 5" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>' +
      '<path d="M34 38l18 10-18 10z" fill="#fff"/></svg>\n')],
  ]);
  // Windows launcher for WorkBuddy's custom connector: finds node.exe even when "node" is not on the PATH
  // that WorkBuddy hands to connectors (a GUI app often misses PATH changes, nvm/Volta/scoop installs, etc.).
  // ONETHINGAI_NODE (a full path to node.exe, e.g. set in the connector's env) wins over everything else.
  files.set(join('onethingai-media', 'start.cmd'), Buffer.from([
    '@echo off',
    'rem Starts the OneThingAI MCP server. Finds node.exe even when "node" is not on PATH.',
    'rem Set ONETHINGAI_NODE to the full path of node.exe to choose one yourself.',
    'setlocal',
    'rem WorkBuddy shows images from plain paths (C:/...), not file:// URLs.',
    'if not defined ONETHINGAI_IMAGE_LINKS set "ONETHINGAI_IMAGE_LINKS=path"',
    'set "SERVER=%~dp0dist\\server.cjs"',
    'set "FOUND="',
    'if defined ONETHINGAI_NODE if exist "%ONETHINGAI_NODE%" set "FOUND=%ONETHINGAI_NODE%"',
    'if not defined FOUND for %%N in (node.exe) do set "FOUND=%%~$PATH:N"',
    'call :try "%ProgramFiles%\\nodejs\\node.exe"',
    'call :try "%ProgramFiles(x86)%\\nodejs\\node.exe"',
    'call :try "%LOCALAPPDATA%\\Programs\\nodejs\\node.exe"',
    'if defined NVM_SYMLINK call :try "%NVM_SYMLINK%\\node.exe"',
    'call :try "%ProgramFiles%\\nvm\\nodejs\\node.exe"',
    'call :try "%LOCALAPPDATA%\\Volta\\bin\\node.exe"',
    'call :try "%ProgramFiles%\\Volta\\node.exe"',
    'call :try "%USERPROFILE%\\scoop\\apps\\nodejs-lts\\current\\node.exe"',
    'call :try "%USERPROFILE%\\scoop\\apps\\nodejs\\current\\node.exe"',
    'call :try "%ChocolateyInstall%\\bin\\node.exe"',
    'rem Node.js that WorkBuddy / CodeBuddy download for themselves (versions\\<version>\\node.exe); the last folder listed is the newest.',
    'if not defined FOUND for /d %%V in ("%USERPROFILE%\\.workbuddy\\binaries\\node\\versions\\*") do if exist "%%~V\\node.exe" set "FOUND=%%~V\\node.exe"',
    'if not defined FOUND for /d %%V in ("%USERPROFILE%\\.codebuddy\\binaries\\node\\versions\\*") do if exist "%%~V\\node.exe" set "FOUND=%%~V\\node.exe"',
    'if not defined FOUND goto missing',
    '"%FOUND%" "%SERVER%"',
    'exit /b',
    ':missing',
    '>&2 echo [onethingai] node.exe not found. Install Node.js 20+ from https://nodejs.org, or set ONETHINGAI_NODE to the full path of node.exe.',
    'exit /b 1',
    ':try',
    'if not defined FOUND if exist "%~1" set "FOUND=%~1"',
    'exit /b 0',
    '',
  ].join('\r\n')));
  // macOS / Linux launcher, the counterpart of start.cmd. A connector set up by hand runs it as
  //   "command": "/bin/sh", "args": ["-c", "exec /bin/sh \"$HOME/onethingai-workbuddy/onethingai-media/start.sh\""]
  // so the configuration holds no user name and no path to node: the shell expands $HOME, the script finds node.
  files.set(join('onethingai-media', 'start.sh'), Buffer.from([
    '#!/bin/sh',
    '# Starts the OneThingAI MCP server on macOS / Linux. Finds node even when it is not on the PATH',
    '# that WorkBuddy hands to connectors (apps opened from the Dock or Finder get a minimal PATH).',
    '# Set ONETHINGAI_NODE to the full path of node to choose one yourself.',
    'DIR=$(cd "$(dirname "$0")" && pwd)',
    '# WorkBuddy shows images from plain paths (/Users/...), not file:// URLs.',
    ': "${ONETHINGAI_IMAGE_LINKS:=path}"',
    'export ONETHINGAI_IMAGE_LINKS',
    'FOUND=',
    'try() { if [ -z "$FOUND" ] && [ -n "$1" ] && [ -x "$1" ] && [ ! -d "$1" ]; then FOUND=$1; fi; }',
    'try "$ONETHINGAI_NODE"',
    'try "$(command -v node 2>/dev/null)"',
    'try /opt/homebrew/bin/node',
    'try /usr/local/bin/node',
    'try "$HOME/.volta/bin/node"',
    '# nvm, fnm and the Node.js that WorkBuddy / CodeBuddy download for themselves; the last folder listed is the newest.',
    'for pattern in "$HOME/.nvm/versions/node/*/bin/node" "$HOME/.local/share/fnm/node-versions/*/installation/bin/node" \\',
    '    "$HOME/.workbuddy/binaries/node/versions/*/bin/node" "$HOME/.workbuddy/binaries/node/versions/*/node" \\',
    '    "$HOME/.codebuddy/binaries/node/versions/*/bin/node" "$HOME/.codebuddy/binaries/node/versions/*/node"; do',
    '  LAST=',
    '  for candidate in $pattern; do [ -x "$candidate" ] && LAST=$candidate; done',
    '  try "$LAST"',
    'done',
    'if [ -z "$FOUND" ]; then',
    '  echo "[onethingai] node not found. Install Node.js 20+ from https://nodejs.org, or set ONETHINGAI_NODE to the full path of node." >&2',
    '  exit 1',
    'fi',
    'exec "$FOUND" "$DIR/dist/server.cjs"',
    '',
  ].join('\n')));
  files.set(join('skills', 'onethingai-media-generation.zip'), skillZip());
  files.set('VERSION', Buffer.from(pkg.version + '\n'));
  // Files of the WorkBuddy repo this script does not own (README, marketplace, .git) are left alone.
  targets.push({ label: `WorkBuddy repo (${workbuddyRepo})`, root: workbuddyRepo, files, owned: ['onethingai-media', 'skills', 'VERSION'] });
}

if (opencodeRepo) {
  // OpenCode has no marketplace for MCP servers and skills: users run `npx -y github:eric-tylan/onethingai-opencode`,
  // which runs bin/install.cjs (opencode-extras/install.js bundled with jsonc-parser, so npx installs nothing else).
  // mainFields: jsonc-parser's default (UMD) build loads its parts with require() calls esbuild cannot follow; its ESM build bundles.
  const { build } = await import(join(source, 'node_modules', 'esbuild', 'lib', 'main.js'));
  const bundled = await build({
    entryPoints: [join(repo, 'opencode-extras', 'install.js')], bundle: true, platform: 'node', target: 'node20', format: 'cjs',
    write: false, nodePaths: [join(source, 'node_modules')], mainFields: ['module', 'main'], banner: { js: '#!/usr/bin/env node' }, legalComments: 'inline', logLevel: 'error',
  });
  const files = pluginFiles('onethingai-media', []);
  files.set(join('bin', 'install.cjs'), Buffer.from(bundled.outputFiles[0].contents));
  files.set('package.json', json({
    name: 'onethingai-opencode',
    version: pkg.version,
    description: 'OneThingAI 多媒体生成（图片、视频）— OpenCode 安装程序：npx -y github:eric-tylan/onethingai-opencode',
    homepage: 'https://github.com/eric-tylan/onethingai-opencode',
    bin: { 'onethingai-opencode': 'bin/install.cjs' },
    files: ['bin/', 'onethingai-media/', 'VERSION'],
    engines: { node: '>=20' },
  }));
  files.set('VERSION', Buffer.from(pkg.version + '\n'));
  // README and .git of the OpenCode repo are left alone.
  targets.push({ label: `OpenCode repo (${opencodeRepo})`, root: opencodeRepo, files, owned: ['bin', 'onethingai-media', 'package.json', 'VERSION'] });
}

let outOfDate = false;
for (const { label, root, files, owned } of targets) {
  const existing = [];
  const walk = (dir) => { if (!existsSync(dir)) return; for (const name of readdirSync(dir)) { const p = join(dir, name); statSync(p).isDirectory() ? walk(p) : existing.push(relative(root, p)); } };
  if (owned) for (const top of owned) { const p = join(root, top); existsSync(p) && statSync(p).isDirectory() ? walk(p) : existsSync(p) && existing.push(top); }
  else walk(root);
  const stale = existing.filter((path) => !files.has(path));
  const changed = [...files].filter(([path, bytes]) => !existsSync(join(root, path)) || !readFileSync(join(root, path)).equals(bytes)).map(([path]) => path);
  if (check) {
    if (stale.length || changed.length) { outOfDate = true; console.error(`${label} is out of date: ${[...changed, ...stale].join(', ')}`); }
    else console.log(`${label} is up to date`);
  } else {
    for (const path of stale) rmSync(join(root, path));
    for (const [path, bytes] of files) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), bytes); if (path.endsWith('.sh') || path.endsWith('install.cjs')) chmodSync(join(root, path), 0o755); }
    console.log(`${label}: ${files.size} files (${changed.length} changed, ${stale.length} removed)`);
  }
}
if (outOfDate) { console.error('Run node scripts/sync-plugins.mjs (with the same options) to update.'); process.exit(1); }
