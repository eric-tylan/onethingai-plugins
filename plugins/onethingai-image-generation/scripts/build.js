import { build } from 'esbuild';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const result = await build({ absWorkingDir: root, entryPoints: ['src/server.js'], outfile: 'dist/server.cjs', bundle: true, platform: 'node', target: 'node20', format: 'cjs', minify: false, legalComments: 'linked', packages: 'bundle', metafile: true });
const packages = new Set();
for (const input of Object.keys(result.metafile.inputs)) {
  const match = input.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//);
  if (match) packages.add(match[1]);
}
const notices = [];
for (const directory of [...packages].sort()) {
  const absolute = join(root, directory);
  const pkg = JSON.parse(await readFile(join(absolute, 'package.json'), 'utf8'));
  notices.push(`${pkg.name} ${pkg.version}\nLicense: ${pkg.license ?? 'See license below'}`);
  for (const name of (await readdir(absolute)).filter(name => /^(license|copying|notice)(\.|$)/i.test(name)).sort()) {
    notices.push(await readFile(join(absolute, name), 'utf8'));
  }
}
await writeFile(join(root, 'dist/THIRD_PARTY_NOTICES.txt'), notices.join('\n\n---\n\n') + '\n');
