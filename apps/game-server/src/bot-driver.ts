/** 全自動代行（規格書 §13.5）：輪到代行座位時該送什麼動作 */
import { autoAction, waitingOn, type EngineAction, type GameState } from '@tavern/game-rules';

export function botAction(s: GameState, isBot: (playerId: string) => boolean): EngineAction | null {
  const pid = waitingOn(s).find(isBot);
  if (!pid || s.phase === 'GAME_OVER') return null;
  // 代行座位無法玩線下小遊戲：伺服器替雙方擲 D8
  if (s.pending?.kind === 'DUEL')
    return s.duel ? { type: 'DUEL_AUTO', duelId: s.duel.duelId } : null;
  return autoAction(s, pid);
}
