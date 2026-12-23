// DeepSeek Harness (dsh) plugin: registers the OneThingAI MCP server and its skill.
// The MCP server is the same prebuilt dist/server.cjs that Codex runs; config.json and the API key are shared.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugins', 'onethingai-image-generation');
const SERVER = join(root, 'dist', 'server.cjs');
const SKILL = join(root, 'skills', 'onethingai-media-generation', 'SKILL.md');

export const name = 'onethingai-media';
export const inject = ['mcpManager', 'skills'];

export function apply(ctx) {
  ctx.mcpManager.register('onethingai', {
    transport: 'stdio',
    // Run the server with dsh's own runtime, so no separate `node` on PATH is needed.
    // ELECTRON_RUN_AS_NODE makes an Electron-based desktop app behave as plain Node; plain Node ignores it.
    command: process.execPath,
    args: [SERVER],
    env: { ELECTRON_RUN_AS_NODE: '1' },
    cwd: root,
    // A request may take up to 6 minutes (requestTimeoutSeconds) and a video task waits up to 6 more; dsh's default is 60 seconds.
    toolCallTimeoutMs: 900000,
  });

  const { name: skillName, description, content } = readSkill(SKILL);
  ctx.skills.register({ name: skillName, description, content, path: SKILL, source: 'bundled', resourceBase: { kind: 'directory', path: dirname(SKILL) } });
}

function readSkill(path) {
  const text = readFileSync(path, 'utf8').replace(/^﻿/, '');
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) throw new Error(`OneThingAI skill has no frontmatter: ${path}`);
  const field = (key) => match[1].match(new RegExp(`^${key}:\\s*(.+)$`, 'm'))?.[1].trim();
  return { name: field('name'), description: field('description'), content: match[2].trim() };
}
