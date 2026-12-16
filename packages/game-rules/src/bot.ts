/**
 * 機器人：模擬器（規格書 §15.3）用隨機合法動作；全自動代行（§13.5）用保守策略。
 * 機器人的亂數由呼叫端提供（不使用 state.rng，以免改變對局結果）。
 */
import type { EngineAction, GameState, PlayerId } from './state/types.ts';
import { availableActions, defaultAnswer } from './engine.ts';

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

/** 全自動代行（§13.5）：決策採預設、對決交給伺服器隨機、自由行動直接擲骰／結束回合 */
export function autoAction(s: GameState, pid: PlayerId): EngineAction | null {
  const p = s.pending;
  if (!p) return null;
  if (p.kind === 'DECISION' && p.request.responderPlayerId === pid) {
    return {
      type: 'DECIDE',
      playerId: pid,
      decisionId: p.request.decisionId,
      optionIds: defaultAnswer(s),
    };
  }
  if (p.kind === 'FREE_ACTION' && p.playerId === pid) {
    const av = availableActions(s, pid);
    return {
      type: 'PLAYER_ACTION',
      playerId: pid,
      action: { type: av?.canRoll ? 'ROLL' : 'END_TURN' },
    };
  }
  return null;
}
