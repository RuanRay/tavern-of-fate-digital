/** 什麼時候出什麼聲音（素材包 README §3、§4；觸發時機以 audio-manifest.json 為準）。純函式。 */
import { BOARD_INDEX } from '@tavern/catalog';
import type { PublicView, VisualAction } from '@tavern/protocol';

export type MusicId = 'music_lobby' | 'music_game' | 'music_relic';
/** 停錶小遊戲：玩家要默數，音樂全停 */
const STOPWATCH = 3;
const SAME_ID_MS = 120;

export function musicFor(v: PublicView): MusicId {
  const g = v.game;
  if (v.phase !== 'IN_GAME' || !g || g.result) return 'music_lobby';
  return g.isFinalRound || g.players.some((p) => p.relic) ? 'music_relic' : 'music_game';
}

/** 音樂倍率：符合的狀況取最小值 */
export function musicLevel(v: PublicView, ducked: boolean): number {
  const duel = v.game?.duel;
  const playing = duel?.stage === 'PLAY';
  return Math.min(
    ducked || playing ? 0.5 : 1,
    v.paused ? 0.3 : 1,
    playing && duel.minigame === STOPWATCH ? 0 : 1,
  );
}

const BY_KIND: Partial<Record<VisualAction['kind'], string>> = {
  TURN_START: 'turn',
  DICE: 'dice',
  REVEAL_TAROT: 'draw',
  DRAW_HIDDEN: 'draw',
  FATE_FLOWING: 'fate',
  CONSTELLATION_SWITCH: 'season',
  DRINK: 'drink',
  MARKET_REFILL: 'buy',
  ITEM_USED: 'item',
  DUEL_BANNER: 'duel',
  PLAYER_DIED: 'death',
  PLAYER_REVIVED: 'revive',
  BLACKOUT: 'blackout',
  GAME_OVER: 'win',
};

/** 演出步驟開始時的音效。走格子與翻牌的聲音由播放步驟另外觸發 */
export function actionCue(a: VisualAction): string | null {
  if (a.kind === 'STAT_CHANGE') {
    if (a.from === a.to) return null;
    const up = a.to > a.from;
    if (a.stat === 'CRYSTALS') return up ? 'gem_up' : 'gem_down';
    if (a.stat === 'HP') return up ? 'heal' : 'hurt';
    return null;
  }
  if (a.kind === 'TAVERN_OWNER') return a.ownerId === null ? null : 'tavern';
  if (a.kind === 'RELIC') {
    if (a.change === 'DROPPED') return 'relic_drop';
    return a.change === 'RETURNED' ? null : 'relic_take';
  }
  return BY_KIND[a.kind] ?? null;
}

const GOOD_TILES = ['START', 'MONASTERY', 'GUILD', 'TEMPLE'];
const BAD_TILES = ['GRAVEYARD', 'DRUNK_ALLEY', 'TRIAL', 'CASINO'];

/** 棋子走完停下的那一格 */
export function landingCue(tileId: number): string | null {
  const { type } = BOARD_INDEX.tile(tileId);
  if (GOOD_TILES.includes(type)) return 'good';
  return BAD_TILES.includes(type) ? 'bad' : null;
}

const connected = (v: PublicView) =>
  new Set((v.game?.players ?? []).filter((p) => p.connected).map((p) => p.id));
const relics = (v: PublicView) =>
  (v.game?.blackMarket ?? []).filter((m) => m.kind === 'RELIC').map((m) => m.id);

/** 只看公開投影「值改變」的音效；第一份投影（prev 為 null）不出聲 */
export function viewCues(prev: PublicView | null, next: PublicView): string[] {
  if (!prev) return [];
  const out: string[] = [];
  const [a, b] = [prev.game, next.game];
  if ((next.lobby?.seats.length ?? 0) > (prev.lobby?.seats.length ?? Infinity)) out.push('join');
  if (a && b) {
    if (b.duel?.winnerId && !a.duel?.winnerId) out.push('duel_win');
    if (relics(next).some((id) => !relics(prev).includes(id))) out.push('relic_show');
    if (b.isFinalRound && !a.isFinalRound) out.push('last_round');
  }
  const [was, now] = [connected(prev), connected(next)];
  const dropped = (b?.players ?? []).some((p) => was.has(p.id) && !now.has(p.id));
  if (dropped || (next.endCountdown && !prev.endCountdown)) out.push('notify');
  return out;
}

/** 挑變化版（不連續同一個檔案）與同 id 節流 */
export function createPicker(random: () => number = Math.random) {
  const lastFile = new Map<string, string>();
  const lastAt = new Map<string, number>();
  return (id: string, files: readonly string[], now: number): string | null => {
    if (now - (lastAt.get(id) ?? -Infinity) < SAME_ID_MS) return null;
    const pool = files.length > 1 ? files.filter((f) => f !== lastFile.get(id)) : files;
    const file = pool[Math.floor(random() * pool.length)];
    if (file === undefined) return null;
    lastAt.set(id, now);
    lastFile.set(id, file);
    return file;
  };
}
