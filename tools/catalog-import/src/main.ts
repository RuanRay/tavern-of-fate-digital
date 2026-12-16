/**
 * 卡牌原文抽取（任務 P1-03）。
 *   pnpm --filter @tavern/catalog-import extract   產生 packages/catalog/data/*.source.json
 *   pnpm --filter @tavern/catalog-import verify-sources    只比對，原文有變就列出並以錯誤結束（CI 用）
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readDocxTables } from './docx.ts';
import { buildCatalogSources, type PrintRow } from './build.ts';

const root = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
const docx = readFileSync(root('docs/rules/命運酒館_設計文件_最終版_修訂1.docx'));
const csv = readFileSync(root('docs/rules/印刷清單.csv'), 'utf8').replace(/^\uFEFF/, '');
const printList: PrintRow[] = csv
  .split(/\r?\n/)
  .slice(1)
  .map((l) => l.split(','))
  .filter((c) => c[0])
  .map((c) => ({ number: c[0] ?? '', name: c[1] ?? '', copies: Number(c[4]) }));

const sources = buildCatalogSources(readDocxTables(docx), printList);
const checkOnly = process.argv.includes('--check');
const changed: string[] = [];
for (const [file, content] of Object.entries(sources)) {
  const path = root(`packages/catalog/data/${file}`);
  const text = `${JSON.stringify(content, null, 2)}\n`;
  const old = existsSync(path) ? readFileSync(path, 'utf8') : '';
  if (old === text) continue;
  changed.push(file);
  if (!checkOnly) writeFileSync(path, text);
}
if (changed.length === 0) console.log('卡牌原文與設計文件一致。');
else if (checkOnly) {
  console.error(`設計文件的原文有變動，需要重新核對：${changed.join('、')}`);
  console.error('執行 pnpm --filter @tavern/catalog-import extract 更新後，逐張核對效果實作。');
  process.exit(1);
} else console.log(`已更新：${changed.join('、')}`);
