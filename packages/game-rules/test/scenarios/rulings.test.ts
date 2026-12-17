/**
 * P1-41：實作筆記 §4 的規則解讀（使用者 2026-12-16 確認）寫成固定種子情境測試。
 * 期望值照抄任務卡 P1-41 的表格。
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_HOUSE_RULES, type HouseRulesConfig } from '@tavern/protocol';
import { applyAction, createGame } from '../../src/engine.ts';
import { isRelicId, moveCard } from '../../src/cards-zone.ts';
import { damage, mk } from '../../src/frames.ts';
import { checkInvariants } from '../../src/invariants.ts';
import { push, run, withEvents } from '../../src/kernel.ts';
import { drawTarot, resolveCard } from '../../src/ops/tarot.ts';
import { duelBegin } from '../../src/ops/duel.ts';
import { itemUsableReason, useItem } from '../../src/ops/items.ts';
import { turn } from '../../src/ops/turn.ts';
import { BOARD } from '../../src/util.ts';
import type { DiceResult } from '../../src/ops/dice.ts';
import type { Frame, GameEvent, GameState, PlayerId } from '../../src/state/types.ts';

const newGame = (seed = 1, houseRules: HouseRulesConfig = DEFAULT_HOUSE_RULES) => {
  const s = createGame({
    gameId: 'g-rul',
    seed: [seed, 2, 3, 4],
    players: Array.from({ length: 4 }, (_, i) => ({
      id: `p${i + 1}`,
      nickname: `玩家${i + 1}`,
      isHost: i === 0,
    })),
    houseRules,
    startedAt: 0,
  });
  s.constellations.active = 'ARIES';
  const [a, b, c, d] = s.turnOrder as [PlayerId, PlayerId, PlayerId, PlayerId];
  return { s, a, b, c, d };
};

const P = (s: GameState, id: PlayerId) => {
  const p = s.players[id];
  if (!p) throw new Error(`沒有玩家 ${id}`);
  return p;
};

function exec(s: GameState, ...frames: Frame[]): GameEvent[] {
  s.pending = null;
  s.effectStack = [];
  return withEvents(() => {
    push(s, ...frames);
    run(s);
  }).events;
}

const req = (s: GameState) => (s.pending?.kind === 'DECISION' ? s.pending.request : null);

/** 回答目前決策；之後的抽牌轉向決策一律保持原方向 */
function answer(s: GameState, optionIds: string[]): { state: GameState; events: GameEvent[] } {
  const r0 = req(s);
  if (!r0) throw new Error('沒有待回應的決策');
  const r = applyAction(s, {
    type: 'DECIDE',
    playerId: r0.responderPlayerId,
    decisionId: r0.decisionId,
    optionIds,
  });
  expect(r.error).toBeNull();
  const events = [...r.events];
  let state = r.state;
  while (req(state)?.kind === 'TAROT_ORIENTATION') {
    const k = answer(state, ['KEEP']);
    state = k.state;
    events.push(...k.events);
  }
  return { state, events };
}

function tarotId(s: GameState, templateId: string, orientation: 'UPRIGHT' | 'REVERSED') {
  const id = Object.keys(s.tarot).find(
    (k) => s.tarot[k]?.templateId === templateId && /DECK|DISCARD/.test(s.zones[k]?.zone ?? ''),
  );
  const t = id ? s.tarot[id] : undefined;
  if (!id || !t) throw new Error(`找不到塔羅 ${templateId}`);
  t.orientation = orientation;
  return id;
}

/** 讓 by 結算一張指定方向的塔羅 */
function play(s: GameState, templateId: string, ori: 'UPRIGHT' | 'REVERSED', by: PlayerId) {
  const id = tarotId(s, templateId, ori);
  moveCard(s, id, { zone: 'RESOLVING', ownerId: by });
  return exec(s, ...resolveCard(id, by, by));
}

/** 把小牌放到牌庫頂 */
function stackMinorTop(s: GameState, templateId: string, ori: 'UPRIGHT' | 'REVERSED') {
  moveCard(s, tarotId(s, templateId, ori), { zone: 'MINOR_DECK' });
}

function giveItems(s: GameState, pid: PlayerId, tpls: string[]): string[] {
  return tpls.map((tpl) => {
    const id = Object.keys(s.items).find(
      (k) => s.items[k]?.templateId === tpl && s.zones[k]?.zone === 'ITEM_DECK',
    );
    if (!id) throw new Error(`找不到道具 ${tpl}`);
    moveCard(s, id, { zone: 'HAND_ITEM', playerId: pid });
    return id;
  });
}

function clearHands(s: GameState) {
  for (const id of Object.keys(s.items))
    if (s.zones[id]?.zone === 'HAND_ITEM') moveCard(s, id, { zone: 'ITEM_DISCARD' });
}

describe('P1-41 規則解讀情境（實作筆記 §4）', () => {
  it('RUL-01 鷹眼、雙子正面、聖杯七沒選中的牌在原牌庫底（先抽的在上）', () => {
    const cases: [string, (s: GameState, a: PlayerId) => Frame, number][] = [
      ['鷹眼', (_s, a) => drawTarot('MINOR', a, { hawkeye: true }), 3],
      [
        '雙子正面',
        (s, a) => {
          s.constellations.active = 'GEMINI';
          return drawTarot('MINOR', a, { hawkeye: false });
        },
        2,
      ],
      ['聖杯七', (_s, a) => drawTarot('MINOR', a, { count: 3, reveal: true }), 3],
    ];
    for (const [name, frame, n] of cases) {
      const { s, a } = newGame(101);
      const drawn = s.decks.minor.slice(-n).reverse();
      exec(s, frame(s, a));
      expect(req(s)?.kind, name).toBe('CHOOSE_CARDS');
      const { state } = answer(s, [drawn[0] ?? '']);
      const rest = drawn.slice(1);
      expect(state.decks.minor.slice(0, rest.length), name).toEqual([...rest].reverse());
      for (const id of rest) expect(state.decks.minorDiscard, name).not.toContain(id);
      expect(checkInvariants(state), name).toEqual([]);
    }
  });

  it('RUL-02 星星正位：全場含自己各回 1，出牌者再回 4（共回 5）；生命上限封頂', () => {
    const { s, a, b, c, d } = newGame(102);
    for (const x of [a, b, c, d]) P(s, x).hp = P(s, x).maxHp - 6;
    P(s, d).hp = P(s, d).maxHp; // 已滿血
    const before = Object.fromEntries([a, b, c].map((x) => [x, P(s, x).hp]));
    play(s, 'MAJOR_17_STAR', 'UPRIGHT', a);
    expect(P(s, a).hp).toBe((before[a] ?? 0) + 5);
    expect(P(s, b).hp).toBe((before[b] ?? 0) + 1);
    expect(P(s, c).hp).toBe((before[c] ?? 0) + 1);
    expect(P(s, d).hp).toBe(P(s, d).maxHp);
  });

  it('RUL-03 世界正位傳送到黑市：視為停在黑市，出現 BLACK_MARKET_BUY 且可買 1 樣', () => {
    const g = newGame(103);
    let s = g.s;
    const a = g.a;
    clearHands(s);
    const items = Object.keys(s.items)
      .filter((k) => s.zones[k]?.zone === 'ITEM_DECK' && !isRelicId(k))
      .slice(0, 4);
    for (const id of items) moveCard(s, id, { zone: 'HAND_ITEM', playerId: a });
    P(s, a).crystals = 99;
    play(s, 'MAJOR_21_WORLD', 'UPRIGHT', a);
    // 可選的聖物只有 1 個時引擎自動選；多個時選第一個
    if (req(s)?.kind === 'CHOOSE_OPTION') s = answer(s, [req(s)?.options[0]?.id ?? '']).state;
    expect(req(s)?.kind).toBe('CHOOSE_CARDS');
    s = answer(s, items).state;
    expect(P(s, a).tileId).toBe(BOARD.blackMarket);
    const buy = req(s);
    expect(buy?.kind).toBe('BLACK_MARKET_BUY');
    expect(buy?.responderPlayerId).toBe(a);
    const pick = buy?.options.find((o) => o.id !== 'NONE' && o.id !== 'PASS');
    expect(pick).toBeDefined();
    const handBefore = Object.values(s.zones).filter(
      (z) => z.zone === 'HAND_ITEM' && z.playerId === a,
    ).length;
    s = answer(s, [pick?.id ?? '']).state;
    const handAfter = Object.values(s.zones).filter(
      (z) => z.zone === 'HAND_ITEM' && z.playerId === a,
    ).length;
    expect(handAfter).toBe(handBefore + 1);
  });

  it('RUL-04 煙霧彈、守護符文：只有被挑戰方能用來避戰；發起方拿不到這兩張的選項', () => {
    const SMOKE = 'ITEM_21_SMOKE_BOMB';
    const RUNE = 'ITEM_31_GUARDIAN_RUNE';
    const duel = (s: GameState, atk: PlayerId, def: PlayerId) =>
      exec(
        s,
        duelBegin({
          attacker: atk,
          defender: def,
          mode: 'NORMAL',
          pick: { kind: 'ROLL' },
          source: '測試',
        }),
      );

    // 被挑戰方持有煙霧彈 → 被問避戰
    let { s, a, b } = newGame(104);
    clearHands(s);
    const atkItems = giveItems(s, a, [SMOKE, RUNE]);
    const [defSmoke] = giveItems(s, b, [SMOKE]);
    duel(s, a, b);
    expect(req(s)?.kind).toBe('REACTION_ITEM_WINDOW');
    expect(req(s)?.responderPlayerId).toBe(b);
    expect(req(s)?.options.map((o) => o.id)).toContain(defSmoke);
    // 應戰後，發起方在整場對決中都不會拿到這兩張的選項
    s = answer(s, ['NONE']).state;
    for (let i = 0; i < 20 && req(s); i++) {
      const r = req(s);
      if (r?.responderPlayerId === a)
        for (const id of atkItems) expect(r.options.map((o) => o.id)).not.toContain(id);
      s = answer(s, [r?.defaultOptionId ?? r?.options[0]?.id ?? '']).state;
    }

    // 只有發起方持有 → 不會出現避戰視窗
    ({ s, a, b } = newGame(105));
    clearHands(s);
    giveItems(s, a, [SMOKE, RUNE]);
    duel(s, a, b);
    expect(req(s)?.kind).not.toBe('REACTION_ITEM_WINDOW');

    // 被挑戰方持有聖物時可用守護符文
    ({ s, a, b } = newGame(106));
    clearHands(s);
    const [rune] = giveItems(s, b, [RUNE]);
    moveCard(s, 'POPE_TWIN_KEYS', { zone: 'RELIC_HELD', playerId: b });
    duel(s, a, b);
    expect(req(s)?.responderPlayerId).toBe(b);
    expect(req(s)?.options.map((o) => o.id)).toContain(rune);
  });

  it('RUL-05 彈弓與寶劍騎士正位：同格（距離 0）的玩家在合法目標內，且比遠處的人更近', () => {
    const setup = (seed: number) => {
      const g = newGame(seed);
      P(g.s, g.a).tileId = 5;
      P(g.s, g.b).tileId = 5;
      P(g.s, g.c).tileId = 8;
      P(g.s, g.d).tileId = 9;
      return g;
    };
    // 彈弓
    let { s, a, b } = setup(107);
    clearHands(s);
    const [sling] = giveItems(s, a, ['ITEM_25_SLING']);
    expect(itemUsableReason(s, a, 'ITEM_25_SLING', 'A')).toBeNull();
    const hp = P(s, b).hp;
    s.pending = null;
    s.effectStack = [];
    withEvents(() => {
      useItem(s, a, sling ?? '');
      run(s);
    });
    // 唯一合法目標（同格的 B）由引擎直接指定
    expect(P(s, b).hp).toBe(hp - 2);

    // 寶劍騎士正位
    ({ s, a, b } = setup(108));
    const events = play(s, 'SWORDS_12', 'UPRIGHT', a);
    const start = events.find((e) => e.t === 'DUEL_START');
    expect(start?.t === 'DUEL_START' && start.defenderId).toBe(b);
    expect(P(s, a).tileId).toBe(5);
  });

  it('RUL-06 高塔正位：擁有多間酒館的人被打中，由他自己選失去哪一間', () => {
    const { s, a, b } = newGame(109);
    const taverns = BOARD.taverns.slice(0, 2).map((t) => t.id);
    for (const t of taverns) {
      const tv = s.taverns[String(t)];
      if (tv) tv.ownerId = b;
    }
    P(s, b).crystals = 90;
    play(s, 'MAJOR_16_TOWER', 'UPRIGHT', a);
    const r = req(s);
    expect(r?.kind).toBe('CHOOSE_TARGET_TILE');
    expect(r?.responderPlayerId).toBe(b);
    expect(r?.options.map((o) => Number(o.id)).sort()).toEqual([...taverns].sort());
  });

  it('RUL-07 射手正面看最終點數；賭徒改骰型時 D4 的 1、D12 的 1～4 視為「1～3」', () => {
    const roll = (die: DiceResult['die'], raw: number, final: number, who: PlayerId) => [
      { rollerId: who, moverId: who, die, raw, final },
    ];
    const shoot = (raw: number, final: number) => {
      const { s, a, b } = newGame(110);
      P(s, b).crystals = 10;
      const before = P(s, a).crystals;
      exec(
        s,
        mk<Frame>('SAGITTARIUS', {
          shooter: a,
          stage: 1,
          target: b,
          results: roll('D8', raw, final, a),
        }),
      );
      return P(s, a).crystals - before;
    };
    expect(shoot(6, 7)).toBe(2); // 原始 6，道具加到 7 → 命中
    expect(shoot(8, 6)).toBe(0); // 原始 8，道具減到 6 → 未中

    const gamble = (die: DiceResult['die'], final: number) => {
      const { s, a } = newGame(111);
      P(s, a).roleId = 'GAMBLER';
      P(s, a).crystals = 10;
      exec(s, mk<Frame>('SKILL_EFFECT', { by: a, stage: 3, results: roll(die, final, final, a) }));
      return P(s, a).crystals - 10;
    };
    expect([1, 2, 3, 4].map((n) => gamble('D4', n))).toEqual([-3, 3, 3, 3]);
    expect([1, 4, 5, 12].map((n) => gamble('D12', n))).toEqual([-3, -3, 3, 3]);
    expect([3, 4].map((n) => gamble('D8', n))).toEqual([-3, 3]);
  });

  it('RUL-08 錢幣五逆位、錢幣六、皇帝正位的「給你」：守財的人仍會被拿走晶石', () => {
    const guarded = (seed: number) => {
      const g = newGame(seed);
      play(g.s, 'PENTACLES_04', 'UPRIGHT', g.b);
      expect(P(g.s, g.b).statuses.map((x) => x.statusId)).toContain('GUARD_WEALTH');
      [g.a, g.b, g.c, g.d].forEach((x, i) => (P(g.s, x).crystals = [5, 20, 3, 1][i] ?? 0));
      return g;
    };
    let g = guarded(112);
    play(g.s, 'PENTACLES_05', 'REVERSED', g.a);
    expect(P(g.s, g.b).crystals).toBe(18);
    g = guarded(113);
    play(g.s, 'PENTACLES_06', 'UPRIGHT', g.a);
    expect(P(g.s, g.b).crystals).toBe(18);
    g = guarded(114);
    play(g.s, 'MAJOR_04_EMPEROR', 'UPRIGHT', g.a);
    expect(P(g.s, g.b).crystals).toBe(19);
  });

  it('RUL-09 斷片抽到的牌讓已檢查過的人又醉到 5：同回合結束時再檢查，INV-05 成立', () => {
    const g = newGame(115);
    let s = g.s;
    const { a, b, c, d } = g;
    P(s, a).drunkenness = 4;
    P(s, b).drunkenness = 5;
    P(s, c).drunkenness = 0;
    P(s, d).drunkenness = 0;
    stackMinorTop(s, 'PENTACLES_04', 'REVERSED'); // A 斷片時抽到（只失去晶石）
    stackMinorTop(s, 'CUPS_10', 'REVERSED'); // B 斷片時抽到：全場喝 1，A 回到 5
    const events = exec(s, turn('TURN_END', a, 0));
    for (let i = 0; i < 10 && req(s); i++) {
      const r = req(s);
      const k = answer(s, [
        r?.kind === 'TAROT_ORIENTATION' ? 'KEEP' : (r?.defaultOptionId ?? r?.options[0]?.id ?? ''),
      ]);
      s = k.state;
      events.push(...k.events);
      if (s.pending?.kind !== 'DECISION') break;
    }
    const blackouts = events.flatMap((e) => (e.t === 'BLACKOUT' ? [e.playerId] : []));
    expect(blackouts).toEqual([b, a]);
    for (const x of [a, b, c, d]) expect(P(s, x).drunkenness).toBeLessThanOrEqual(4);
    expect(checkInvariants(s)).toEqual([]);
  });

  it('RUL-10 月亮正位交換位置：亡魂在合法目標內', () => {
    const { s, a, c } = newGame(116);
    P(s, c).isGhost = true;
    P(s, c).hp = 0;
    play(s, 'MAJOR_18_MOON', 'UPRIGHT', a);
    expect(req(s)?.kind).toBe('CHOOSE_TARGET_PLAYER');
    expect(req(s)?.options.map((o) => o.id)).toContain(c);
  });

  it('RUL-11 小遊戲停用房規：停用的小遊戲不會被選中', () => {
    const disabledMinigames: HouseRulesConfig['disabledMinigames'] = ['1', '3', '7'];
    for (let seed = 1; seed <= 100; seed++) {
      const { s, a, b } = newGame(seed, { ...DEFAULT_HOUSE_RULES, disabledMinigames });
      clearHands(s);
      const events = exec(
        s,
        duelBegin({
          attacker: a,
          defender: b,
          mode: 'NORMAL',
          pick: { kind: 'ROLL' },
          source: '測試',
        }),
      );
      const started = events.find((e) => e.t === 'DUEL_START' && e.minigame !== null);
      const n = started?.t === 'DUEL_START' ? started.minigame : null;
      expect(n).not.toBeNull();
      expect([1, 3, 7]).not.toContain(n);
    }
  });

  it('RUL-12 遺囑：活人、亡魂都不能主動使用，被拒後仍留在手上', () => {
    const { s, a } = newGame(112);
    const will =
      Object.keys(s.items).find((k) => s.items[k]?.templateId === 'ITEM_38_LAST_WILL') ?? '';
    moveCard(s, will, { zone: 'HAND_ITEM', playerId: a });
    exec(s, turn('FREE_A', a));
    expect(s.pending?.kind).toBe('FREE_ACTION');
    for (const isGhost of [false, true]) {
      P(s, a).isGhost = isGhost;
      const r = applyAction(s, {
        type: 'PLAYER_ACTION',
        playerId: a,
        action: { type: 'USE_ITEM', instanceId: will },
      });
      expect(r.error).toBe('這張道具不能主動使用');
      expect(r.state.zones[will]).toEqual({ zone: 'HAND_ITEM', playerId: a });
    }
  });

  describe('RUL-12 遺囑：活人死亡時自動觸發，先於自選棄 1 張道具', () => {
    /** a 擁有兩間酒館並持有遺囑與 extra，然後被 b 打死 */
    const die = (extra: string[]) => {
      const { s, a, b } = newGame(112);
      clearHands(s);
      const will =
        Object.keys(s.items).find((k) => s.items[k]?.templateId === 'ITEM_38_LAST_WILL') ?? '';
      moveCard(s, will, { zone: 'HAND_ITEM', playerId: a });
      const others = giveItems(s, a, extra);
      const [keep, lose] = Object.keys(s.taverns);
      if (!keep || !lose) throw new Error('酒館不足');
      for (const t of [keep, lose]) {
        const tv = s.taverns[t];
        if (tv) tv.ownerId = a;
      }
      exec(s, damage(a, 99, b, '測試'));
      const r = req(s);
      expect(r?.kind).toBe('CHOOSE_TARGET_TILE');
      expect(r?.responderPlayerId).toBe(a);
      expect(r?.options.map((o) => o.id).sort()).toEqual([keep, lose].sort());
      const check = (state: GameState) => {
        expect(P(state, a).isGhost).toBe(true);
        expect(state.taverns[keep]).toMatchObject({ ownerId: a, willProtected: true });
        expect(state.taverns[lose]).toMatchObject({ ownerId: null, willProtected: false });
        expect(state.zones[will]?.zone).toBe('ITEM_DISCARD');
      };
      return { state: answer(s, [keep]).state, others, check };
    };

    it('手上只有遺囑：仍保住酒館，不必再棄道具', () => {
      const { state, check } = die([]);
      check(state);
    });

    it('還有其他道具：選完酒館再自選棄 1 張，選項不含遺囑', () => {
      const { state, others, check } = die(['ITEM_25_SLING', 'ITEM_16_HEALING_POTION']);
      const r = req(state);
      expect(r?.kind).toBe('CHOOSE_CARDS');
      expect(r?.options.map((o) => o.id).sort()).toEqual([...others].sort());
      check(answer(state, [others[0] ?? '']).state);
    });
  });
});
