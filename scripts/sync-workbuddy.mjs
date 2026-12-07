#!/usr/bin/env node
// Builds the WorkBuddy / CodeBuddy / Claude plugin folder (workbuddy/onethingai-media) from the Codex plugin.
// WorkBuddy copies a plugin folder into its local marketplace, so the folder must hold everything it runs:
// the prebuilt MCP server and the skill are copied here. Run after `npm run build` in the Codex plugin.
// `--check` exits with an error when the folder is out of date.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = join(repo, 'plugins', 'onethingai-image-generation');
const target = join(repo, 'workbuddy', 'onethingai-media');
const check = process.argv.includes('--check');
const pkg = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'));

const files = new Map();
const copyTree = (from, to) => {
  for (const name of readdirSync(from)) {
    const path = join(from, name);
    if (statSync(path).isDirectory()) copyTree(path, join(to, name));
    else files.set(join(to, name), readFileSync(path));
  }
};
copyTree(join(source, 'dist'), 'dist');
copyTree(join(source, 'skills'), 'skills');
const manifest = Buffer.from(JSON.stringify({
  name: 'onethingai-media',
  version: pkg.version,
  description: 'OneThingAI 多媒体生成：生成和编辑图片、生成视频（OIM、Gemini、Seedream、Seedance、MiniMax、通义万相）。首次对话引导设置，单一配置文件包含密钥与全部设置。',
  author: { name: 'eric-tylan' },
  homepage: 'https://github.com/eric-tylan/onethingai-plugins',
  keywords: ['onethingai', 'image', 'video', 'seedream', 'seedance'],
}, null, 2) + '\n');
// Same manifest for WorkBuddy and for Claude (Claude Code and the Claude desktop app read .claude-plugin/plugin.json).
files.set(join('.workbuddy-plugin', 'plugin.json'), manifest);
files.set(join('.claude-plugin', 'plugin.json'), manifest);
// WorkBuddy reads mcp.json at the plugin root; CodeBuddy and Claude read .mcp.json. Both expand ${CLAUDE_PLUGIN_ROOT}.
// timeout (ms) covers video tasks, which wait up to 4 minutes inside one tool call.
const mcp = Buffer.from(JSON.stringify({ mcpServers: { onethingai: { type: 'stdio', command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/dist/server.cjs'], timeout: 300000 } } }, null, 2) + '\n');
files.set('mcp.json', mcp);
files.set('.mcp.json', mcp);
files.set(join('ai.workbuddy', 'assets', 'icon.svg'), Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#2563EB"/>' +
  '<rect x="12" y="16" width="26" height="20" rx="3" fill="none" stroke="#fff" stroke-width="3"/><circle cx="20" cy="23" r="3" fill="#fff"/>' +
  '<path d="M14 34l8-7 6 5 4-3 6 5" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>' +
  '<path d="M34 38l18 10-18 10z" fill="#fff"/></svg>\n'));

const existing = [];
const walk = (dir) => { if (!existsSync(dir)) return; for (const name of readdirSync(dir)) { const p = join(dir, name); statSync(p).isDirectory() ? walk(p) : existing.push(relative(target, p)); } };
walk(target);
const stale = existing.filter((path) => !files.has(path));
const changed = [...files].filter(([path, bytes]) => !existsSync(join(target, path)) || !readFileSync(join(target, path)).equals(bytes)).map(([path]) => path);
if (check) {
  if (stale.length || changed.length) { console.error(`workbuddy/onethingai-media is out of date: ${[...changed, ...stale].join(', ')}. Run node scripts/sync-workbuddy.mjs`); process.exit(1); }
  console.log('workbuddy/onethingai-media is up to date');
} else {
  for (const path of stale) rmSync(join(target, path));
  for (const [path, bytes] of files) { mkdirSync(dirname(join(target, path)), { recursive: true }); writeFileSync(join(target, path), bytes); }
  console.log(`workbuddy/onethingai-media: ${files.size} files (${changed.length} changed, ${stale.length} removed)`);
}
