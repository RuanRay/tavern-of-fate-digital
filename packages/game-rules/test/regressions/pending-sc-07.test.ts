/**
 * 現行引擎待確認／待修正（依 P1-32 規定使用 it.fails）：
 * SC-07：火藥桶（src/ops/items.ts case ITEM.KEG）目前使用 `alive(s)`（從 turnOrder[0] 起算）
 * 而非從當前行動玩家起順時針（`clockwiseFrom(s, me)`），當行動玩家非第 1 順位（例如 p2）時，
 * 同時死亡事件順序會先結算 p1 再結算 p3、p4，與規格書 §6.4「從當前行動玩家起順時針逐一結算」不符。
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_HOUSE_RULES } from '@tavern/protocol';
import { applyAction, createGame } from '../../src/engine.ts';
import { moveCard } from '../../src/cards-zone.ts';
import type { GameState, PlayerId } from '../../src/state/types.ts';

// game-rules 的 tsconfig 不載入 Node 型別；只宣告印種子需要的部分。
declare const console: { info(msg: string): void };

const makePlayers = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    nickname: `玩家${i + 1}`,
    isHost: i === 0,
  }));

function clearItems(s: GameState, pid: PlayerId) {
  for (const id of Object.keys(s.items)) {
    const z = s.zones[id];
    if (z?.zone === 'HAND_ITEM' && z.playerId === pid) {
      moveCard(s, id, { zone: 'ITEM_DISCARD' });
    }
  }
}

function giveItemTpl(s: GameState, pid: PlayerId, tpl: string): string {
  const id = Object.keys(s.items).find(
    (k) => s.items[k]?.templateId === tpl && s.zones[k]?.zone !== 'HAND_ITEM',
  );
  if (!id) throw new Error(`找不到道具 ${tpl}`);
  moveCard(s, id, { zone: 'HAND_ITEM', playerId: pid });
  return id;
}

describe('§15.2 待確認回歸測試：SC-07', () => {
  it.fails(
    'SC-07 火藥桶同時炸死多人：從當前行動玩家起順時針逐一結算死亡；造成者獲得每位死者晶石的一半（無條件捨去），事件順序與座位順序一致',
    () => {
      const seed = 7;
      console.info(`[SC-07] seed=[${seed}, 2, 3, 4]`);
      let s = createGame({
        gameId: 'g-sc07',
        seed: [seed, 2, 3, 4],
        players: makePlayers(4),
        houseRules: DEFAULT_HOUSE_RULES,
        startedAt: 0,
      });

      const [p1, p2, p3, p4] = s.turnOrder;
      if (!p1 || !p2 || !p3 || !p4) throw new Error('missing players');

      // 設當前行動玩家為 p2（第 2 順位），p1、p3、p4 皆在相鄰格且生命 <= 2
      s.turnOwnerId = p2;
      s.turn.playerId = p2;
      s.pending = { kind: 'FREE_ACTION', playerId: p2, window: 'A' };
      s.effectStack = [{ op: 'TURN', step: 'FREE_A', playerId: p2 }];

      for (const pid of s.turnOrder) clearItems(s, pid);
      const kegId = giveItemTpl(s, p2, 'ITEM_34_POWDER_KEG');

      const pl1 = s.players[p1];
      const pl2 = s.players[p2];
      const pl3 = s.players[p3];
      const pl4 = s.players[p4];
      if (!pl1 || !pl2 || !pl3 || !pl4) throw new Error('missing player state');

      pl1.tileId = 4;
      pl2.tileId = 5;
      pl3.tileId = 5;
      pl4.tileId = 6;

      pl1.hp = 2;
      pl3.hp = 2;
      pl4.hp = 1;

      pl1.crystals = 3; // 一半捨去 = 1
      pl2.crystals = 2;
      pl3.crystals = 5; // 一半捨去 = 2
      pl4.crystals = 4; // 一半捨去 = 2

      const res = applyAction(s, {
        type: 'PLAYER_ACTION',
        playerId: p2,
        action: { type: 'USE_ITEM', instanceId: kegId },
      });
      expect(res.error).toBeNull();
      s = res.state;

      const deathOrder = res.events
        .filter((e) => e.t === 'DEATH')
        .map((e) => (e.t === 'DEATH' ? e.playerId : ''));

      // 從 p2 起順時針應為 [p3, p4, p1]
      expect(deathOrder).toEqual([p3, p4, p1]);
      expect(s.players[p2]?.crystals).toBe(2 + 1 + 2 + 2);
    },
  );
});
