import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BOARD_INDEX,
  ITEMS,
  ITEM_BY_ID,
  ITEM_PRICE,
  MAJOR_TAROT,
  MINOR_TAROT,
  RELIC_BY_ID,
  ROLE_BY_ID,
  parsePrintList,
  relicPrice,
} from '../src/index.ts';

const csvPath = fileURLToPath(new URL('../../../docs/rules/印刷清單.csv', import.meta.url));
const { rows } = parsePrintList(readFileSync(csvPath, 'utf8'));
const RARITY: Record<string, string> = {
  普通: 'COMMON',
  稀有: 'RARE',
  史詩: 'EPIC',
  傳說: 'LEGENDARY',
};
const CATEGORY: Record<string, string> = { 骰子: 'DICE', 一般: 'GENERAL', 亡魂: 'GHOST' };

describe('卡表啟動校驗（規格書 §9.6）', () => {
  it('塔羅：大牌 22、小牌 56，每張都有正逆位', () => {
    expect(MAJOR_TAROT).toHaveLength(22);
    expect(MINOR_TAROT).toHaveLength(56);
    for (const t of [...MAJOR_TAROT, ...MINOR_TAROT]) {
      expect(t.upright.text.length).toBeGreaterThan(0);
      expect(t.reversed.text.length).toBeGreaterThan(0);
    }
  });
  it('道具與印刷清單逐列一致（張數、等級、類別）', () => {
    expect(ITEMS).toHaveLength(rows.length);
    for (const r of rows) {
      const item = ITEMS.find((i) => i.number === Number(r.number));
      expect(item?.name).toBe(r.name);
      expect(item?.copies).toBe(r.copies);
      expect(item?.rarity).toBe(RARITY[r.rarity]);
      expect(item?.category).toBe(CATEGORY[r.category]);
    }
    expect(ITEMS.reduce((s, i) => s + i.copies, 0)).toBe(91);
  });
  it('售價依等級：普通 3、稀有 5、史詩 7、傳說 9', () => {
    expect(ITEM_PRICE).toEqual({ COMMON: 3, RARE: 5, EPIC: 7, LEGENDARY: 9 });
  });
  it('替身人偶是史詩、1 張（規格書 §9.5）', () => {
    expect(ITEM_BY_ID['ITEM_33_SUBSTITUTE_DOLL']).toMatchObject({ rarity: 'EPIC', copies: 1 });
  });
  it('角色：聖殿騎士生命 8、遊俠晶石 +2', () => {
    expect(ROLE_BY_ID.TEMPLAR.hp).toBe(8);
    expect(ROLE_BY_ID.RANGER.crystalAdjust).toBe(2);
  });
  it('聖物售價 15／17／19，6 人局減 3；面值＝售價 +2', () => {
    expect(relicPrice('POPE_TWIN_KEYS', 4)).toBe(15);
    expect(relicPrice('STARSHARD_CROWN', 6)).toBe(16);
    expect(RELIC_BY_ID.MORNINGSTAR_CHALICE.scoreValue).toBe(19);
  });
});

describe('棋盤（設計文件「棋盤」）', () => {
  it('28 格，各類格子數量正確', () => {
    expect(BOARD_INDEX.size).toBe(28);
    const count = (t: Parameters<typeof BOARD_INDEX.of>[0]) => BOARD_INDEX.of(t).length;
    expect(count('TAVERN')).toBe(8);
    expect(count('FORTUNE')).toBe(8);
    expect(count('TRIAL')).toBe(2);
    expect(count('GUILD')).toBe(2);
    expect(count('GRAVEYARD')).toBe(2);
    expect([BOARD_INDEX.start, BOARD_INDEX.temple, BOARD_INDEX.blackMarket]).toEqual([0, 8, 18]);
  });
  it('酒館買價：熱門 5、普通 4、冷門 3；同區兩間', () => {
    expect(BOARD_INDEX.taverns.map((t) => [t.id, t.price])).toEqual([
      [1, 4],
      [4, 5],
      [10, 5],
      [12, 5],
      [15, 4],
      [17, 4],
      [22, 3],
      [24, 3],
    ]);
    expect(BOARD_INDEX.districtTaverns('CUPS_ST')).toEqual([1, 4]);
    expect(BOARD_INDEX.districtTaverns('SWORDS_ST')).toEqual([22, 24]);
  });
});
