import { BOARD_INDEX, ITEM_BY_ID, MAJOR_BY_ID, MINOR_BY_ID, RELIC_BY_ID } from '@tavern/catalog';
import { artPath, tileArt } from '@tavern/ui-tokens';
import { describe, expect, it } from 'vitest';

// 圖檔不進版控（倉庫是公開的），所以只驗路徑規則，不驗檔案存在
describe('卡牌美術路徑', () => {
  it('卡表的每一張牌依種類對到素材管線的資料夾', () => {
    const under = (table: object, path: (id: string) => string) => {
      for (const id of Object.keys(table)) expect(artPath(id)).toBe(path(id));
    };
    under(ITEM_BY_ID, (id) => `items/${id}.webp`);
    under(MAJOR_BY_ID, (id) => `tarot/${id}.webp`);
    under(MINOR_BY_ID, (id) => `tarot/${id}.webp`);
    under(RELIC_BY_ID, (id) => `art/relic_${id.toLowerCase()}.webp`);
  });

  it('28 格都對到插圖，18 張插圖都用得到', () => {
    const used = BOARD_INDEX.tiles.map((t) => tileArt(t.type, t.name));
    expect(used.filter((p) => p.endsWith('_00.webp'))).toEqual([]);
    expect(new Set(used).size).toBe(18);
  });
});
