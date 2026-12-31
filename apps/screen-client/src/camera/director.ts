/**
 * 鏡頭導演（任務 P3-09）：把一整段演出腳本換成鏡頭指令。純函式，不依賴 Phaser。
 * 輸入只有公開演出與公開投影；誰在考慮、誰在偷看都不會讓鏡頭移動（SC-18）。
 */
import type { PublicGameView, VisualAction } from '@tavern/protocol';
import type { CameraCue, CameraShot, Shots } from './types.ts';

/** 每回合最多移動幾次，超過就不動 */
export const MAX_MOVES = 6;
/** 兩次移動至少隔多久 */
export const MIN_GAP_MS = 400;
/** 走幾步以上要先拉遠 */
const LONG_WALK = 5;
/** 每邊 7 段，四角的格號是 7 的倍數 */
const CORNER = 7;

export interface DirectorState {
  shot: CameraShot;
  moves: number;
}
export const DIRECTOR_START: DirectorState = { shot: { kind: 'OVERVIEW' }, moves: 0 };

const cue = (shot: CameraShot, durationMs: number, holdMs: number): CameraCue => ({
  shot,
  durationMs,
  holdMs,
});
const HOLD = cue({ kind: 'HOLD' }, 0, 0);
const OVERVIEW: CameraShot = { kind: 'OVERVIEW' };

type Kind = VisualAction['kind'];
/** 玩家卡上的演出：連續幾個算同一步驟 */
const ON_CARDS: ReadonlySet<Kind> = new Set<Kind>(['STAT_CHANGE', 'DRINK']);
/** 發生在格子上的事件：連續幾個合併成一個鏡頭 */
const ON_TILES: ReadonlySet<Kind> = new Set<Kind>([
  'TAVERN_OWNER',
  'RELIC',
  'PLAYER_DIED',
  'PLAYER_REVIVED',
  'BLACKOUT',
]);
const IN_COURT: ReadonlySet<Kind> = new Set<Kind>([
  'REVEAL_TAROT',
  'DRAW_HIDDEN',
  'MARKET_REFILL',
  'CONSTELLATION_SWITCH',
  'MOON_ADVANCE',
]);

/** 從第 i 個開始，連續屬於 kinds 的步驟；i 不是這一串的開頭時回 null */
function runFrom(script: VisualAction[], i: number, kinds: ReadonlySet<Kind>) {
  const before = script[i - 1];
  if (before && kinds.has(before.kind)) return null;
  let end = i;
  for (let a = script[end]; a && kinds.has(a.kind); a = script[end]) end++;
  return script.slice(i, end);
}

interface Board {
  tileOf: Map<string, number>;
  ownerOf: Map<number, string | null>;
}

/** 付租金：停在別人酒館的人晶石變少，擁有者變多。腳本沒有寫原因，用公開資料推斷 */
function rentTiles(run: VisualAction[], { tileOf, ownerOf }: Board): number[] | null {
  const crystals = run.flatMap((a) =>
    a.kind === 'STAT_CHANGE' && a.stat === 'CRYSTALS' ? [a] : [],
  );
  for (const paid of crystals.filter((a) => a.to < a.from)) {
    const tavern = tileOf.get(paid.playerId);
    const owner = tavern === undefined ? null : ownerOf.get(tavern);
    if (tavern === undefined || !owner || owner === paid.playerId) continue;
    if (!crystals.some((a) => a.playerId === owner && a.to > a.from)) continue;
    return [tavern, tileOf.get(owner) ?? tavern];
  }
  return null;
}

function tilesOf(a: VisualAction, { tileOf }: Board): number[] {
  const at = (id: string | null | undefined) => (id ? tileOf.get(id) : undefined);
  const found =
    a.kind === 'TAVERN_OWNER'
      ? [a.tileId, at(a.ownerId)]
      : a.kind === 'RELIC'
        ? a.change === 'DROPPED' || a.change === 'PICKED_UP'
          ? [a.tileId ?? at(a.playerId)]
          : []
        : a.kind === 'PLAYER_DIED' || a.kind === 'PLAYER_REVIVED' || a.kind === 'BLACKOUT'
          ? [at(a.playerId)]
          : [];
  return found.filter((t) => t !== undefined);
}

const HOLD_ON_TILE: Partial<Record<Kind, number>> = { TAVERN_OWNER: 700, RELIC: 800 };

function frame(tiles: number[]): CameraShot {
  const tileIds = [...new Set(tiles)];
  const [only] = tileIds;
  return tileIds.length === 1 && only !== undefined
    ? { kind: 'FOCUS_TILE', tileId: only }
    : { kind: 'FRAME_TILES', tileIds };
}

function walk(a: VisualAction & { kind: 'MOVE_TOKEN' }, from: number | undefined): Shots {
  const end = a.path.at(-1);
  if (end === undefined) return { before: [HOLD], after: [] };
  const far = a.path.length >= LONG_WALK || a.path.slice(0, -1).some((t) => t % CORNER === 0);
  return {
    before: [
      ...(far ? [cue(frame([from ?? end, end]), 600, 0)] : []),
      cue({ kind: 'FOLLOW_TOKEN', playerId: a.playerId }, 0, 0),
    ],
    after: [cue({ kind: 'FOCUS_TILE', tileId: end }, MIN_GAP_MS, 500)],
  };
}

function shotsFor(script: VisualAction[], i: number, board: Board): Shots {
  const a = script[i];
  const only = (c: CameraCue): Shots => ({ before: [c], after: [] });
  if (!a) return only(HOLD);
  if (a.kind === 'TURN_START') {
    const tileId = board.tileOf.get(a.playerId);
    return {
      before: [
        cue(OVERVIEW, 800, MIN_GAP_MS),
        ...(tileId === undefined ? [] : [cue({ kind: 'FOCUS_TILE', tileId }, 700, 600)]),
      ],
      after: [],
    };
  }
  if (a.kind === 'MOVE_TOKEN') return walk(a, board.tileOf.get(a.playerId));
  if (a.kind === 'PLACE_TOKEN')
    return only(cue(frame([board.tileOf.get(a.playerId) ?? a.tileId, a.tileId]), 0, 800));
  if (a.kind === 'GAME_OVER') return only(cue(OVERVIEW, 800, 0));
  if (IN_COURT.has(a.kind)) return only(cue({ kind: 'COURT' }, 500, 0));
  if (ON_CARDS.has(a.kind)) {
    const run = runFrom(script, i, ON_CARDS) ?? [];
    const people = new Set(run.flatMap((x) => ('playerId' in x && x.playerId ? [x.playerId] : [])));
    if (people.size >= 3) return only(cue(OVERVIEW, 600, 0));
    const rent = rentTiles(run, board);
    return only(rent ? cue(frame(rent), 500, 700) : HOLD);
  }
  if (ON_TILES.has(a.kind)) {
    const run = runFrom(script, i, ON_TILES) ?? [];
    const tiles = run.flatMap((x) => tilesOf(x, board));
    const holdMs = Math.max(0, ...run.map((x) => HOLD_ON_TILE[x.kind] ?? 900));
    return only(tiles.length > 0 ? cue(frame(tiles), 500, holdMs) : HOLD);
  }
  return only(HOLD);
}

const same = (a: CameraShot, b: CameraShot) => JSON.stringify(a) === JSON.stringify(b);

/** 整段腳本的鏡頭，和 script 一一對應。state 接續上一段（鏡頭在哪、這回合動過幾次） */
export function direct(
  script: VisualAction[],
  game: PublicGameView,
  state: DirectorState = DIRECTOR_START,
): { shots: Shots[]; state: DirectorState } {
  const board: Board = {
    tileOf: new Map(game.players.map((p) => [p.id, p.tileId])),
    ownerOf: new Map(game.taverns.map((t) => [t.tileId, t.ownerId])),
  };
  let { shot, moves } = state;
  const settle = (c: CameraCue, always: boolean): CameraCue => {
    if (c.shot.kind === 'HOLD' || same(c.shot, shot)) return HOLD;
    if (moves >= MAX_MOVES && !always) return HOLD;
    moves++;
    shot = c.shot;
    return c;
  };
  const shots = script.map((a, i) => {
    const raw = shotsFor(script, i, board);
    if (a.kind === 'TURN_START') moves = 0;
    const always = a.kind === 'GAME_OVER';
    const settled = {
      before: raw.before.map((c) => settle(c, always)),
      after: raw.after.map((c) => settle(c, always)),
    };
    if (a.kind === 'MOVE_TOKEN') board.tileOf.set(a.playerId, a.path.at(-1) ?? 0);
    if (a.kind === 'PLACE_TOKEN') board.tileOf.set(a.playerId, a.tileId);
    if (a.kind === 'TAVERN_OWNER') board.ownerOf.set(a.tileId, a.ownerId);
    return settled;
  });
  return { shots, state: { shot, moves } };
}

/** 落後時追趕：移動時間減半、不停留 */
export const hurry = (c: CameraCue): CameraCue => ({
  ...c,
  durationMs: c.durationMs / 2,
  holdMs: 0,
});

export const cueMs = (s: Shots): number =>
  [...s.before, ...s.after].reduce((sum, c) => sum + c.durationMs + c.holdMs, 0);
