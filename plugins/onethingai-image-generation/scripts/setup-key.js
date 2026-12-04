#!/usr/bin/env node
import { stdin, stdout } from 'node:process';
import { join } from 'node:path';
import { dataDirectory, writePrivateFile } from '../src/settings.js';

if (!stdin.isTTY || !stdout.isTTY) {
  console.error('请由用户在交互终端运行此命令。密钥不接受命令行参数或管道输入。');
  process.exit(1);
}
console.log('API Key 将保存在本机用户配置目录中的独立文件，不写入插件或 Git。');
console.log('macOS/Linux 文件权限为 600；文件未加密。Windows 请确保用户目录访问权限仅限本人。');
stdout.write('输入原始 OneThingAI API Key（输入隐藏；Ctrl+C 取消）：');
stdin.setRawMode(true);
stdin.setEncoding('utf8');
stdin.resume();
let key = '';
stdin.on('data', async chunk => {
  for (const char of chunk) {
    if (char === '\u0003') { stdin.setRawMode(false); stdout.write('\n已取消。\n'); process.exit(0); }
    if (char === '\r' || char === '\n') {
      stdin.setRawMode(false); stdin.pause(); stdin.removeAllListeners('data'); stdout.write('\n');
      key = key.trim();
      if (!key || /^Bearer\s/i.test(key) || /[\r\n]/.test(key)) { console.error('请输入原始 API Key，不带 Bearer 前缀。'); process.exit(1); }
      try { await writePrivateFile(join(dataDirectory(), 'api-key'), key); console.log('API Key 已保存；插件下次调用时会读取。'); }
      catch { console.error('无法保存密钥，请检查本机配置目录权限。'); process.exitCode = 1; }
      key = ''; return;
    }
    if (char === '\u007f' || char === '\b') key = key.slice(0, -1);
    else if (char >= ' ') key += char;
  }
});
