import { describe, expect, it } from 'vitest';
import { DEFAULT_HOUSE_RULES, type HouseRulesConfig } from '@tavern/protocol';
import { applyAction, createGame, toDecisionRequest } from '../../src/index.ts';
import { makeRand, randomAction } from '../../src/bot.ts';
import { duelBegin } from '../../src/ops/duel.ts';
import { push, run, withEvents } from '../../src/kernel.ts';
import { checkInvariants } from '../../src/invariants.ts';
import type { GameState } from '../../src/state/types.ts';

const players = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    nickname: `玩家${i + 1}`,
    isHost: i === 0,
  }));

function makeState(
  seed: number,
  disabledMinigames?: HouseRulesConfig['disabledMinigames'],
): GameState {
  const houseRules: HouseRulesConfig = disabledMinigames
    ? { ...DEFAULT_HOUSE_RULES, disabledMinigames }
    : { ...DEFAULT_HOUSE_RULES };
  return createGame({
    gameId: `g-${seed}`,
    seed: [seed, seed * 7 + 1, seed * 13 + 3, 99],
    players: players(4),
    houseRules,
    startedAt: 0,
  });
}

function startDuelPickStage(
  s: GameState,
  pick:
    | { kind: 'ROLL' }
    | { kind: 'CHOOSER'; playerId: string }
    | { kind: 'ROLL_TWO'; playerId: string },
) {
  const attacker = s.turnOrder[0] ?? 'p1';
  const defender = s.turnOrder[1] ?? 'p2';
  // 清空道具以免進入階段 1/2 反應視窗
  for (const id of Object.keys(s.zones)) {
    if (s.zones[id]?.zone === 'HAND_ITEM') {
      s.zones[id] = { zone: 'ITEM_DISCARD' };
    }
  }
  s.pending = null;
  s.effectStack = [];
  return withEvents(() => {
    push(
      s,
      duelBegin({
        attacker,
        defender,
        mode: 'NORMAL',
        pick,
        source: '測試對決',
      }),
    );
    run(s);
  }).events;
}

describe('P1-40 房規：房主停用部分小遊戲（實作筆記 §4 第 11 項）', () => {
  it('A1 停用 {1,2,3}：模擬 500 場對決，小遊戲從不出現 1～3（且騙子骰 7 也可停用）', () => {
    let sawRerollEvent = false;
    for (let i = 1; i <= 500; i++) {
      const s = makeState(i, ['1', '2', '3']);
      const events = startDuelPickStage(s, { kind: 'ROLL' });
      const started = events.find(
        (e): e is Extract<(typeof events)[number], { t: 'DUEL_START' }> =>
          e.t === 'DUEL_START' && e.minigame !== null,
      );
      expect(started).toBeDefined();
      expect([4, 5, 6, 7, 8]).toContain(started?.minigame);
      if (events.some((e) => e.t === 'TEXT' && e.text.includes('（已停用），重擲'))) {
        sawRerollEvent = true;
      }
    }
    expect(sawRerollEvent).toBe(true);

    // 騙子骰（7）也可停用
    for (let i = 1; i <= 50; i++) {
      const s = makeState(i, ['7']);
      const events = startDuelPickStage(s, { kind: 'ROLL' });
      const started = events.find(
        (e): e is Extract<(typeof events)[number], { t: 'DUEL_START' }> =>
          e.t === 'DUEL_START' && e.minigame !== null,
      );
      expect(started?.minigame).not.toBe(7);
    }
  });

  it('A2 只留 2 種可用：自選只列這 2 種；擲兩顆選一照上述規則', () => {
    const disabled: HouseRulesConfig['disabledMinigames'] = ['1', '2', '3', '4', '6', '7']; // 僅剩 5, 8

    // 自選：只列 5, 8
    const sChooser = makeState(10, disabled);
    const chooserId = sChooser.turnOrder[0] ?? 'p1';
    startDuelPickStage(sChooser, { kind: 'CHOOSER', playerId: chooserId });
    const req = toDecisionRequest(sChooser, chooserId);
    expect(req).not.toBeNull();
    expect(req?.options.map((o) => o.id)).toEqual(['5', '8']);

    // 擲兩顆選一：實測多種種子，涵蓋「兩顆皆停用重擲」、「僅一顆可用直接採用」、「兩顆皆可用供選擇」
    let sawPairReroll = false;
    let sawSingleAuto = false;
    let sawTwoAvailableAsk = false;

    for (let seed = 1; seed <= 120; seed++) {
      const s = makeState(seed, disabled);
      const pid = s.turnOrder[0] ?? 'p1';
      const events = startDuelPickStage(s, { kind: 'ROLL_TWO', playerId: pid });

      if (events.some((e) => e.t === 'TEXT' && e.text.includes('（已停用），重擲'))) {
        sawPairReroll = true;
      }
      const started = events.find(
        (e): e is Extract<(typeof events)[number], { t: 'DUEL_START' }> =>
          e.t === 'DUEL_START' && e.minigame !== null,
      );
      if (started) {
        // 只有一顆可用時不詢問，直接進入該小遊戲
        sawSingleAuto = true;
        expect([5, 8]).toContain(started.minigame);
      } else {
        // 兩顆皆可用時進入 CHOOSE_OPTION，選項只含 5 / 8
        const r = toDecisionRequest(s, pid);
        expect(r).not.toBeNull();
        const ids = r?.options.map((o) => o.id) ?? [];
        expect(ids.length).toBeGreaterThanOrEqual(1);
        for (const id of ids) expect(['5', '8']).toContain(id);
        if (ids.length === 2) sawTwoAvailableAsk = true;
      }
    }

    expect(sawPairReroll).toBe(true);
    expect(sawSingleAuto).toBe(true);
    expect(sawTwoAvailableAsk).toBe(true);
  });

  it('A4 沒有此欄位的舊房規與舊存檔照常運作', () => {
    const s = makeState(42);
    delete (s.houseRules as Partial<HouseRulesConfig>).disabledMinigames;
    const events = startDuelPickStage(s, { kind: 'ROLL' });
    const started = events.find(
      (e): e is Extract<(typeof events)[number], { t: 'DUEL_START' }> =>
        e.t === 'DUEL_START' && e.minigame !== null,
    );
    expect(started).toBeDefined();
    expect(started?.minigame).toBeGreaterThanOrEqual(1);
    expect(started?.minigame).toBeLessThanOrEqual(8);
  });

  it('A5 同種子重播結果相同（重擲也走 rng）', () => {
    const disabled: HouseRulesConfig['disabledMinigames'] = ['1', '2', '3', '4', '5', '6'];
    const s1 = makeState(77, disabled);
    const s2 = makeState(77, disabled);
    const e1 = startDuelPickStage(s1, { kind: 'ROLL' });
    const e2 = startDuelPickStage(s2, { kind: 'ROLL' });
    expect(e1).toEqual(e2);
    expect(s1.duel?.minigame).toBe(s2.duel?.minigame);
    expect(s1.rng).toEqual(s2.rng);
  });

  it('A6 模擬器 1,000 局（隨機停用 0～6 種）0 失敗', { timeout: 600_000 }, () => {
    const allKeys = ['1', '2', '3', '4', '5', '6', '7', '8'] as const;
    for (let g = 1; g <= 1000; g++) {
      const rand = makeRand(g * 31 + 7);
      const disableCount = rand(7); // 0..6
      const pool = [...allKeys];
      const disabled: (typeof allKeys)[number][] = [];
      for (let k = 0; k < disableCount; k++) {
        const idx = rand(pool.length);
        const picked = pool.splice(idx, 1)[0];
        if (picked) disabled.push(picked);
      }

      const n = 3 + (g % 4); // 3..6 人
      let s = createGame({
        gameId: `sim-${g}`,
        seed: [g, g * 7 + 1, g * 13 + 3, 99],
        players: players(n),
        houseRules:
          disabled.length > 0
            ? { ...DEFAULT_HOUSE_RULES, disabledMinigames: disabled }
            : DEFAULT_HOUSE_RULES,
        startedAt: 0,
      });

      let steps = 0;
      for (; steps < 20000 && s.phase !== 'GAME_OVER'; steps++) {
        const a = randomAction(s, rand);
        expect(a, `局 ${g} 死鎖`).not.toBeNull();
        if (!a) break;
        const r = applyAction(s, a);
        expect(r.error, `局 ${g} 動作被拒：${r.error}`).toBeNull();
        s = r.state;
        const inv = checkInvariants(s, {
          settled:
            r.events.some((e) => e.t === 'TURN_START') &&
            s.pending?.kind === 'FREE_ACTION' &&
            s.turnStep === 'FREE_A',
        });
        expect(inv, `局 ${g} 不變量違反`).toEqual([]);
      }
      expect(s.phase, `局 ${g} 步數用完 (${steps})`).toBe('GAME_OVER');
    }
  });
});
