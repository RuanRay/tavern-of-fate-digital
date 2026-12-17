/**
 * 回合流程（設計文件「回合流程」「死亡與亡魂」「星座與月相」；規格書 §6.1、§6.2）。
 * 自由行動時段 A（擲骰前）與 B（移動後）以 pending FREE_ACTION 等玩家操作；玩家的行動由 engine.ts 疊在 TURN 框之上。
 */
import { again, defineOp, emit, opt, ask, push } from '../kernel.ts';
import { isTop2, isMax, isMid2, flip } from '../dice-math.ts';
import {
  mk,
  damage,
  drink,
  type FindOpponentFrame,
  type MoveRollFrame,
  type TurnFrame,
} from '../frames.ts';
import type { Frame, PlayerId, TurnState } from '../state/types.ts';
import {
  P,
  alive,
  clockwiseFrom,
  fwd,
  hasStatus,
  isAlive,
  nextAlive,
  nick,
  relicOf,
  removeStatus,
  untargetable,
} from '../util.ts';
import { roleOf } from '../defs/role-def.ts';
import { diceStart, type DiceResult } from './dice.ts';
import { lastSeatBeforeStarter, switchConstellation } from './constellation.ts';
import { stepMove } from './move.ts';
import { gainSoulFire, reviveOp, setDrunk, transferCrystals } from './stats.ts';
import { drawTarot } from './tarot.ts';
import { declareVictory, scoreVictory } from './victory.ts';

export const turn = (step: TurnFrame['step'], playerId: PlayerId, idx?: number) =>
  mk<TurnFrame>('TURN', { step, playerId, ...(idx !== undefined ? { idx } : {}) });

export function freshTurn(playerId: PlayerId): TurnState {
  return {
    playerId,
    majorPlayed: false,
    duelThisMove: false,
    chainUsed: 0,
    moved: false,
    paused: false,
    ghost: false,
    bardSongThisMove: false,
    instructionCount: 0,
    inTile: 0,
    deferMoves: false,
    deferred: [],
    lastPassedPlayers: [],
    ariesDuelPending: false,
    switchPending: false,
  };
}

defineOp<TurnFrame>('TURN', (s, f) => {
  const pid = f.playerId;
  const p = P(s, pid);
  s.turnStep = f.step;
  switch (f.step) {
    case 'BEGIN': {
      s.turnOwnerId = pid;
      s.turn = freshTurn(pid);
      s.stats.actionCount += 1;
      emit(s, { t: 'TURN_START', playerId: pid });
      // 「到你下次行動前」的狀態在此結束（通用規則 12）
      for (const id of s.turnOrder) {
        const x = P(s, id);
        x.statuses = x.statuses.filter(
          (st) =>
            !(st.expires.kind === 'SUBJECT_NEXT_TURN_START' && id === pid) &&
            !(st.expires.kind === 'SOURCE_NEXT_TURN_START' && st.sourcePlayerId === pid),
        );
      }
      // 淘汰勝利：其他人都是亡魂，且維持到你下一次行動開始
      if (s.eliminationCandidateId === pid && isAlive(s, pid) && alive(s).length === 1) {
        declareVictory(s, 'ELIMINATION', [pid], `其他人都還是亡魂，${p.nickname}淘汰勝利！`);
        return;
      }
      if (hasStatus(s, pid, 'PAUSED')) {
        removeStatus(s, pid, 'PAUSED');
        s.turn.paused = true;
        emit(s, { t: 'TEXT', text: `${p.nickname}這次行動暫停`, tone: 'INFO' });
        push(s, turn('TURN_END', pid, 0));
        return;
      }
      s.moon.position += 1;
      emit(s, { t: 'MOON', position: s.moon.position, max: s.moon.max });
      if (s.moon.position >= s.moon.max) s.turn.switchPending = true;
      if (p.isGhost) {
        if (p.soulFire >= 7) {
          emit(s, { t: 'TEXT', text: `${p.nickname}魂火達 7，立即復活`, tone: 'GOOD' });
          push(s, reviveOp({ target: pid, step: 0 }), turn('FREE_A', pid));
          return;
        }
        s.turn.ghost = true;
        push(s, turn('GHOST_FREE', pid));
        return;
      }
      push(s, turn('FREE_A', pid));
      return;
    }
    case 'FREE_A':
    case 'FREE_B':
    case 'GHOST_FREE': {
      if (f.step === 'GHOST_FREE' && !p.isGhost) {
        // 在自己的回合以審判、還魂符復活：接著照活人的方式進行
        s.turn.ghost = false;
        push(s, turn('FREE_A', pid));
        return;
      }
      if (f.step !== 'GHOST_FREE' && p.isGhost) {
        push(s, turn('TURN_END', pid, 0));
        return;
      }
      push(s, f);
      s.pending = { kind: 'FREE_ACTION', playerId: pid, window: f.step === 'FREE_B' ? 'B' : 'A' };
      return;
    }
    case 'ROLL':
      push(s, mk<MoveRollFrame>('MOVE_ROLL', { mover: pid, stage: 0 }), turn('AFTER_MOVE', pid));
      return;
    case 'AFTER_MOVE': {
      s.turn.moved = true;
      const frames: Frame[] = [];
      if (s.turn.ariesDuelPending && isAlive(s, pid)) {
        s.turn.ariesDuelPending = false;
        frames.push(
          mk<FindOpponentFrame>('FIND_OPPONENT', {
            attacker: pid,
            rule: 'NEAREST',
            source: '牡羊負面：擲出 1 必須對決',
          }),
        );
      }
      if (s.turn.ghost) {
        const g = P(s, pid);
        if (g.isGhost) {
          g.ghostActionCount += 1;
          if (g.ghostActionCount % 3 === 0) gainSoulFire(s, pid, 1);
        }
        frames.push(turn('TURN_END', pid, 0));
      } else frames.push(turn('FREE_B', pid));
      push(s, ...frames);
      return;
    }
    case 'ACTION_END': {
      if (!s.turn.paused && isAlive(s, pid) && s.constellations.active === 'SAGITTARIUS') {
        push(s, mk('SAGITTARIUS', { shooter: pid, stage: 0 }), turn('TURN_END', pid, 0));
        return;
      }
      push(s, turn('TURN_END', pid, 0));
      return;
    }
    case 'TURN_END': {
      // 斷片檢查：從回合剛結束的玩家開始順時針
      const order = clockwiseFrom(s, pid);
      // 斷片抽到的牌可能讓已檢查過的人又到 5：再從頭檢查（最多 3 輪），確保回合結束時所有活人醉意 ≤ 4
      const limit = order.length * 3;
      for (let k = f.idx ?? 0; k < limit; k++) {
        const id = order[k % order.length];
        if (id && isAlive(s, id) && P(s, id).drunkenness >= 5) {
          push(s, mk('BLACKOUT', { target: id, stage: 0 }), turn('TURN_END', pid, k + 1));
          return;
        }
        if (
          k % order.length === order.length - 1 &&
          !alive(s).some((x) => P(s, x).drunkenness >= 5)
        )
          break;
      }
      push(s, turn('CONSTELLATION', pid));
      return;
    }
    case 'CONSTELLATION': {
      if (s.turn.switchPending) switchConstellation(s, pid);
      else if (s.isFinalRound && pid === lastSeatBeforeStarter(s)) scoreVictory(s, 'HIGHEST_SCORE');
      if (s.phase === 'GAME_OVER') return;
      push(s, turn('NEXT', pid));
      return;
    }
    case 'NEXT': {
      const i = s.turnOrder.indexOf(pid);
      const nextId = s.turnOrder[(i + 1) % s.turnOrder.length] ?? pid;
      push(s, turn('BEGIN', nextId));
      return;
    }
  }
});

/** 斷片：抽 1 張小牌，由下家決定轉向與所有選擇（晨星聖杯持有者自己決定），結算後醉意歸 0 */
defineOp<Frame & { op: 'BLACKOUT'; target: PlayerId; stage: number }>('BLACKOUT', (s, f) => {
  const p = P(s, f.target);
  if (f.stage === 0) {
    if (p.isGhost) return;
    const chooser =
      relicOf(s, f.target) === 'MORNINGSTAR_CHALICE'
        ? f.target
        : (nextAlive(s, f.target) ?? f.target);
    const st = s.stats.perPlayer[f.target];
    if (st) st.blackouts += 1;
    emit(s, { t: 'BLACKOUT', playerId: f.target });
    emit(s, {
      t: 'TEXT',
      text:
        chooser === f.target
          ? `${p.nickname}斷片了`
          : `${p.nickname}斷片了，由${nick(s, chooser)}替他決定`,
      tone: 'BAD',
    });
    push(s, drawTarot('MINOR', f.target, { chooser }), again(f, { stage: 1 }));
    return;
  }
  if (!p.isGhost) setDrunk(s, f.target, 0);
});

/** 射手正面：行動結束時可向前方最近的活人射箭，擲 D8 出 7 或 8 時他給你 2 晶石 */
defineOp<
  Frame & {
    op: 'SAGITTARIUS';
    shooter: PlayerId;
    stage: number;
    target?: PlayerId;
    results?: DiceResult[];
  }
>('SAGITTARIUS', (s, f) => {
  if (f.stage === 0) {
    const here = P(s, f.shooter).tileId;
    const cands = alive(s).filter((x) => x !== f.shooter && !untargetable(s, x));
    if (cands.length === 0) return;
    const d = Math.min(...cands.map((x) => fwd(here, P(s, x).tileId)));
    const near = cands.filter((x) => fwd(here, P(s, x).tileId) === d);
    const ans = ask(s, f, {
      responder: f.shooter,
      kind: 'CHOOSE_TARGET_PLAYER',
      prompt: '射手正面：要向前方最近的活人射箭嗎？（擲出 7 或 8 時他給你 2 晶石）',
      options: [opt('NONE', '不射'), ...near.map((x) => opt(x, nick(s, x), { playerId: x }))],
      defaultOptionId: near[0] ?? 'NONE',
    });
    if (!ans) return;
    const t = ans[0];
    if (!t || t === 'NONE' || !near.includes(t)) return;
    push(
      s,
      diceStart({
        purpose: 'SAGITTARIUS',
        rollers: [{ rollerId: f.shooter, moverId: f.shooter }],
        starter: f.shooter,
        comparison: false,
        then: again(f, { stage: 1, target: t }),
      }),
    );
    return;
  }
  const r = f.results?.[0];
  if (r && f.target && isTop2(r.final, r.die)) {
    emit(s, { t: 'TEXT', text: `${nick(s, f.shooter)}射中${nick(s, f.target)}！`, tone: 'GOOD' });
    transferCrystals(s, f.target, f.shooter, 2);
  }
});

/** 移動擲骰（含謠言、立即再行動一次） */
defineOp<MoveRollFrame>('MOVE_ROLL', (s, f) => {
  if (f.extra) {
    if (s.turn.deferMoves) {
      s.turn.deferred.push(f);
      return;
    }
    if (s.turn.inTile > 0 && s.turn.chainUsed >= 1) {
      emit(s, { t: 'TEXT', text: '已達連鎖移動上限，這次移動不執行', tone: 'INFO' });
      return;
    }
  }
  const mover = P(s, f.mover);
  let roller = f.mover;
  const rumor = mover.statuses.find((x) => x.statusId === 'RUMOR');
  if (rumor) {
    removeStatus(s, f.mover, 'RUMOR');
    if (rumor.sourcePlayerId && isAlive(s, rumor.sourcePlayerId)) {
      roller = rumor.sourcePlayerId;
      emit(s, {
        t: 'TEXT',
        text: `謠言：${nick(s, roller)}替${mover.nickname}擲移動骰`,
        tone: 'INFO',
      });
    }
  }
  push(
    s,
    diceStart({
      purpose: 'MOVE',
      rollers: [{ rollerId: roller, moverId: f.mover }],
      starter: roller,
      comparison: false,
      then: mk('MOVE_APPLY', { mover: f.mover, stage: 0, extra: f.extra ?? false }),
    }),
  );
});

interface MoveApplyFrame extends Frame {
  op: 'MOVE_APPLY';
  mover: PlayerId;
  stage: number;
  extra: boolean;
  results?: DiceResult[];
  steps?: number;
  forcedReverse?: boolean;
}
defineOp<MoveApplyFrame>('MOVE_APPLY', (s, f) => {
  const r = f.results?.[0];
  if (!r) return;
  const p = P(s, f.mover);
  const c = s.constellations.active;
  if (f.stage === 0) {
    const frames: Frame[] = [];
    let forcedReverse = false;
    if (!p.isGhost) {
      if (isMax(r.raw, r.die)) {
        for (const g of alive(s)) if (g !== f.mover) roleOf(s, g).onOthersMaxRoll?.(s, g);
      }
      if (c === 'SAGITTARIUS' && isTop2(r.raw, r.die))
        frames.push(damage(f.mover, 1, null, '射手負面：擲出 7 或 8'));
      if (c === 'LIBRA' && isMid2(r.raw, r.die))
        frames.push(drink(f.mover, 1, '天秤負面：擲出 4 或 5'));
      if (c === 'ARIES' && r.raw === 1) s.turn.ariesDuelPending = true;
      if (c === 'PISCES' && r.raw === 1) forcedReverse = true;
    }
    push(s, ...frames, again(f, { stage: 1, steps: r.final, forcedReverse }));
    return;
  }
  let steps = f.steps ?? r.final;
  let reverse = f.forcedReverse ?? false;
  if (f.stage === 1 && !p.isGhost) {
    const options = [];
    if (c === 'LIBRA') options.push(opt('LIBRA', `天秤：點數改成 ${flip(steps, r.die)}`));
    if (c === 'PISCES' && !reverse) options.push(opt('PISCES', '雙魚：往反方向走'));
    const talent = roleOf(s, f.mover).moveOption;
    if (talent?.available(steps)) options.push(opt(p.roleId, talent.label));
    if (c === 'ARIES') options.push(opt('ARIES', '牡羊：多走 1 格'));
    if (options.length > 0) {
      const ans = ask(s, f, {
        responder: f.mover,
        kind: 'CHOOSE_OPTION',
        prompt: `擲出 ${steps}，要調整嗎？（可複選，也可都不選）`,
        options,
        pick: { min: 0, max: options.length },
        defaultOptionId: '',
      });
      if (!ans) return;
      if (ans.includes('LIBRA')) steps = flip(steps, r.die);
      if (ans.includes('PISCES')) reverse = true;
      if (talent && ans.includes(p.roleId)) steps = talent.apply(steps);
      if (ans.includes('ARIES')) steps += 1;
    }
  }
  if (hasStatus(s, f.mover, 'WRAITH_CHAINED')) {
    removeStatus(s, f.mover, 'WRAITH_CHAINED');
    steps = Math.max(1, steps - 3);
    emit(s, { t: 'TEXT', text: `${p.nickname}被怨靈鎖鏈拖住，少走 3 格`, tone: 'BAD' });
  }
  s.turn.duelThisMove = false;
  s.turn.bardSongThisMove = false;
  push(s, stepMove({ mover: f.mover, steps, dir: reverse ? -1 : 1, reverse, trigger: true }));
});
