import { existsSync } from 'node:fs';
import { ITEM_BY_ID, MAJOR_BY_ID, MINOR_BY_ID, RELIC_BY_ID } from '@tavern/catalog';
import { ART_BACK, artPath } from '@tavern/ui-tokens';
import { describe, expect, it } from 'vitest';

describe('卡牌美術', () => {
  it('卡表的每一張牌和兩種牌背都有圖檔', () => {
    const ids = [ITEM_BY_ID, MAJOR_BY_ID, MINOR_BY_ID, RELIC_BY_ID].flatMap(Object.keys);
    const missing = [...ids.map(artPath), ...Object.values(ART_BACK)].filter(
      (p) => !existsSync(new URL(`../public/assets/${p}`, import.meta.url)),
    );
    expect(missing).toEqual([]);
  });
});
