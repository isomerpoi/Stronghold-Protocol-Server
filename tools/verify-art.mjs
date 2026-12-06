import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const manifest = resolve(root, 'local-art-files.json');
if (!existsSync(manifest)) {
  console.error('找不到 local-art-files.json。请把素材包解压到 package.json 所在目录。');
  process.exit(1);
}
const { version, files } = JSON.parse(readFileSync(manifest, 'utf8'));
const rows = Object.entries(files);
if (!rows.length) throw new Error('资源清单为空');
let errors = 0;
console.log(`正在检查 ${version} 的 ${rows.length} 个文件，请稍候。`);
for (const [name, expected] of rows) {
  if (!/^(public|data)\//.test(name) || name.includes('\\') || name.split('/').includes('..')) {
    throw new Error('清单中存在非法路径');
  }
  try {
    const hash = createHash('sha256').update(readFileSync(resolve(root, name))).digest('hex');
    if (hash === expected) continue;
    if (++errors <= 20) console.error('内容不符', name);
  } catch (err) {
    if (++errors <= 20) console.error('无法读取', name, err.code);
  }
}
console.log(`通过 ${rows.length - errors} 项，异常 ${errors} 项。`);
process.exitCode = errors ? 1 : 0;
