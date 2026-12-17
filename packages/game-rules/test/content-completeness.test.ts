/**
 * 內容完整性（擴充架構 E1）：卡表有的內容都要有對應規則，規則也不能多出卡表沒有的牌。
 * 沒有這個檢查時，漏寫的牌要等到玩家抽到才會出錯。
 */
import { describe, expect, it } from 'vitest';
import * as catalog from '@tavern/catalog';
import * as protocol from '@tavern/protocol';
import '../src/engine.ts';
import { CARD_HANDLERS } from '../src/cards/index.ts';
import { ACTIVE_ITEMS, PASSIVE_ITEMS } from '../src/defs/items.ts';

describe('內容完整性', () => {
  it('每張塔羅牌的正位、逆位都有處理函式，也沒有多餘的函式', () => {
    const faces = [...catalog.MAJOR_TAROT, ...catalog.MINOR_TAROT].flatMap((t) => [
      `${t.templateId}:U`,
      `${t.templateId}:R`,
    ]);
    expect(Object.keys(CARD_HANDLERS).sort()).toEqual(faces.sort());
  });

  it('每種道具恰好登記一次：主動使用，或由某個流程處理', () => {
    const registered = [...Object.keys(ACTIVE_ITEMS), ...Object.keys(PASSIVE_ITEMS)];
    expect(registered.sort()).toEqual(catalog.ITEMS.map((i) => i.templateId).sort());
  });

  it('protocol 與 catalog 的列舉一致，且卡表每個列舉值都有資料', () => {
    expect(protocol.RoleIdSchema.options).toEqual(catalog.RoleIdSchema.options);
    expect(protocol.ConstellationIdSchema.options).toEqual(catalog.ConstellationIdSchema.options);
    expect(protocol.RelicIdSchema.options).toEqual(catalog.RelicIdSchema.options);
    expect(catalog.ROLES.map((r) => r.id).sort()).toEqual([...catalog.RoleIdSchema.options].sort());
    expect(new Set(catalog.BOARD.tiles.map((t) => t.type))).toEqual(
      new Set(catalog.TileTypeSchema.options),
    );
    for (const m of catalog.MINIGAMES)
      expect(protocol.MinigameIdSchema.safeParse(m.id).success).toBe(true);
  });
});
