/** 引擎以外的公開狀態（規格書 §4.5）：第幾輪、賭場跟注狀況。由伺服器填進公開投影 */
import type { GameState } from '@tavern/game-rules';
import type { CasinoPublic, CasinoStatus } from '@tavern/protocol';

/** actionCount 在回合開始時就加一：4 人局的第 1～4 次行動都是第 1 輪 */
export const roundOf = (s: GameState): number =>
  Math.max(1, Math.ceil(s.stats.actionCount / Math.max(1, s.turnOrder.length)));

/** 正在逐一詢問跟注時才有；跟不跟是公開決策，每個人的回答全桌都看得到 */
export function casinoOf(s: GameState): CasinoPublic | null {
  if (s.pending?.kind !== 'DECISION') return null;
  const f = s.pending.frame;
  if (f.op !== 'CASINO' || f['stage'] !== 1) return null;
  const hostId = String(f['host']);
  const bet = Number(f['bet']);
  const joiners = f['joiners'] as string[];
  const start = s.turnOrder.indexOf(hostId);
  const others = [...s.turnOrder.slice(start + 1), ...s.turnOrder.slice(0, start)];
  // idx 是活人之中的第幾位（與引擎的詢問順序相同）
  const alive = others.filter((id) => !s.players[id]?.isGhost);
  const ghosts = others.filter((id) => s.players[id]?.isGhost);
  const status = (id: string, i: number): CasinoStatus => {
    if (i === f['idx']) return 'ASKING';
    if (joiners.includes(id)) return 'JOINED';
    if ((s.players[id]?.crystals ?? 0) < bet) return 'CANNOT';
    return i < Number(f['idx']) ? 'DECLINED' : 'WAITING';
  };
  return {
    hostId,
    bet,
    others: [
      ...alive.map((playerId, i) => ({ playerId, status: status(playerId, i) })),
      ...ghosts.map((playerId) => ({ playerId, status: 'GHOST' as const })),
    ],
  };
}
