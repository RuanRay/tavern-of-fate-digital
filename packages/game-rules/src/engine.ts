/**
 * 引擎入口（規格書 §5.1）：applyAction(state, action) → { state, events, error }。
 * 不修改傳入的狀態（先深拷貝）；同一份狀態＋同一串動作＝相同結果。
 */
import type { AvailableActions } from '@tavern/protocol';
import { EngineError, emit, push, run, withEvents, type S } from './kernel.ts';
import { moveCard, tplOf } from './cards-zone.ts';
import type { EngineAction, Frame, GameEvent, GameState, PlayerId } from './state/types.ts';
import { P, itemsOf, majorsOf } from './util.ts';
import './ops/stats.ts';
import './ops/dice.ts';
import './ops/move.ts';
import './ops/market.ts';
import './ops/tiles.ts';
import './ops/casino.ts';
import './ops/constellation.ts';
import { duelOpenCups, duelReport, duelReportTimeout, duelVerdict } from './ops/duel.ts';
import { isInsteadOfRoll, itemUsableReason, useItem } from './ops/items.ts';
import { skillUsableReason } from './ops/skills.ts';
import { resolveCard, tarotName } from './ops/tarot.ts';
import { turn } from './ops/turn.ts';
import { scoreVictory } from './ops/victory.ts';
import './cards/index.ts';
import './defs/roles/index.ts';
import './defs/tiles.ts';
import { joinPlayer } from './setup.ts';

export interface ApplyResult {
  state: GameState;
  events: GameEvent[];
  /** 動作不合法時的原因（狀態不變） */
  error: string | null;
}

const clone = (s: GameState): GameState => JSON.parse(JSON.stringify(s)) as GameState;

export function applyAction(state: GameState, action: EngineAction): ApplyResult {
  const s = clone(state);
  let error: string | null = null;
  const { events } = withEvents(() => {
    error = dispatch(s, action);
    if (!error) run(s);
  });
  if (error) return { state, events: [], error };
  return { state: s, events, error: null };
}

/** 自由行動時段可做的事（手機按鈕；伺服器算好，手機不判斷） */
export function availableActions(s: GameState, pid: PlayerId): AvailableActions | null {
  const pend = s.pending;
  if (s.phase !== 'IN_TURN' || pend?.kind !== 'FREE_ACTION' || pend.playerId !== pid) return null;
  const p = P(s, pid);
  const w = pend.window;
  const skillReason = p.isGhost ? '亡魂的技能失效' : skillUsableReason(s, pid);
  return {
    canRoll: w === 'A',
    canEndTurn: w === 'B',
    skill: skillReason ? { usable: false, reason: skillReason } : { usable: true },
    majors: majorsOf(s, pid).map((id) => {
      const reason = majorReason(s, pid, id);
      return reason ? { instanceId: id, usable: false, reason } : { instanceId: id, usable: true };
    }),
    items: itemsOf(s, pid).map((id) => {
      const reason = itemUsableReason(s, pid, tplOf(s, id), w);
      return reason ? { instanceId: id, usable: false, reason } : { instanceId: id, usable: true };
    }),
  };
}

function majorReason(s: S, pid: PlayerId, id: string): string | null {
  if (s.turn.majorPlayed) return '這回合已打過大牌';
  const p = P(s, pid);
  const t = s.tarot[id];
  if (!t) return '沒有這張牌';
  if (p.isGhost) return t.templateId === 'MAJOR_20_JUDGEMENT' ? null : '亡魂只能打出審判';
  return null;
}

function dispatch(s: S, a: EngineAction): string | null {
  if (s.phase === 'GAME_OVER' && a.type !== 'SET_REACTION_PREFS') return '遊戲已結束';
  switch (a.type) {
    case 'PLAYER_ACTION':
      return playerAction(s, a.playerId, a.action);
    case 'DECIDE':
      return decide(s, a.playerId, a.decisionId, a.optionIds);
    case 'TIMEOUT':
      return timeout(s, a.decisionId);
    case 'DUEL_REPORT':
      if (s.duel?.duelId !== a.duelId) return '對決已結束';
      return duelReport(s, a.playerId, a.winner);
    case 'DUEL_OPEN_CUPS':
      if (s.duel?.duelId !== a.duelId) return '對決已結束';
      return duelOpenCups(s, a.playerId);
    case 'DUEL_VERDICT':
      if (s.duel?.duelId !== a.duelId) return '對決已結束';
      if (s.duel.stage !== 'VERDICT' && a.winner !== 'RANDOM') return '目前不需要裁決';
      return duelVerdict(s, a.winner);
    case 'DUEL_REPORT_TIMEOUT':
      if (s.duel?.duelId !== a.duelId || s.pending?.kind !== 'DUEL') return '對決已結束';
      return duelReportTimeout(s);
    case 'DUEL_AUTO':
      if (s.duel?.duelId !== a.duelId || s.pending?.kind !== 'DUEL') return '對決已結束';
      return duelVerdict(s, 'RANDOM');
    case 'SET_REACTION_PREFS':
      s.reactionPrefs[a.playerId] = { ...(s.reactionPrefs[a.playerId] ?? {}), ...a.prefs };
      return null;
    case 'END_GAME_EARLY':
      s.pending = null;
      s.effectStack = [];
      s.duel = null;
      s.dice = null;
      s.stats.partial = true;
      scoreVictory(s, 'EARLY_END');
      return null;
    case 'PLAYER_JOIN':
      return joinPlayer(s, a.playerId, a.nickname, a.insertAfterPlayerId, a.roleId);
  }
}

/** 取出自由行動時段的 TURN 框 */
function popFreeFrame(s: S): Frame {
  const top = s.effectStack.pop();
  if (!top || top.op !== 'TURN') throw new EngineError('自由行動時段的狀態不一致');
  return top;
}

function playerAction(
  s: S,
  pid: PlayerId,
  act: import('@tavern/protocol').PlayerAction,
): string | null {
  const pend = s.pending;
  if (pend?.kind !== 'FREE_ACTION' || pend.playerId !== pid) return '現在不是你的行動時段';
  const p = P(s, pid);
  switch (act.type) {
    case 'ROLL': {
      if (pend.window !== 'A') return '已經移動過了';
      s.pending = null;
      popFreeFrame(s);
      push(s, turn('ROLL', pid));
      return null;
    }
    case 'END_TURN': {
      if (pend.window !== 'B') return '還沒移動';
      s.pending = null;
      popFreeFrame(s);
      push(s, turn('ACTION_END', pid));
      return null;
    }
    case 'USE_SKILL': {
      const reason = p.isGhost ? '亡魂的技能失效' : skillUsableReason(s, pid);
      if (reason) return reason;
      s.pending = null;
      push(s, { op: 'SKILL_EFFECT', by: pid, stage: 0 });
      return null;
    }
    case 'PLAY_MAJOR': {
      const z = s.zones[act.instanceId];
      if (z?.zone !== 'HAND_MAJOR' || z.playerId !== pid) return '你沒有這張大牌';
      const reason = majorReason(s, pid, act.instanceId);
      if (reason) return reason;
      const t = s.tarot[act.instanceId];
      if (!t) return '沒有這張牌';
      s.pending = null;
      s.turn.majorPlayed = true;
      t.isPublic = true;
      moveCard(s, act.instanceId, { zone: 'RESOLVING', ownerId: pid });
      emit(s, {
        t: 'TAROT',
        drawerId: pid,
        templateId: t.templateId,
        orientation: t.orientation,
        deck: 'MAJOR',
      });
      emit(s, {
        t: 'TEXT',
        text: `${p.nickname}打出大牌「${tarotName(t.templateId)}」${t.orientation === 'UPRIGHT' ? '正位' : '逆位'}`,
        tone: 'INFO',
        card: { kind: 'MAJOR', templateId: t.templateId, orientation: t.orientation },
      });
      push(s, ...resolveCard(act.instanceId, pid, pid));
      return null;
    }
    case 'USE_ITEM': {
      const z = s.zones[act.instanceId];
      if (z?.zone !== 'HAND_ITEM' || z.playerId !== pid) return '你沒有這張道具';
      const tpl = tplOf(s, act.instanceId);
      const reason = itemUsableReason(s, pid, tpl, pend.window);
      if (reason) return reason;
      s.pending = null;
      if (isInsteadOfRoll(tpl)) {
        popFreeFrame(s);
        s.turn.duelThisMove = false;
        push(s, turn('AFTER_MOVE', pid));
      }
      useItem(s, pid, act.instanceId);
      return null;
    }
  }
}

function decide(s: S, pid: PlayerId, decisionId: string, optionIds: string[]): string | null {
  const pend = s.pending;
  if (pend?.kind !== 'DECISION' || pend.request.decisionId !== decisionId)
    return '這個決策已經結束';
  const req = pend.request;
  if (req.responderPlayerId !== pid) return '不是你要做的決定';
  const ids = new Set(req.options.map((o) => o.id));
  const uniq = [...new Set(optionIds)];
  if (uniq.some((x) => !ids.has(x))) return '選項不存在';
  if (uniq.length < req.pick.min || uniq.length > req.pick.max)
    return `要選 ${req.pick.min}～${req.pick.max} 個`;
  s.pending = null;
  push(s, { ...pend.frame, answer: uniq });
  return null;
}

/** 逾時：決策採預設選項；自由行動時段 A 自動擲骰、B 自動結束回合 */
function timeout(s: S, decisionId: string): string | null {
  const pend = s.pending;
  if (pend?.kind === 'FREE_ACTION' && decisionId === 'FREE') {
    s.pending = null;
    popFreeFrame(s);
    push(s, turn(pend.window === 'A' ? 'ROLL' : 'ACTION_END', pend.playerId));
    return null;
  }
  if (pend?.kind !== 'DECISION' || pend.request.decisionId !== decisionId)
    return '這個決策已經結束';
  return decide(s, pend.request.responderPlayerId, decisionId, defaultAnswer(s));
}

/** 目前決策的預設回應（逾時與全自動代行用） */
export function defaultAnswer(s: GameState): string[] {
  const pend = s.pending;
  if (pend?.kind !== 'DECISION') return [];
  const { pick, options, defaultOptionId } = pend.request;
  if (pick.min === 0) return [];
  const ids = options.map((o) => o.id);
  const first = ids.includes(defaultOptionId) ? [defaultOptionId] : [];
  return [...first, ...ids.filter((x) => x !== defaultOptionId)].slice(0, pick.min);
}

export { createGame, joinPlayer } from './setup.ts';
