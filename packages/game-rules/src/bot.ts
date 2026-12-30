/**
 * 機器人：模擬器（規格書 §15.3）用隨機合法動作；全自動代行（§13.5）用保守策略。
 * 機器人的亂數由呼叫端提供（不使用 state.rng，以免改變對局結果）。
 */
import type { DecisionData, EngineAction, GameState, PlayerId } from './state/types.ts';
import { availableActions, defaultAnswer } from './engine.ts';
import { tavernPrice } from './ops/market.ts';
import { P, score } from './util.ts';

/** 代行買酒館後至少要留下的晶石（§13.5） */
const KEEP_CRYSTALS = 5;
/** 對自己明顯有利、問到就用的反應道具，依優先順序 */
const GOOD_REACTIONS = [
  'ITEM_15_HANGOVER_HERB',
  'ITEM_28_DRUNKARDS_BILL',
  'ITEM_07_AMULET_DIE',
  'ITEM_18_WOODEN_SHIELD',
];

export type Rand = (n: number) => number;

/** 簡單的可重現亂數（mulberry32） */
export function makeRand(seed: number): Rand {
  let a = seed >>> 0;
  return (n: number) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    const r = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    return Math.floor(r * n);
  };
}

/** 目前在等誰（決策回應者、自由行動的玩家、對決雙方） */
export function waitingOn(s: GameState): PlayerId[] {
  const p = s.pending;
  if (!p) return [];
  if (p.kind === 'DECISION') return [p.request.responderPlayerId];
  if (p.kind === 'FREE_ACTION') return [p.playerId];
  return s.duel ? [s.duel.attackerId, s.duel.defenderId] : [];
}

/** 隨機合法動作（模擬器） */
export function randomAction(s: GameState, rand: Rand): EngineAction | null {
  const p = s.pending;
  if (!p || s.phase === 'GAME_OVER') return null;
  if (p.kind === 'DECISION') {
    const { options, pick, decisionId, responderPlayerId } = p.request;
    const ids = options.map((o) => o.id);
    const n = pick.min + rand(pick.max - pick.min + 1);
    const chosen: string[] = [];
    const pool = [...ids];
    while (chosen.length < n && pool.length > 0) {
      const i = rand(pool.length);
      const [x] = pool.splice(i, 1);
      if (x !== undefined) chosen.push(x);
    }
    return { type: 'DECIDE', playerId: responderPlayerId, decisionId, optionIds: chosen };
  }
  if (p.kind === 'DUEL') {
    const d = s.duel;
    if (!d) return null;
    if (d.stage === 'VERDICT')
      return {
        type: 'DUEL_VERDICT',
        duelId: d.duelId,
        winner: rand(2) === 0 ? 'ATTACKER' : 'DEFENDER',
      };
    const who = d.reports.attacker === null ? d.attackerId : d.defenderId;
    const r = rand(10);
    const winner = r < 1 ? 'TIE' : r < 5 ? 'ATTACKER' : 'DEFENDER';
    // 九成機率雙方回報一致
    const other = d.reports.attacker ?? d.reports.defender;
    const agreed = other && rand(10) < 9 ? other : winner;
    return { type: 'DUEL_REPORT', playerId: who, duelId: d.duelId, winner: agreed };
  }
  const pid = p.playerId;
  const av = availableActions(s, pid);
  if (!av) return null;
  const choices: EngineAction[] = [];
  for (const it of av.items)
    if (it.usable)
      choices.push({
        type: 'PLAYER_ACTION',
        playerId: pid,
        action: { type: 'USE_ITEM', instanceId: it.instanceId },
      });
  for (const m of av.majors)
    if (m.usable)
      choices.push({
        type: 'PLAYER_ACTION',
        playerId: pid,
        action: { type: 'PLAY_MAJOR', instanceId: m.instanceId },
      });
  if (av.skill.usable)
    choices.push({ type: 'PLAYER_ACTION', playerId: pid, action: { type: 'USE_SKILL' } });
  const end: EngineAction = {
    type: 'PLAYER_ACTION',
    playerId: pid,
    action: { type: av.canRoll ? 'ROLL' : 'END_TURN' },
  };
  if (choices.length === 0 || rand(3) === 0) return end;
  return choices[rand(choices.length)] ?? end;
}

/** 代行買酒館：付完還留得下保留額才買；有地契優先用（比較便宜） */
function buyTavernAnswer(s: GameState, d: DecisionData): string | undefined {
  const frame = s.pending?.kind === 'DECISION' ? s.pending.frame : undefined;
  if (frame?.op !== 'BUY_TAVERN') return undefined;
  const { tile, discount } = frame as typeof frame & { tile: number; discount: number };
  const base = tavernPrice(s, tile, discount);
  const prices: [string, number][] = [
    ['DEED', Math.max(2, base - 2)],
    ['BUY', base],
  ];
  const crystals = P(s, d.responderPlayerId).crystals;
  return prices.find(
    ([id, price]) => crystals - price >= KEEP_CRYSTALS && d.options.some((o) => o.id === id),
  )?.[0];
}

/** 指定目標：綜合分數最高的對手優先 */
function targets(s: GameState, d: DecisionData): string[] {
  return d.options
    .flatMap((o) => (o.playerId && o.playerId !== d.subjectPlayerId ? [o] : []))
    .map((o) => ({ id: o.id, score: score(s, o.playerId ?? '') }))
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, d.pick.min))
    .map((o) => o.id);
}

/** 代行的決策（§13.5）；策略沒有明講的一律採預設 */
function autoAnswer(s: GameState, d: DecisionData): string[] {
  let chosen: string[] = [];
  if (d.kind === 'BUY_TAVERN') {
    const buy = buyTavernAnswer(s, d);
    if (buy) chosen = [buy];
  } else if (d.kind === 'BLACK_MARKET_BUY') {
    // 聖物買得起就買（買不起的不會出現在選項裡）
    const relic = d.options.find((o) => o.card?.kind === 'RELIC');
    if (relic) chosen = [relic.id];
  } else if (d.kind === 'CHOOSE_TARGET_PLAYER') {
    chosen = targets(s, d);
  } else if (d.kind === 'REACTION_ITEM_WINDOW') {
    const use = GOOD_REACTIONS.flatMap((t) => d.options.filter((o) => o.card?.templateId === t))[0];
    if (use) chosen = [use.id];
  }
  return chosen.length >= d.pick.min && chosen.length > 0 ? chosen : defaultAnswer(s);
}

/** 全自動代行（§13.5）：依簡單規則決定；自由行動先打大牌，再擲骰或結束回合 */
export function autoAction(s: GameState, pid: PlayerId): EngineAction | null {
  const p = s.pending;
  if (!p) return null;
  if (p.kind === 'DECISION' && p.request.responderPlayerId === pid) {
    return {
      type: 'DECIDE',
      playerId: pid,
      decisionId: p.request.decisionId,
      optionIds: autoAnswer(s, p.request),
    };
  }
  if (p.kind === 'FREE_ACTION' && p.playerId === pid) {
    const av = availableActions(s, pid);
    const major = av?.canRoll ? av.majors.find((m) => m.usable) : undefined;
    return {
      type: 'PLAYER_ACTION',
      playerId: pid,
      action: major
        ? { type: 'PLAY_MAJOR', instanceId: major.instanceId }
        : { type: av?.canRoll ? 'ROLL' : 'END_TURN' },
    };
  }
  return null;
}
