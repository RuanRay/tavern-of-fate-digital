/** 玩家與棋盤查詢（純讀取，不改狀態，除非函式名稱寫明） */
import { BOARD_INDEX, RELIC_BY_ID } from '@tavern/catalog';
import type { RelicId } from '@tavern/protocol';
import { emit, EngineError, type S } from './kernel.ts';
import { randInt } from './rng.ts';
import type { Expiry, PlayerId, PlayerState, StatusId } from './state/types.ts';

export const BOARD = BOARD_INDEX;
export const N = BOARD_INDEX.size;

export function P(s: S, id: PlayerId): PlayerState {
  const p = s.players[id];
  if (!p) throw new EngineError(`沒有玩家 ${id}`);
  return p;
}
export const nick = (s: S, id: PlayerId) => P(s, id).nickname;

/** 從 id 開始（含）順時針的座位順序 */
export function clockwiseFrom(s: S, id: PlayerId, includeSelf = true): PlayerId[] {
  const i = s.turnOrder.indexOf(id);
  const order = [...s.turnOrder.slice(i), ...s.turnOrder.slice(0, i)];
  return includeSelf ? order : order.slice(1);
}
export const isAlive = (s: S, id: PlayerId) => !P(s, id).isGhost;
export const alive = (s: S) => s.turnOrder.filter((id) => isAlive(s, id));
export const ghosts = (s: S) => s.turnOrder.filter((id) => !isAlive(s, id));

/** 下家＝左手邊＝順時針下一位活人（跳過亡魂）；沒有其他活人時為 null */
export function nextAlive(s: S, id: PlayerId): PlayerId | null {
  return clockwiseFrom(s, id, false).find((x) => isAlive(s, x)) ?? null;
}
/** 上家＝右手邊 */
export function prevAlive(s: S, id: PlayerId): PlayerId | null {
  return [...clockwiseFrom(s, id, false)].reverse().find((x) => isAlive(s, x)) ?? null;
}

export const fwd = (from: number, to: number) => (((to - from) % N) + N) % N;

export function hasStatus(s: S, id: PlayerId, st: StatusId): boolean {
  return P(s, id).statuses.some((x) => x.statusId === st);
}
export function addStatus(
  s: S,
  id: PlayerId,
  statusId: StatusId,
  expires: Expiry,
  sourcePlayerId?: PlayerId,
): void {
  const p = P(s, id);
  // 同時有多個暫停只算一次（通用規則 9）；其他狀態同來源也不重複
  p.statuses = p.statuses.filter(
    (x) => !(x.statusId === statusId && x.sourcePlayerId === sourcePlayerId),
  );
  p.statuses.push({ statusId, expires, ...(sourcePlayerId ? { sourcePlayerId } : {}) });
}
export function removeStatus(s: S, id: PlayerId, st: StatusId): void {
  const p = P(s, id);
  p.statuses = p.statuses.filter((x) => x.statusId !== st);
}

/** 「不利狀態」＝下次行動暫停、怨靈鎖鏈等持續中的負面狀態（通用規則 10） */
export function removeDebuffs(s: S, id: PlayerId): void {
  const p = P(s, id);
  p.statuses = p.statuses.filter(
    (x) => !['PAUSED', 'WRAITH_CHAINED', 'DIVINE_JUDGEMENT', 'RUMOR'].includes(x.statusId),
  );
}

export function relicOf(s: S, id: PlayerId): RelicId | null {
  for (const [rid, z] of Object.entries(s.zones)) {
    if (z.zone === 'RELIC_HELD' && z.playerId === id) return rid as RelicId;
  }
  return null;
}
export const relicHolders = (s: S) => alive(s).filter((id) => relicOf(s, id) !== null);

export const itemsOf = (s: S, id: PlayerId) =>
  Object.keys(s.items).filter((k) => {
    const z = s.zones[k];
    return z?.zone === 'HAND_ITEM' && z.playerId === id;
  });
export const majorsOf = (s: S, id: PlayerId) =>
  Object.keys(s.tarot).filter((k) => {
    const z = s.zones[k];
    return z?.zone === 'HAND_MAJOR' && z.playerId === id;
  });

export const tavernsOf = (s: S, id: PlayerId) =>
  BOARD.taverns.filter((t) => s.taverns[String(t.id)]?.ownerId === id).map((t) => t.id);

export function score(s: S, id: PlayerId): number {
  const p = P(s, id);
  const tav = BOARD.taverns
    .filter((t) => s.taverns[String(t.id)]?.ownerId === id)
    .reduce((a, t) => a + t.price, 0);
  const r = relicOf(s, id);
  return p.crystals + tav + (r ? RELIC_BY_ID[r].scoreValue : 0);
}

/** 不能成為效果目標（隱者）。範圍效果不算指定目標（通用規則 21） */
export const untargetable = (s: S, id: PlayerId) => hasStatus(s, id, 'HERMIT');

/** 可以指定的其他活人 */
export const otherTargets = (s: S, me: PlayerId) =>
  alive(s).filter((x) => x !== me && !untargetable(s, x));

/** 最近的玩家：格數取順逆時針較近者；同距離選順時針較近者；仍無法區分時回傳多位 */
export function nearest(s: S, from: PlayerId, candidates: PlayerId[]): PlayerId[] {
  const t0 = P(s, from).tileId;
  let best: PlayerId[] = [];
  let bestKey = Infinity;
  for (const c of candidates) {
    const cw = fwd(t0, P(s, c).tileId);
    const d = Math.min(cw, N - cw);
    // 主鍵距離，次鍵順時針格數（較小者在順時針方向較近）
    const key = d * 100 + (cw <= N - cw ? 0 : 50);
    if (key < bestKey) {
      bestKey = key;
      best = [c];
    } else if (key === bestKey) best.push(c);
  }
  return best;
}

/** 「最多／最少」平手擲 D8 決定（通用規則 2）：這裡以亂數挑一位，並記錄 */
export function tieBreak(s: S, ids: PlayerId[], what: string): PlayerId | null {
  if (ids.length === 0) return null;
  if (ids.length === 1) return ids[0] ?? null;
  const pick = ids[randInt(s, ids.length)] ?? null;
  if (pick) emit(s, { t: 'TEXT', text: `${what}平手，擲骰決定為${nick(s, pick)}`, tone: 'INFO' });
  return pick;
}

export function extremes(
  s: S,
  ids: PlayerId[],
  value: (id: PlayerId) => number,
  dir: 'MAX' | 'MIN',
): PlayerId[] {
  if (ids.length === 0) return [];
  const vals = ids.map(value);
  const target = dir === 'MAX' ? Math.max(...vals) : Math.min(...vals);
  return ids.filter((_, i) => vals[i] === target);
}

export const isBlackMarketFull = (s: S) => s.decks.blackMarket.length >= 5;
