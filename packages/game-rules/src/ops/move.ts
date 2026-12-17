/**
 * 移動（規格書 §7.2～§7.4、設計文件通用規則 6、16、18）。
 * 逐格移動記錄經過的格子與玩家；直接放置不算經過。聖物護送在每格檢查。
 */
import { emit, defineOp, push, type S } from '../kernel.ts';
import type { Frame, PlayerId } from '../state/types.ts';
import { drink, mk, type LandFrame, type PassPlayersFrame, type PassTileFrame } from '../frames.ts';
import { BOARD, N, P, isAlive, nick, relicOf } from '../util.ts';
import { roleOf } from '../defs/role-def.ts';
import { declareVictory } from './victory.ts';
import { gainCrystals } from './stats.ts';

/** 經過或停在起點：技能重置（任何方向）；向前才有 +4 收入（摩羯負面沒有） */
export function onStart(s: S, id: PlayerId, forward: boolean, income: boolean): void {
  const p = P(s, id);
  if (p.isGhost) return;
  p.skillUsedThisLap = false;
  p.bardSongUsesThisLap = 0;
  if (forward && income) {
    if (s.constellations.active === 'CAPRICORN')
      emit(s, { t: 'TEXT', text: '摩羯負面：起點沒有收入', tone: 'BAD' });
    else gainCrystals(s, id, 4);
  }
}

/** 聖物護送檢查（規格書 §7.4）：只算向前移動或直接放置。回傳是否已獲勝 */
export function checkEscort(s: S, id: PlayerId, tile: number, forwardOrPlace: boolean): boolean {
  if (!forwardOrPlace || !isAlive(s, id)) return false;
  const r = relicOf(s, id);
  if (!r) return false;
  const rel = s.relics[r];
  if (tile === BOARD.temple) {
    if (rel.escortMode === 'DIRECT') {
      declareVictory(s, 'RELIC_ESCORT', [id], `${nick(s, id)}護送聖物抵達神殿！`);
      return true;
    }
    if (!rel.passedTempleCheckpoint) {
      rel.passedTempleCheckpoint = true;
      emit(s, {
        t: 'TEXT',
        text: `${nick(s, id)}的聖物通過神殿檢查點，再回到起點就獲勝`,
        tone: 'GOOD',
      });
    }
  }
  if (tile === BOARD.start && rel.escortMode === 'CHECKPOINT' && rel.passedTempleCheckpoint) {
    declareVictory(s, 'RELIC_ESCORT', [id], `${nick(s, id)}護送聖物回到起點！`);
    return true;
  }
  return false;
}

/** 連鎖移動與延後位移的守門。回傳 false 表示這次移動不執行（已延後或超過連鎖上限） */
function gateMove(s: S, f: Frame, chainExempt: boolean): boolean {
  if (s.turn.deferMoves) {
    s.turn.deferred.push(f);
    return false;
  }
  if (s.turn.inTile > 0 && !chainExempt) {
    if (s.turn.chainUsed >= 1) {
      emit(s, { t: 'TEXT', text: '已達連鎖移動上限，這次移動不執行', tone: 'INFO' });
      return false;
    }
    s.turn.chainUsed += 1;
  } else if (s.turn.inTile === 0 && !chainExempt) s.turn.chainUsed = 0;
  return true;
}

export interface StepMoveFrame extends Frame {
  op: 'STEP_MOVE';
  mover: PlayerId;
  steps: number;
  /** 1＝順時針（向前），−1＝後退 */
  dir: 1 | -1;
  /** 雙魚：往反方向走（同樣不算向前） */
  reverse: boolean;
  trigger: boolean;
  /** 立即再行動一次等已自行計算連鎖的移動 */
  chainExempt?: boolean;
  /** 戰車正位：沿途經過的玩家各喝幾杯 */
  passDrink?: number;
}
export const stepMove = defineOp<StepMoveFrame>('STEP_MOVE', (s, f) => {
  if (!gateMove(s, f, f.chainExempt ?? false)) return;
  const p = P(s, f.mover);
  const forward = f.dir === 1 && !f.reverse;
  const path: number[] = [];
  const passedTiles: number[] = [];
  const passedPlayers: PlayerId[] = [];
  let cur = p.tileId;
  for (let i = 1; i <= f.steps; i++) {
    cur = (((cur + f.dir) % N) + N) % N;
    path.push(cur);
    const last = i === f.steps;
    if (!last) {
      passedTiles.push(cur);
      for (const o of s.turnOrder)
        if (o !== f.mover && P(s, o).tileId === cur && !passedPlayers.includes(o))
          passedPlayers.push(o);
      if (cur === BOARD.start) onStart(s, f.mover, forward, true);
      if (!p.isGhost) roleOf(s, f.mover).onStepOver?.(s, f.mover, BOARD.tile(cur).type);
    }
    p.tileId = cur;
    if (checkEscort(s, f.mover, cur, forward)) {
      emit(s, { t: 'MOVE', playerId: f.mover, path, kind: 'STEP' });
      return;
    }
  }
  if (path.length > 0) emit(s, { t: 'MOVE', playerId: f.mover, path, kind: 'STEP' });
  s.turn.lastPassedPlayers = passedPlayers;
  if (f.passDrink) {
    push(
      s,
      ...passedPlayers
        .filter((x) => isAlive(s, x))
        .map((x) => drink(x, f.passDrink ?? 0, '戰車輾過')),
    );
  }
  if (!f.trigger) return;
  push(
    s,
    passBegin({}),
    ...passedTiles.map((t) => mk<PassTileFrame>('PASS_TILE', { mover: f.mover, tile: t })),
    ...(passedPlayers.length > 0
      ? [mk<PassPlayersFrame>('PASS_PLAYERS', { mover: f.mover, players: passedPlayers })]
      : []),
    passEnd({}),
    mk<LandFrame>('LAND', { mover: f.mover, tile: p.tileId, how: 'STEP', step: 0 }),
    runDeferred({}),
  );
});

export interface PlaceMoveFrame extends Frame {
  op: 'PLACE_MOVE';
  mover: PlayerId;
  tile: number;
  trigger: boolean;
  chainExempt?: boolean;
}
/** 直接放置（移動到某格、傳送、交換位置）：不算經過，越過起點沒有收入 */
export const placeMove = defineOp<PlaceMoveFrame>('PLACE_MOVE', (s, f) => {
  if (!gateMove(s, f, f.chainExempt ?? false)) return;
  const p = P(s, f.mover);
  p.tileId = f.tile;
  emit(s, { t: 'MOVE', playerId: f.mover, path: [f.tile], kind: 'PLACE' });
  s.turn.lastPassedPlayers = [];
  if (checkEscort(s, f.mover, f.tile, true)) return;
  if (f.trigger)
    push(
      s,
      mk<LandFrame>('LAND', { mover: f.mover, tile: f.tile, how: 'PLACE', step: 0 }),
      runDeferred({}),
    );
});

export interface SwapFrame extends Frame {
  op: 'SWAP_POSITIONS';
  a: PlayerId;
  b: PlayerId;
}
/** 交換位置：雙方直接放置，不觸發格子 */
export const swapPositions = defineOp<SwapFrame>('SWAP_POSITIONS', (s, f) => {
  if (!gateMove(s, f, false)) return;
  const pa = P(s, f.a);
  const pb = P(s, f.b);
  const ta = pa.tileId;
  pa.tileId = pb.tileId;
  pb.tileId = ta;
  emit(s, { t: 'MOVE', playerId: f.a, path: [pa.tileId], kind: 'PLACE' });
  emit(s, { t: 'MOVE', playerId: f.b, path: [pb.tileId], kind: 'PLACE' });
  if (checkEscort(s, f.a, pa.tileId, true)) return;
  checkEscort(s, f.b, pb.tileId, true);
});

const passBegin = defineOp<Frame & { op: 'PASS_BEGIN' }>('PASS_BEGIN', (s) => {
  s.turn.deferMoves = true;
  s.turn.inTile += 1;
});
const passEnd = defineOp<Frame & { op: 'PASS_END' }>('PASS_END', (s) => {
  s.turn.deferMoves = false;
  s.turn.inTile -= 1;
});
/** 經過效果延後的位移，在停留效果結算完後執行，算 1 次連鎖 */
const runDeferred = defineOp<Frame & { op: 'RUN_DEFERRED' }>('RUN_DEFERRED', (s) => {
  const list = s.turn.deferred;
  s.turn.deferred = [];
  if (list.length === 0) return;
  push(s, tileEnter({}), ...list, tileExit({}));
});
export const tileEnter = defineOp<Frame & { op: 'TILE_ENTER' }>('TILE_ENTER', (s) => {
  s.turn.inTile += 1;
});
export const tileExit = defineOp<Frame & { op: 'TILE_EXIT' }>('TILE_EXIT', (s) => {
  s.turn.inTile = Math.max(0, s.turn.inTile - 1);
});
