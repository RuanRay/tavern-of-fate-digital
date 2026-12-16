import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateFixtures } from './generate.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(HERE, '../../../packages/protocol/fixtures');

const { files } = generateFixtures();
mkdirSync(OUT_DIR, { recursive: true });

const names = Object.keys(files).sort();
for (const name of names) {
  const target = resolve(OUT_DIR, name);
  writeFileSync(target, `${JSON.stringify(files[name], null, 2)}\n`, 'utf8');
}

console.log(`已產生 ${names.length} 份 fixtures 至 ${OUT_DIR}`);
