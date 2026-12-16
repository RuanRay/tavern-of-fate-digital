/**
 * SC-07（規格書 §15.2 第 7 項、§6.4 第 1、2 點）：火藥桶同時炸死多人，
 * 從當前行動玩家起順時針逐一結算；造成者拿走每位死者晶石的一半（無條件捨去），其餘回銀行。
 * P1-42 修正前以 it.fails 保留在 test/regressions/pending-sc-07.test.ts。
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_HOUSE_RULES } from '@tavern/protocol';
import { applyAction, createGame } from '../../src/engine.ts';
import { moveCard } from '../../src/cards-zone.ts';
import { checkInvariants } from '../../src/invariants.ts';
import type { GameEvent, GameState, PlayerId } from '../../src/state/types.ts';

const CRYSTALS = [3, 5, 4]; // 依順時針排在行動玩家之後的三位；一半捨去 = 1、2、2

/** 第 actorIdx 順位的玩家用火藥桶，其餘 3 人在爆炸範圍內且必死 */
function blast(actorIdx: number) {
  const s: GameState = createGame({
    gameId: 'g-sc07',
    seed: [7, 2, 3, 4],
    players: Array.from({ length: 4 }, (_, i) => ({
      id: `p${i + 1}`,
      nickname: `玩家${i + 1}`,
      isHost: i === 0,
    })),
    houseRules: DEFAULT_HOUSE_RULES,
    startedAt: 0,
  });
  const order = s.turnOrder;
  const actor = order[actorIdx] ?? '';
  const victims = [1, 2, 3].map((k) => order[(actorIdx + k) % order.length] ?? '');
  s.turnOwnerId = actor;
  s.turn.playerId = actor;
  s.pending = { kind: 'FREE_ACTION', playerId: actor, window: 'A' };
  s.effectStack = [{ op: 'TURN', step: 'FREE_A', playerId: actor }];
  for (const id of Object.keys(s.items))
    if (s.zones[id]?.zone === 'HAND_ITEM') moveCard(s, id, { zone: 'ITEM_DISCARD' });
  const keg = Object.keys(s.items).find(
    (k) => s.items[k]?.templateId === 'ITEM_34_POWDER_KEG' && s.zones[k]?.zone !== 'HAND_ITEM',
  );
  if (!keg) throw new Error('找不到火藥桶');
  moveCard(s, keg, { zone: 'HAND_ITEM', playerId: actor });

  const P = (id: PlayerId) => {
    const p = s.players[id];
    if (!p) throw new Error(`沒有玩家 ${id}`);
    return p;
  };
  P(actor).tileId = 5;
  P(actor).crystals = 2;
  victims.forEach((v, i) => {
    P(v).tileId = [4, 5, 6][i] ?? 5;
    P(v).hp = 2;
    P(v).crystals = CRYSTALS[i] ?? 0;
  });
  const totalBefore = Object.values(s.players).reduce((a, p) => a + p.crystals, 0);

  const res = applyAction(s, {
    type: 'PLAYER_ACTION',
    playerId: actor,
    action: { type: 'USE_ITEM', instanceId: keg },
  });
  expect(res.error).toBeNull();
  const deaths = res.events.flatMap((e: GameEvent) => (e.t === 'DEATH' ? [e.playerId] : []));
  return { s: res.state, actor, victims, deaths, totalBefore };
}

describe('SC-07 火藥桶同時炸死多人（P1-42）', () => {
  it('A1 行動玩家為第 2 順位、其餘 3 人同時被炸死：DEATH 順序從行動玩家下一位起順時針', () => {
    const r = blast(1);
    expect(r.deaths).toEqual(r.victims);
    expect(r.deaths[2]).toBe(r.s.turnOrder[0]); // 第 1 順位最後結算
    expect(checkInvariants(r.s)).toEqual([]);
  });

  it('A2 造成者獲得每位死者晶石的一半（無條件捨去），其餘回銀行；晶石總量守恆', () => {
    const r = blast(1);
    const gained = CRYSTALS.reduce((a, c) => a + Math.floor(c / 2), 0);
    expect(r.s.players[r.actor]?.crystals).toBe(2 + gained);
    for (const v of r.victims) expect(r.s.players[v]?.crystals).toBe(0);
    const totalAfter = Object.values(r.s.players).reduce((a, p) => a + p.crystals, 0);
    const toBank = CRYSTALS.reduce((a, c) => a + (c - Math.floor(c / 2)), 0);
    expect(totalAfter + toBank).toBe(r.totalBefore);
  });

  it('A3 行動玩家為第 1 順位：順序同修正前（turnOrder 順序）', () => {
    const r = blast(0);
    expect(r.deaths).toEqual(r.s.turnOrder.slice(1));
    expect(r.s.players[r.actor]?.crystals).toBe(2 + 1 + 2 + 2);
  });
});
