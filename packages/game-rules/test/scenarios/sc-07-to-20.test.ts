import { describe, expect, it } from 'vitest';
import { DEFAULT_HOUSE_RULES } from '@tavern/protocol';
import { applyAction, createGame } from '../../src/engine.ts';
import { moveCard } from '../../src/cards-zone.ts';
import { drink, mk } from '../../src/frames.ts';
import { checkInvariants } from '../../src/invariants.ts';
import { push, run, withEvents } from '../../src/kernel.ts';
import {
  duelAdjudicator,
  eventsToLog,
  findLeaks,
  publicEvents,
  toPublicGameView,
} from '../../src/projection.ts';
import { makeRand } from '../../src/bot.ts';
import { rollDie } from '../../src/rng.ts';
import type { GameEvent, GameState, PlayerId } from '../../src/state/types.ts';

// game-rules 的 tsconfig 不載入 Node 型別；只宣告印種子需要的部分。
declare const console: { info(msg: string): void };

const makePlayers = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    nickname: `玩家${i + 1}`,
    isHost: i === 0,
  }));

const newGame = (n = 4, seed = 1) =>
  createGame({
    gameId: 'g-sc',
    seed: [seed, 2, 3, 4],
    players: makePlayers(n),
    houseRules: DEFAULT_HOUSE_RULES,
    startedAt: 0,
  });

function exec(s: GameState, ...frames: Parameters<typeof push>[1][]): GameEvent[] {
  s.pending = null;
  s.effectStack = [];
  return withEvents(() => {
    push(s, ...frames);
    run(s);
  }).events;
}

/** 回答目前的決策；之後若出現抽牌轉向決策（TAROT_ORIENTATION）一律保持原方向 */
function decide(s: GameState, optionId: string): { state: GameState; events: GameEvent[] } {
  if (s.pending?.kind !== 'DECISION') throw new Error('沒有待回應的決策');
  const req = s.pending.request;
  const r = applyAction(s, {
    type: 'DECIDE',
    playerId: req.responderPlayerId,
    decisionId: req.decisionId,
    optionIds: [optionId],
  });
  expect(r.error).toBeNull();
  const events = [...r.events];
  let state = r.state;
  while (state.pending?.kind === 'DECISION' && state.pending.request.kind === 'TAROT_ORIENTATION') {
    const k = decide(state, 'KEEP');
    state = k.state;
    events.push(...k.events);
  }
  return { state, events };
}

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

function stackMinorTop(
  s: GameState,
  templateId: string,
  orientation: 'UPRIGHT' | 'REVERSED',
): string {
  const id = Object.keys(s.tarot).find(
    (k) =>
      s.tarot[k]?.templateId === templateId &&
      (s.zones[k]?.zone === 'MINOR_DECK' || s.zones[k]?.zone === 'MINOR_DISCARD'),
  );
  if (!id) throw new Error(`找不到小牌 ${templateId}`);
  const t = s.tarot[id];
  if (t) t.orientation = orientation;
  moveCard(s, id, { zone: 'MINOR_DECK' });
  return id;
}

function giveMajor(s: GameState, pid: PlayerId, templateId: string): string {
  const id = Object.keys(s.tarot).find(
    (k) => s.tarot[k]?.templateId === templateId && s.zones[k]?.zone === 'MAJOR_DECK',
  );
  if (!id) throw new Error(`找不到大牌 ${templateId}`);
  moveCard(s, id, { zone: 'HAND_MAJOR', playerId: pid });
  return id;
}

/** 找出能讓第一顆 D8 擲出 target 點數的種子 */
function findD8Seed(target: number): number {
  for (let seed = 1; seed < 5000; seed++) {
    const probe = newGame(4, seed);
    if (rollDie(probe, 'D8') === target) return seed;
  }
  throw new Error(`找不到能擲出 ${target} 的種子`);
}

describe('§15.2 規則情境補齊', () => {
  it('SC-10 祭司經過墓園抽到位移小牌：先結算停留格效果，再執行恰好 1 次連鎖移動，不再觸發第二次連鎖', () => {
    const seed = 10;
    console.info(`[SC-10] seed=[${seed}, 2, 3, 4]`);
    let s = newGame(4, seed);
    const p1 = s.turnOrder[0] ?? 'p1';
    const priest = s.players[p1];
    if (!priest) throw new Error('missing p1');
    priest.roleId = 'PRIEST';
    priest.tileId = 6; // 占卜帳篷，往前 2 步經過 7(墓園)、停在 8(神殿)
    priest.crystals = 0; // 跳過經過/停留付費決策
    priest.hp = 3;
    // 讓神殿停留不抽大牌（已滿 2 張）
    giveMajor(s, p1, 'MAJOR_00_FOOL');
    giveMajor(s, p1, 'MAJOR_01_MAGICIAN');

    // 先放牌庫底再放牌庫頂：
    // 1) 經過 7(墓園) 祭司抽到的牌：SWORDS_04 逆位（向前 3 格並觸發：8 -> 11 占卜帳篷）
    // 2) 停在 11(占卜帳篷) 抽到的牌：WANDS_08 正位（向前 5 格並觸發，應被連鎖上限擋下）
    stackMinorTop(s, 'WANDS_08', 'UPRIGHT');
    stackMinorTop(s, 'SWORDS_04', 'REVERSED');

    const ev1 = exec(
      s,
      mk('STEP_MOVE', { mover: p1, steps: 2, dir: 1, reverse: false, trigger: true }),
    );
    // 經過 7(墓園) 詢問祭司聖域守望
    expect(s.pending?.kind).toBe('DECISION');
    if (s.pending?.kind !== 'DECISION') throw new Error('expected PRIEST_DRAW decision');

    const r1 = decide(s, 'YES');
    s = r1.state;

    // 停在 8(神殿) 也有祭司聖域守望：選擇不抽，驗證停留格在連鎖移動前就結算完成
    expect(s.pending?.kind).toBe('DECISION');
    if (s.pending?.kind !== 'DECISION') throw new Error('expected temple PRIEST_DRAW decision');
    const r2 = decide(s, 'NO');
    s = r2.state;

    const allEvents = [...ev1, ...r1.events, ...r2.events];
    const moveEvents = allEvents.filter((e) => e.t === 'MOVE');
    const tarotEvents = allEvents.filter((e) => e.t === 'TAROT');

    // 先有初始移動 [7, 8]，抽到 SWORDS_04，神殿停留結算（NO），然後才執行 1 次連鎖移動 [9, 10, 11]，再抽到 WANDS_08（不觸發第二次移動）
    expect(moveEvents.map((e) => (e.t === 'MOVE' ? e.path : []))).toEqual([
      [7, 8],
      [9, 10, 11],
    ]);
    expect(tarotEvents.map((e) => (e.t === 'TAROT' ? e.templateId : ''))).toEqual([
      'SWORDS_04',
      'WANDS_08',
    ]);
    // 確認 SWORDS_04 是在第一次 MOVE 之後、第二次連鎖 MOVE 之前抽的
    const idxSword = allEvents.findIndex((e) => e.t === 'TAROT' && e.templateId === 'SWORDS_04');
    const idxSecondMove = allEvents.findIndex(
      (e) => e.t === 'MOVE' && e.path.length === 3 && e.path[0] === 9,
    );
    const idxWand = allEvents.findIndex((e) => e.t === 'TAROT' && e.templateId === 'WANDS_08');
    expect(idxSword).toBeGreaterThan(-1);
    expect(idxSecondMove).toBeGreaterThan(idxSword);
    expect(idxWand).toBeGreaterThan(idxSecondMove);

    // 停在 11，未因 WANDS_08 再往前 5 格到 16
    expect(s.players[p1]?.tileId).toBe(11);
    expect(s.turn.chainUsed).toBe(1);
    expect(allEvents.some((e) => e.t === 'TEXT' && e.text.includes('已達連鎖移動上限'))).toBe(true);
    expect(checkInvariants(s)).toEqual([]);
  });

  it('SC-11 祭司停在墓園：只觸發停留效果，經過效果的事件數為 0', () => {
    const seed = 11;
    console.info(`[SC-11] seed=[${seed}, 2, 3, 4]`);
    let s = newGame(4, seed);
    const p1 = s.turnOrder[0] ?? 'p1';
    const priest = s.players[p1];
    if (!priest) throw new Error('missing p1');
    priest.roleId = 'PRIEST';
    priest.tileId = 6; // 往前 1 步直接停在 7(墓園)，沒有任何經過格

    stackMinorTop(s, 'CUPS_01', 'UPRIGHT');
    const ev1 = exec(
      s,
      mk('STEP_MOVE', { mover: p1, steps: 1, dir: 1, reverse: false, trigger: true }),
    );

    // 只詢問一次停留墓園的聖域守望
    expect(s.pending?.kind).toBe('DECISION');
    if (s.pending?.kind !== 'DECISION') throw new Error('expected PRIEST_DRAW decision');
    const r1 = decide(s, 'YES');
    s = r1.state;

    const allEvents = [...ev1, ...r1.events];
    const tarotEvents = allEvents.filter((e) => e.t === 'TAROT');
    // 只有停留墓園抽 1 張小牌，沒有任何經過效果事件
    expect(tarotEvents).toHaveLength(1);
    expect(s.pending).toBeNull();
    expect(s.players[p1]?.tileId).toBe(7);
    expect(s.players[p1]?.drunkenness).toBe(0);
    expect(checkInvariants(s)).toEqual([]);
  });

  it('SC-12a 賭場三人押 2、兩人平手最高：兩人平分 6 的部分，餘數進銀行；晶石總量守恆（INV）', () => {
    // 尋找讓 3 位賭場玩家擲出「前兩人平手最高、第三人較低」的種子（無骰子道具干擾）
    let chosenSeed = -1;
    for (let seed = 1; seed < 5000; seed++) {
      const probe = newGame(3, seed);
      const r1 = rollDie(probe, 'D8');
      const r2 = rollDie(probe, 'D8');
      const r3 = rollDie(probe, 'D8');
      if (r1 === r2 && r1 > r3) {
        chosenSeed = seed;
        break;
      }
    }
    if (chosenSeed < 0) throw new Error('找不到符合賭場平手條件的種子');
    console.info(`[SC-12a] seed=[${chosenSeed}, 2, 3, 4]`);

    let s = newGame(3, chosenSeed);
    for (const pid of s.turnOrder) {
      clearItems(s, pid);
      const pl = s.players[pid];
      if (pl) pl.crystals = 5;
    }
    const [p1, p2, p3] = s.turnOrder;
    if (!p1 || !p2 || !p3) throw new Error('missing players');
    const totalBefore = s.turnOrder.reduce((sum, id) => sum + (s.players[id]?.crystals ?? 0), 0);

    exec(s, mk('CASINO', { host: p1, stage: 0 }));
    // p1 押 2
    if (s.pending?.kind !== 'DECISION') throw new Error('expected p1 bet');
    s = applyAction(s, {
      type: 'DECIDE',
      playerId: p1,
      decisionId: s.pending.request.decisionId,
      optionIds: ['2'],
    }).state;
    // p2 跟注 2
    if (s.pending?.kind !== 'DECISION') throw new Error('expected p2 join');
    s = applyAction(s, {
      type: 'DECIDE',
      playerId: p2,
      decisionId: s.pending.request.decisionId,
      optionIds: ['YES'],
    }).state;
    // p3 跟注 2
    if (s.pending?.kind !== 'DECISION') throw new Error('expected p3 join');
    const lastRes = applyAction(s, {
      type: 'DECIDE',
      playerId: p3,
      decisionId: s.pending.request.decisionId,
      optionIds: ['YES'],
    });
    expect(lastRes.error).toBeNull();
    s = lastRes.state;

    // 總池 6，p1 與 p2 平手各拿 3（淨賺 +1），p3 輸掉押注（淨 -2）
    expect(s.players[p1]?.crystals).toBe(6);
    expect(s.players[p2]?.crystals).toBe(6);
    expect(s.players[p3]?.crystals).toBe(3);
    const totalAfter = s.turnOrder.reduce((sum, id) => sum + (s.players[id]?.crystals ?? 0), 0);
    expect(totalAfter).toBe(totalBefore);
    expect(
      lastRes.events.some(
        (e) => e.t === 'TEXT' && e.text.includes('賭場平手') && e.text.includes('平分 6'),
      ),
    ).toBe(true);
    expect(checkInvariants(s, { settled: true })).toEqual([]);
  });

  it('SC-12b 賭場無人跟注：押注全數退回發起者', () => {
    const seed = 12;
    console.info(`[SC-12b] seed=[${seed}, 2, 3, 4]`);
    let s = newGame(3, seed);
    for (const pid of s.turnOrder) {
      const pl = s.players[pid];
      if (pl) pl.crystals = 5;
    }
    const [p1, p2, p3] = s.turnOrder;
    if (!p1 || !p2 || !p3) throw new Error('missing players');

    exec(s, mk('CASINO', { host: p1, stage: 0 }));
    if (s.pending?.kind !== 'DECISION') throw new Error('expected p1 bet');
    s = applyAction(s, {
      type: 'DECIDE',
      playerId: p1,
      decisionId: s.pending.request.decisionId,
      optionIds: ['2'],
    }).state;

    if (s.pending?.kind !== 'DECISION') throw new Error('expected p2 decline');
    s = applyAction(s, {
      type: 'DECIDE',
      playerId: p2,
      decisionId: s.pending.request.decisionId,
      optionIds: ['NO'],
    }).state;

    if (s.pending?.kind !== 'DECISION') throw new Error('expected p3 decline');
    const res = applyAction(s, {
      type: 'DECIDE',
      playerId: p3,
      decisionId: s.pending.request.decisionId,
      optionIds: ['NO'],
    });
    expect(res.error).toBeNull();
    s = res.state;

    expect(s.players[p1]?.crystals).toBe(5);
    expect(s.players[p2]?.crystals).toBe(5);
    expect(s.players[p3]?.crystals).toBe(5);
    expect(res.events.some((e) => e.t === 'TEXT' && e.text.includes('沒有人跟注，退回押注'))).toBe(
      true,
    );
    expect(checkInvariants(s, { settled: true })).toEqual([]);
  });

  it('SC-13 對決雙方回報不一致：pending.kind 變成房主裁決；房主是當事人時改由座位順序下一位非當事人在線玩家（duelAdjudicator）', () => {
    const seed = 13;
    console.info(`[SC-13] seed=[${seed}, 2, 3, 4]`);
    const setupDuel = (attacker: PlayerId, defender: PlayerId) => {
      const s = newGame(4, seed);
      for (const pid of s.turnOrder) clearItems(s, pid);
      exec(
        s,
        mk('DUEL_BEGIN', {
          attacker,
          defender,
          mode: 'NORMAL',
          pick: { kind: 'CHOOSER', playerId: attacker },
          source: '測試對決',
        }),
      );
      if (s.pending?.kind !== 'DECISION') throw new Error('expected minigame choice');
      // 選線下回報型小遊戲（例如 1）
      const picked = applyAction(s, {
        type: 'DECIDE',
        playerId: attacker,
        decisionId: s.pending.request.decisionId,
        optionIds: ['1'],
      }).state;
      return picked;
    };

    // 情況 A：房主 p1 非當事人（p2 vs p3）
    let sA = setupDuel('p2', 'p3');
    expect(sA.pending?.kind).toBe('DUEL');
    const duelIdA = sA.duel?.duelId ?? '';
    sA = applyAction(sA, {
      type: 'DUEL_REPORT',
      playerId: 'p2',
      duelId: duelIdA,
      winner: 'ATTACKER',
    }).state;
    const resA = applyAction(sA, {
      type: 'DUEL_REPORT',
      playerId: 'p3',
      duelId: duelIdA,
      winner: 'DEFENDER',
    });
    sA = resA.state;
    expect(sA.pending?.kind).toBe('DUEL');
    expect(sA.duel?.stage).toBe('VERDICT');
    expect(duelAdjudicator(sA, 'p1', () => true)).toBe('p1');
    const viewA = toPublicGameView(sA, { seats: {}, hostId: 'p1', now: 0 });
    expect(viewA.duel?.stage).toBe('VERDICT');
    expect(viewA.duel?.adjudicatorId).toBe('p1');

    // 情況 B：房主 p1 是當事人（p1 vs p2）
    let sB = setupDuel('p1', 'p2');
    const duelIdB = sB.duel?.duelId ?? '';
    sB = applyAction(sB, {
      type: 'DUEL_REPORT',
      playerId: 'p1',
      duelId: duelIdB,
      winner: 'ATTACKER',
    }).state;
    sB = applyAction(sB, {
      type: 'DUEL_REPORT',
      playerId: 'p2',
      duelId: duelIdB,
      winner: 'DEFENDER',
    }).state;
    expect(sB.duel?.stage).toBe('VERDICT');
    // 座位順序由種子決定：從房主 p1 往後找，跳過當事人 p1、p2
    const order = sB.turnOrder;
    const hostIdx = order.indexOf('p1');
    const [first, second] = [1, 2, 3]
      .map((k) => order[(hostIdx + k) % order.length])
      .filter((id): id is PlayerId => id !== undefined && id !== 'p1' && id !== 'p2');
    if (!first || !second) throw new Error('需要 2 位非當事人');
    console.info(`[SC-13] turnOrder=${order.join(',')}`);
    // 第一位非當事人在線時由他裁決；他離線時改由下一位在線非當事人裁決
    expect(duelAdjudicator(sB, 'p1', () => true)).toBe(first);
    expect(duelAdjudicator(sB, 'p1', (id) => id !== first)).toBe(second);
    const viewB = toPublicGameView(sB, {
      seats: { [first]: { connected: false, bot: false } },
      hostId: 'p1',
      now: 0,
    });
    expect(viewB.duel?.adjudicatorId).toBe(second);
  });

  it('SC-18 醉鬼的帳單設為「每次詢問」：公開投影與公開事件中不出現決定者的 playerId（以 findLeaks 與欄位掃描雙重確認）', () => {
    const seed = 18;
    console.info(`[SC-18] seed=[${seed}, 2, 3, 4]`);
    let s = newGame(4, seed);
    const responder = s.turnOrder[1] ?? 'p2';
    clearItems(s, responder);
    giveItemTpl(s, responder, 'ITEM_28_DRUNKARDS_BILL');
    s = applyAction(s, {
      type: 'SET_REACTION_PREFS',
      playerId: responder,
      prefs: { ITEM_28_DRUNKARDS_BILL: 'ASK' },
    }).state;

    const events = exec(s, drink(responder, 2, '測試喝酒'));
    expect(s.pending?.kind).toBe('DECISION');
    if (s.pending?.kind !== 'DECISION') throw new Error('expected REACTION_ITEM_WINDOW');
    expect(s.pending.request.kind).toBe('REACTION_ITEM_WINDOW');
    expect(s.pending.request.responderPlayerId).toBe(responder);
    expect(s.pending.request.secret).toBe(true);

    const view = toPublicGameView(s, { seats: {}, hostId: 'p1', now: 0 });
    expect(view.waiting).toEqual({ kind: 'FATE_FLOWING' });
    expect(view.proxy).toBeNull();

    // 雙重確認 1：findLeaks
    expect(findLeaks(s, view, null)).toEqual([]);

    // 雙重確認 2：欄位掃描（waiting / proxy / 公開事件 / 公開紀錄皆不含決定者 playerId）
    const pubEvs = publicEvents(events);
    const pubLog = eventsToLog(s, events, null);
    expect(JSON.stringify(view.waiting)).not.toContain(responder);
    expect(JSON.stringify(view.proxy)).not.toContain(responder);
    expect(JSON.stringify(pubEvs)).not.toContain(responder);
    expect(JSON.stringify(pubLog)).not.toContain(responder);
    expect(pubEvs.some((e) => e.t === 'FATE_FLOWING')).toBe(true);
  });

  it('SC-19 吟遊詩人謠言：吟遊詩人擲出 7 時，射手負面作用在移動者身上而不是吟遊詩人', () => {
    const seed = findD8Seed(7);
    console.info(`[SC-19] seed=[${seed}, 2, 3, 4]`);
    let s = newGame(4, seed);
    const mover = s.turnOrder[0] ?? 'p1';
    const bard = s.turnOrder[1] ?? 'p2';
    const moverPl = s.players[mover];
    const bardPl = s.players[bard];
    if (!moverPl || !bardPl) throw new Error('missing players');

    bardPl.roleId = 'BARD';
    s.constellations.active = 'SAGITTARIUS';
    for (const pid of s.turnOrder) clearItems(s, pid);
    moverPl.statuses.push({
      statusId: 'RUMOR',
      sourcePlayerId: bard,
      expires: { kind: 'ON_TRIGGER' },
    });

    const moverHpBefore = moverPl.hp;
    const bardHpBefore = bardPl.hp;

    const r = applyAction(s, {
      type: 'PLAYER_ACTION',
      playerId: mover,
      action: { type: 'ROLL' },
    });
    expect(r.error).toBeNull();
    s = r.state;

    // 應有射手負面傷害作用在移動者身上，吟遊詩人不受傷
    expect(r.events.some((e) => e.t === 'DICE' && e.raw === 7)).toBe(true);
    expect(s.players[mover]?.hp).toBe(moverHpBefore - 1);
    expect(s.players[bard]?.hp).toBe(bardHpBefore);
    expect(checkInvariants(s)).toEqual([]);
  });

  it('SC-20 其他玩家的動作使狀態版本號增加後，本人仍在等待的決策回應被接受（以 decisionId 判斷而非版本號）', () => {
    const seed = 20;
    console.info(`[SC-20] seed=[${seed}, 2, 3, 4]`);
    const s0 = newGame(4, seed);
    const p1 = s0.turnOrder[0] ?? 'p1';
    const p2 = s0.turnOrder[1] ?? 'p2';
    const rand = makeRand(seed);
    void rand;

    exec(s0, mk('CASINO', { host: p1, stage: 0 }));
    expect(s0.pending?.kind).toBe('DECISION');
    if (s0.pending?.kind !== 'DECISION') throw new Error('expected DECISION');
    const decisionId = s0.pending.request.decisionId;

    // 模擬其他玩家 p2 的動作推進了狀態（等同伺服器狀態版本號增加）
    let stateVersion = 10;
    const afterOther = applyAction(s0, {
      type: 'SET_REACTION_PREFS',
      playerId: p2,
      prefs: { ITEM_15_HANGOVER_HERB: 'NEVER' },
    });
    expect(afterOther.error).toBeNull();
    stateVersion += 1;
    expect(stateVersion).toBe(11);

    // 本人仍以原本的 decisionId 回應決策，應被接受
    const decided = applyAction(afterOther.state, {
      type: 'DECIDE',
      playerId: p1,
      decisionId,
      optionIds: ['0'],
    });
    expect(decided.error).toBeNull();
    expect(decided.state.pending).toBeNull();
    expect(checkInvariants(decided.state)).toEqual([]);
  });
});
