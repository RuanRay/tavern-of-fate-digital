import { describe, expect, it } from 'vitest';
import { DEFAULT_HOUSE_RULES } from '@tavern/protocol';
import {
  applyAction,
  createGame,
  findLeaks,
  publicEvents,
  toPrivateGamePart,
  toPublicGameView,
} from '../../src/index.ts';
import { push, run, withEvents } from '../../src/kernel.ts';
import { drawTarot } from '../../src/ops/tarot.ts';
import { checkInvariants } from '../../src/invariants.ts';
import { simulate } from '../../src/simulate.ts';
import type { GameEvent, GameState } from '../../src/state/types.ts';

function makeState(seed: number): GameState {
  const s = createGame({
    gameId: `g-${seed}`,
    seed: [seed, seed * 7 + 1, seed * 13 + 3, 99],
    players: Array.from({ length: 4 }, (_, i) => ({
      id: `p${i + 1}`,
      nickname: `玩家${i + 1}`,
      isHost: i === 0,
    })),
    houseRules: { ...DEFAULT_HOUSE_RULES },
    startedAt: 0,
  });
  s.pending = null;
  s.effectStack = [];
  s.constellations.active = s.constellations.deck.find((c) => c !== 'GEMINI') ?? 'ARIES';
  return s;
}

const top = (s: GameState, n: number) => s.decks.minor.slice(-n).reverse(); // 依抽出順序

/** 推入抽牌框並結算到「選 1 張」的決策；回傳抽出的牌與當下牌堆張數 */
function drawUntilChoose(s: GameState, frame: ReturnType<typeof drawTarot>, n: number) {
  const drawn = top(s, n);
  const before = { deck: s.decks.minor.length, discard: s.decks.minorDiscard.length };
  withEvents(() => {
    push(s, frame);
    run(s);
  });
  expect(s.pending?.kind === 'DECISION' && s.pending.request.kind).toBe('CHOOSE_CARDS');
  return { drawn, before };
}

function choose(s: GameState, optionId: string): { state: GameState; events: GameEvent[] } {
  if (s.pending?.kind !== 'DECISION') throw new Error('沒有待回應的決策');
  const req = s.pending.request;
  const r = applyAction(s, {
    type: 'DECIDE',
    playerId: req.responderPlayerId,
    decisionId: req.decisionId,
    optionIds: [optionId],
  });
  expect(r.error).toBeNull();
  return { state: r.state, events: r.events };
}

/** 選第 pick 張後：其餘依抽出順序在牌庫底（index 0 為最底；先抽的在上） */
function expectRestAtBottom(
  after: GameState,
  drawn: string[],
  pick: number,
  before: { deck: number; discard: number },
) {
  const rest = drawn.filter((_, i) => i !== pick);
  expect(after.decks.minor.slice(0, rest.length)).toEqual([...rest].reverse());
  for (const id of rest) expect(after.zones[id]).toEqual({ zone: 'MINOR_DECK' });
  expect(after.decks.minor.length).toBe(before.deck - 1);
  // 棄牌堆只會多出選中並結算完的那 1 張
  for (const id of rest) expect(after.decks.minorDiscard).not.toContain(id);
  expect(after.decks.minorDiscard.filter((id) => id !== drawn[pick])).toHaveLength(before.discard);
  expect(checkInvariants(after)).toEqual([]);
}

describe('P1-39 鷹眼、雙子正面、聖杯七沒選中的牌放回牌庫底（實作筆記 §4 第 1 項）', () => {
  it('A1 鷹眼看 3 選 1：其餘 2 張在小牌庫最底，順序同抽出順序，棄牌堆不變，正逆位不變', () => {
    const s = makeState(1);
    const p = s.turnOrder[0] ?? 'p1';
    const { drawn, before } = drawUntilChoose(s, drawTarot('MINOR', p, { hawkeye: true }), 3);
    const ori = drawn.map((id) => s.tarot[id]?.orientation);
    const { state } = choose(s, drawn[1] ?? '');
    expectRestAtBottom(state, drawn, 1, before);
    expect([drawn[0], drawn[2]].map((id) => state.tarot[id ?? '']?.orientation)).toEqual([
      ori[0],
      ori[2],
    ]);
  });

  it('A2 雙子正面看 2 選 1：另 1 張在牌庫底', () => {
    const s = makeState(2);
    s.constellations.active = 'GEMINI';
    const p = s.turnOrder[0] ?? 'p1';
    const { drawn, before } = drawUntilChoose(s, drawTarot('MINOR', p, { hawkeye: false }), 2);
    const { state } = choose(s, drawn[0] ?? '');
    expectRestAtBottom(state, drawn, 0, before);
  });

  it('A3 聖杯七（正位蓋選、逆位明選）：未選中的牌在原牌庫底', () => {
    for (const reveal of [false, true]) {
      const s = makeState(3);
      const p = s.turnOrder[0] ?? 'p1';
      // 與 cards/minor.ts 的 CUPS_07:U／CUPS_07:R 相同的抽牌框
      const frame = drawTarot('MINOR', p, { count: 3, reveal });
      const { drawn, before } = drawUntilChoose(s, frame, 3);
      const { state } = choose(s, drawn[2] ?? '');
      expectRestAtBottom(state, drawn, 2, before);
    }
  });

  it('A4 外洩：其他玩家與公開投影看不到放回的是哪幾張，只看到牌庫張數', () => {
    const s = makeState(4);
    const p = s.turnOrder[0] ?? 'p1';
    const { drawn } = drawUntilChoose(s, drawTarot('MINOR', p, { hawkeye: true }), 3);
    const { state, events } = choose(s, drawn[0] ?? '');
    const ctx = { seats: {}, hostId: 'p1', now: 0 };
    const view = toPublicGameView(state, ctx);
    expect(view.deckCounts.minor).toBe(state.decks.minor.length);
    expect(findLeaks(state, view, null)).toEqual([]);
    expect(findLeaks(state, publicEvents(events), null)).toEqual([]);
    for (const other of state.turnOrder.filter((x) => x !== p)) {
      const priv = toPrivateGamePart(state, other);
      expect(findLeaks(state, priv, other)).toEqual([]);
      const json = JSON.stringify([view, priv]);
      for (const id of [drawn[1], drawn[2]]) expect(json).not.toContain(`"${id ?? ''}"`);
    }
  });

  it('A5 INV-01 在模擬中成立（此處 100 局；1,000 局由 pnpm sim --per 250 與 CI simulate 執行）', () => {
    let failed = 0;
    for (let i = 0; i < 100; i++) {
      const r = simulate(3 + (i % 4), 500_000 + i);
      if (r.error) failed++;
    }
    expect(failed).toBe(0);
  }, 120_000);
});
