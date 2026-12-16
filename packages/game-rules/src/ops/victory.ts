/** 勝利判定（規格書 §6.6） */
import type { VictoryType } from '@tavern/protocol';
import { emit, type S } from '../kernel.ts';
import type { PlayerId } from '../state/types.ts';
import { P, alive, extremes, score } from '../util.ts';

export function declareVictory(
  s: S,
  victoryType: VictoryType,
  winnerIds: PlayerId[],
  text: string,
): void {
  if (s.phase === 'GAME_OVER') return;
  s.phase = 'GAME_OVER';
  s.result = { victoryType, winnerIds };
  s.pending = null;
  s.effectStack = [];
  s.dice = null;
  s.turnStep = 'GAME_OVER';
  emit(s, { t: 'TEXT', text, tone: 'GOOD' });
  emit(s, { t: 'GAME_OVER', victoryType, winnerIds });
}

/** 分數勝利／提前結束：只算活人；同分醉意低者勝，再同分並列 */
export function scoreVictory(s: S, type: 'HIGHEST_SCORE' | 'EARLY_END'): void {
  const living = alive(s);
  if (living.length === 0) {
    declareVictory(s, 'NO_WINNER', [], '全員都是亡魂，無人獲勝');
    return;
  }
  let best = extremes(s, living, (id) => score(s, id), 'MAX');
  best = extremes(s, best, (id) => P(s, id).drunkenness, 'MIN');
  const names = best.map((id) => P(s, id).nickname).join('、');
  declareVictory(
    s,
    type,
    best,
    type === 'EARLY_END' ? `提前結束：${names}分數最高` : `星座用完，${names}以最高分獲勝！`,
  );
}
