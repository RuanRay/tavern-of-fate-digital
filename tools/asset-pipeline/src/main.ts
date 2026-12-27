import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './pipeline.ts';

const source = process.argv.slice(2).find((a) => a !== '--');
if (!source || !existsSync(source)) {
  console.error('用法：pnpm --filter @tavern/asset-pipeline assets <原始素材資料夾>');
  process.exit(1);
}
const out = fileURLToPath(new URL('../../../apps/screen-client/public/assets/', import.meta.url));
const manifest = await build(resolve(process.env.INIT_CWD ?? '.', source), out);
const entries = Object.entries(manifest);
const missing = entries.filter(([, a]) => a.placeholder).map(([id]) => id);
console.log(`完成 ${entries.length} 項，缺正式素材 ${missing.length} 項：\n${missing.join('\n')}`);
