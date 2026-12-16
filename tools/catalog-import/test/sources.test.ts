import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { readDocxTables } from '../src/docx.ts';
import { buildCatalogSources, type PrintRow } from '../src/build.ts';

const root = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));

describe('卡牌原文抽取', () => {
  it('從設計文件抽出的原文與 packages/catalog/data 一致', () => {
    const docx = readFileSync(root('docs/rules/命運酒館_設計文件_最終版_修訂1.docx'));
    const csv = readFileSync(root('docs/rules/印刷清單.csv'), 'utf8').replace(/^\uFEFF/, '');
    const printList: PrintRow[] = csv
      .split(/\r?\n/)
      .slice(1)
      .map((l) => l.split(','))
      .filter((c) => c[0])
      .map((c) => ({ number: c[0] ?? '', name: c[1] ?? '', copies: Number(c[4]) }));
    const sources = buildCatalogSources(readDocxTables(docx), printList);
    for (const [file, content] of Object.entries(sources)) {
      const committed = readFileSync(root(`packages/catalog/data/${file}`), 'utf8');
      expect(`${JSON.stringify(content, null, 2)}\n`, file).toBe(committed);
    }
  });
});
