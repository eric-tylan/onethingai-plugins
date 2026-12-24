// OneThingAI installer for OpenCode (CLI and desktop app share the same configuration).
// Bundled by scripts/sync-plugins.mjs --opencode into the onethingai-opencode repo as bin/install.cjs and run with
//   npx -y github:eric-tylan/onethingai-opencode            install or update
//   npx -y github:eric-tylan/onethingai-opencode --uninstall remove
// Options: --v1 / --v2 force the OpenCode config format; --config <file> uses another opencode.json(c).
//
// What it does:
//   1. copies the MCP server to ~/.config/opencode/onethingai/ (a fixed place: npx runs from a temporary cache)
//   2. copies the skill to ~/.config/opencode/skills/onethingai-media-generation/
//   3. adds an "onethingai" MCP server to ~/.config/opencode/opencode.jsonc (or .json), keeping the rest of the
//      file, comments included. OpenCode 2 lists servers under mcp.servers, OpenCode 1 directly under mcp.
// The API key is never asked for or written here: the plugin's own setup creates its config file on first use.
import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { applyEdits, modify, parse, printParseErrorCode } from 'jsonc-parser';

const SERVER_NAME = 'onethingai';
const SKILL_NAME = 'onethingai-media-generation';
const FORMAT = { insertSpaces: true, tabSize: 2, eol: '\n' };

const args = process.argv.slice(2);
const uninstall = args.includes('--uninstall');
const forced = args.includes('--v1') ? 1 : args.includes('--v2') ? 2 : 0;
const configArg = args.includes('--config') ? args[args.indexOf('--config') + 1] : '';

// The package folder: bin/install.cjs sits one level below it. __dirname exists because esbuild emits CommonJS.
const pkgDir = resolve(__dirname, '..');
const version = (() => { try { return readFileSync(join(pkgDir, 'VERSION'), 'utf8').trim(); } catch { return ''; } })();

const ocDir = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'opencode');
const installDir = join(ocDir, 'onethingai');
const skillDir = join(ocDir, 'skills', SKILL_NAME);

const say = (line = '') => console.log(line);
const fail = (line) => { console.error(`✗ ${line}`); process.exit(1); };

function configFile() {
  if (configArg) return resolve(configArg);
  for (const name of ['opencode.jsonc', 'opencode.json']) if (existsSync(join(ocDir, name))) return join(ocDir, name);
  return join(ocDir, 'opencode.jsonc');
}

function readConfig(file) {
  if (!existsSync(file)) return { text: '', data: {} };
  const text = readFileSync(file, 'utf8');
  const errors = [];
  const data = text.trim() ? parse(text, errors, { allowTrailingComma: true, disallowComments: false }) : {};
  if (errors.length) {
    const { error, offset } = errors[0];
    const line = text.slice(0, offset).split('\n').length;
    fail(`${file} 第 ${line} 行格式有误（${printParseErrorCode(error)}），没有修改它。请先修正这个文件再运行。`);
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) fail(`${file} 不是一个 JSON 对象，没有修改它。`);
  return { text, data };
}

// OpenCode 2 puts servers under mcp.servers, OpenCode 1 directly under mcp. Ask the installed opencode first;
// if it cannot be run, go by the config file; a fresh setup gets the current format (2).
function detectMajor(data) {
  if (forced) return { major: forced, how: '命令行参数' };
  const run = spawnSync('opencode', ['--version'], { encoding: 'utf8', timeout: 20000, shell: process.platform === 'win32', windowsHide: true });
  const match = `${run.stdout || ''}`.match(/(\d+)\.\d+/);
  if (run.status === 0 && match) return { major: Number(match[1]) >= 2 ? 2 : 1, how: `opencode ${match[0]}` };
  const mcp = data.mcp;
  if (mcp && typeof mcp === 'object') {
    if (mcp.servers && typeof mcp.servers === 'object') return { major: 2, how: '配置文件' };
    if (Object.values(mcp).some((v) => v && typeof v === 'object' && 'type' in v)) return { major: 1, how: '配置文件' };
  }
  return { major: 2, how: '默认（没找到 opencode 命令）' };
}

function edit(text, path, value) {
  const edits = modify(text || '{}', path, value, { formattingOptions: FORMAT });
  return applyEdits(text || '{}', edits);
}

function hasPath(data, path) {
  let node = data;
  for (const key of path) { if (!node || typeof node !== 'object' || !(key in node)) return false; node = node[key]; }
  return true;
}

function writeConfig(file, before, after) {
  if (after === before) return false;
  mkdirSync(dirname(file), { recursive: true });
  // One backup of the file as it was before OneThingAI first touched it.
  const backup = `${file}.onethingai-backup`;
  if (before && !existsSync(backup)) copyFileSync(file, backup);
  writeFileSync(file, after.endsWith('\n') ? after : `${after}\n`);
  return true;
}

const v1Path = ['mcp', SERVER_NAME];
const v2Path = ['mcp', 'servers', SERVER_NAME];

if (uninstall) {
  const file = configFile();
  const { text, data } = readConfig(file);
  let next = text;
  for (const path of [v2Path, v1Path]) if (hasPath(data, path)) next = edit(next, path, undefined);
  const changed = writeConfig(file, text, next);
  rmSync(installDir, { recursive: true, force: true });
  rmSync(skillDir, { recursive: true, force: true });
  say(`✓ 已移除 OneThingAI${changed ? `（已从 ${file} 删除 onethingai 服务）` : ''}。`);
  say('  你的 API Key 配置文件（~/.config/onethingai-plugin/config.json）没有删除，其他软件还在用它。');
  process.exit(0);
}

if (Number(process.versions.node.split('.')[0]) < 20) fail(`需要 Node.js 20 或以上版本，当前是 ${process.version}。请从 https://nodejs.org 安装 LTS 版本后重试。`);

const source = join(pkgDir, 'onethingai-media');
if (!existsSync(join(source, 'dist', 'server.cjs'))) fail(`安装包不完整：找不到 ${join(source, 'dist', 'server.cjs')}`);

// Read and check the OpenCode config before copying anything: a broken file stops the install with nothing changed.
const file = configFile();
const { text, data } = readConfig(file);
const { major: ocMajor, how } = detectMajor(data);

// 1. Server: replace the folder so files removed in a new version do not linger.
rmSync(installDir, { recursive: true, force: true });
mkdirSync(installDir, { recursive: true });
cpSync(join(source, 'dist'), join(installDir, 'dist'), { recursive: true });
if (version) writeFileSync(join(installDir, 'VERSION'), `${version}\n`);

// 2. Skill.
rmSync(skillDir, { recursive: true, force: true });
mkdirSync(dirname(skillDir), { recursive: true });
cpSync(join(source, 'skills', SKILL_NAME), skillDir, { recursive: true });

// 3. MCP entry. The full path to node (version managers such as fnm hand npx a temporary path, so resolve it),
// so OpenCode does not depend on its own PATH. Plain file paths in replies suit a terminal better than file:// links.
const node = (() => { try { return realpathSync(process.execPath); } catch { return process.execPath; } })();
const command = [node, join(installDir, 'dist', 'server.cjs')];
let next = text.trim() ? text : '{\n  "$schema": "https://opencode.ai/config.json"\n}\n';
if (ocMajor === 2) {
  if (hasPath(data, v1Path) && data.mcp[SERVER_NAME]?.type) next = edit(next, v1Path, undefined);
  next = edit(next, v2Path, { type: 'local', command, environment: { ONETHINGAI_IMAGE_LINKS: 'path' } });
} else {
  if (hasPath(data, v2Path)) next = edit(next, v2Path, undefined);
  next = edit(next, v1Path, { type: 'local', command, environment: { ONETHINGAI_IMAGE_LINKS: 'path' }, enabled: true });
}
const changed = writeConfig(file, text, next);

say(`✓ OneThingAI ${version ? `${version} ` : ''}已安装到 OpenCode（配置格式：OpenCode ${ocMajor}，依据：${how}）`);
say(`  服务：${installDir}`);
say(`  技能：${skillDir}`);
say(`  配置：${file}${changed ? '' : '（已是最新，没有改动）'}`);
say();
say('下一步：');
say('  1. 完全退出 OpenCode（命令行和桌面应用都是），再重新打开。');
say('  2. 新建一个对话，说“设置 OneThingAI”，按提示把 API Key 粘贴到配置文件里。');
say('     在 Codex、Claude 等软件里设置过的，不用再设置。');
say('  以后更新：重新运行同一条命令即可。');
