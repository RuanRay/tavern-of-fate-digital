import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ITEM_CARD_TOTAL,
  ITEM_PRICE_BY_RARITY,
  ITEM_TEMPLATE_COUNT,
  parsePrintList,
} from '../src/index.ts';

const csvPath = fileURLToPath(new URL('../../../docs/rules/印刷清單.csv', import.meta.url));
const { rows, declaredTotal } = parsePrintList(readFileSync(csvPath, 'utf8'));

describe('印刷清單（卡牌數量唯一來源）', () => {
  it(`道具共 ${ITEM_TEMPLATE_COUNT} 種`, () => {
    expect(rows).toHaveLength(ITEM_TEMPLATE_COUNT);
  });
  it(`道具張數加總 ${ITEM_CARD_TOTAL} 張`, () => {
    expect(rows.reduce((sum, r) => sum + r.copies, 0)).toBe(ITEM_CARD_TOTAL);
  });
  it('與清單本身的合計列一致', () => {
    expect(declaredTotal).toBe(ITEM_CARD_TOTAL);
  });
  it('每張道具的等級都有售價', () => {
    for (const r of rows) expect(Object.keys(ITEM_PRICE_BY_RARITY)).toContain(r.rarity);
  });
  it('替身人偶只有 1 張', () => {
    expect(rows.find((r) => r.name === '替身人偶')?.copies).toBe(1);
  });
});
