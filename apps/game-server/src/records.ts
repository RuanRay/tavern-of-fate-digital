/** 戰績指令與一局結束時的戰績列（任務 P2-17，規格書 §13.7、§13.12） */
import { finalScores, type GameState } from '@tavern/game-rules';
import type { CommandResult, PlayerRecordSummary } from '@tavern/protocol';
import type { Room, Seat } from './room.ts';
import type { GameResultRow, RecordsDb } from './storage/records.ts';

/** 遊戲結束時的戰績列：分數與排名來自 finalScores，統計來自 state.stats */
export function resultRow(
  s: GameState,
  seats: Seat[],
  endedAt: number,
  durationMs: number,
): GameResultRow {
  const scores = finalScores(s);
  const winners = new Set(s.result?.winnerIds ?? []);
  const players = s.turnOrder.flatMap((id) => {
    const seat = seats.find((x) => x.playerId === id);
    const p = s.players[id];
    const sc = scores.find((x) => x.playerId === id);
    const st = s.stats.perPlayer[id];
    if (!seat || !p) return [];
    return [
      {
        profileId: seat.profileId,
        nickname: p.nickname,
        seatIndex: seat.seatIndex,
        roleId: p.roleId,
        won: winners.has(id),
        rank: sc?.rank ?? 0,
        finalScore: sc?.total ?? 0,
        hp: p.hp,
        crystals: p.crystals,
        taverns: Object.values(s.taverns).filter((t) => t.ownerId === id).length,
        deaths: st?.deaths ?? 0,
        blackouts: st?.blackouts ?? 0,
        drinks: st?.drinks ?? 0,
        duelsWon: st?.duelsWon ?? 0,
        duelsLost: st?.duelsLost ?? 0,
        // 座位全自動代行（§13.5）尚未實作，目前一律 false
        autoPiloted: false,
      },
    ];
  });
  return {
    gameId: s.gameId,
    startedAt: s.stats.startedAt,
    endedAt,
    victoryType: s.result?.victoryType ?? 'EARLY_END',
    durationMs,
    houseRules: s.houseRules,
    players,
  };
}

export interface RecordsContext {
  room: Room;
  conn: { playerId: string | null; profileId: string | null };
  records: RecordsDb | null;
  sendMyRecords: (payload: PlayerRecordSummary) => void;
}

const invalid = (message: string): CommandResult => ({ ok: false, code: 'INVALID', message });
const OK: CommandResult = { ok: true, stateVersion: 0 };

/** 「我」＝已入座者的玩家資料，未入座時用手機握手帶的 profileId */
function myProfile(ctx: RecordsContext): string | null {
  const seat = ctx.conn.playerId ? ctx.room.byPlayerId(ctx.conn.playerId) : undefined;
  return seat?.profileId ?? ctx.conn.profileId;
}

export function getMyRecords(ctx: RecordsContext): CommandResult {
  const id = myProfile(ctx);
  if (!ctx.records) return invalid('這台主機沒有啟用戰績');
  if (!id) return invalid('沒有玩家資料');
  ctx.sendMyRecords(
    ctx.records.summary(id) ?? {
      profileId: id,
      nickname: '',
      games: 0,
      wins: 0,
      totalDrinks: 0,
      duelsWon: 0,
      duelsLost: 0,
      hasPin: false,
      recent: [],
    },
  );
  return OK;
}

export function deleteMyRecords(ctx: RecordsContext): CommandResult {
  const id = myProfile(ctx);
  if (!ctx.records) return invalid('這台主機沒有啟用戰績');
  if (!id || !ctx.records.deleteProfile(id)) return invalid('沒有可刪除的戰績');
  return OK;
}

export function clearAllRecords(ctx: RecordsContext): CommandResult {
  if (!ctx.records) return invalid('這台主機沒有啟用戰績');
  ctx.records.clearAll();
  return OK;
}
