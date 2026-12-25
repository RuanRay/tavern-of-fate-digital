/**
 * 換機接管與房主暫代（任務 P2-04，規格書 §13.2、§13.3）。
 * 接管碼 6 位數、5 分鐘有效（任務卡，2026-12-17 使用者決定）、一次性，只送到房主手機。
 */
import { randomInt } from 'node:crypto';
import type { C2SPayload, CommandResult } from '@tavern/protocol';
import { samePin, type Issued, type Room } from './room.ts';

/** 這裡用到的指令 context（commands.ts 的 CommandContext 符合此形狀；分開定義以免循環依賴） */
export interface TakeoverContext {
  room: Room;
  conn: { playerId: string | null; pinFails: number };
  now: () => number;
  welcome: (issued: Issued) => void;
  revokeSeat: (playerId: string, reason: 'TAKEOVER' | 'KICKED') => void;
  sendTakeoverCode: (payload: {
    seatIndex: number;
    takeoverCode: string;
    expiresAt: number;
  }) => void;
}

export const TAKEOVER_TTL_MS = 5 * 60_000;
/** 房主離線多久後，需要房主的操作改由下一位在線玩家暫代（§13.3） */
export const HOST_GRACE_MS = 30_000;

const OK: CommandResult = { ok: true, stateVersion: 0 };
const invalid = (message: string): CommandResult => ({ ok: false, code: 'INVALID', message });

/** 房主發起（或取消）換機接管：作廢舊 token、踢掉舊裝置、只對房主送接管碼 */
export function startTakeover(
  ctx: TakeoverContext,
  p: C2SPayload<'C2S_HOST_SEAT_TAKEOVER'>,
): CommandResult {
  const { room } = ctx;
  const seat = room.seats.find((s) => s.seatIndex === p.seatIndex);
  if (!seat) return invalid('這個座位沒有玩家');
  if (p.cancel) {
    // 取消後接管碼作廢，座位維持離線（§13.2 第 5 點）
    room.takeovers.delete(p.seatIndex);
    return OK;
  }
  if (seat.playerId === ctx.conn.playerId) return invalid('不能接管自己的座位');
  // 公告要在 revokeSeat 之前：它會廣播畫面
  if (p.resetPin)
    room.notice(
      'PIN_RESET',
      `房主重設了座位 ${p.seatIndex + 1} ${seat.nickname} 的座位 PIN`,
      ctx.now(),
    );
  room.revoke(seat);
  ctx.revokeSeat(seat.playerId, 'TAKEOVER');
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const expiresAt = ctx.now() + TAKEOVER_TTL_MS;
  room.takeovers.set(seat.seatIndex, { code, expiresAt, resetPin: p.resetPin ?? false });
  ctx.sendTakeoverCode({ seatIndex: seat.seatIndex, takeoverCode: code, expiresAt });
  return OK;
}

/** 新裝置以接管碼＋座位 PIN 接手；錯誤次數與加入、找回座位共用鎖定計數 */
export function claimTakeover(
  ctx: TakeoverContext,
  p: C2SPayload<'C2S_CLAIM_SEAT_TAKEOVER'>,
  pinFailed: (message: string) => CommandResult,
): CommandResult {
  const { room } = ctx;
  if (ctx.conn.playerId && room.byPlayerId(ctx.conn.playerId)) return invalid('你已經入座');
  const now = ctx.now();
  const hit = [...room.takeovers].find(
    ([, t]) => t.expiresAt > now && samePin(p.takeoverCode, t.code),
  );
  if (!hit) return pinFailed('接管碼錯誤或已過期');
  const [seatIndex, { resetPin }] = hit;
  const seat = room.seats.find((s) => s.seatIndex === seatIndex);
  if (!seat) return invalid('這個座位沒有玩家');
  if (resetPin) room.setSeatPin(seat, p.seatPin);
  else if (!room.pinMatches(seat, p.seatPin)) return pinFailed('座位 PIN 錯誤');
  room.takeovers.delete(seatIndex); // 一次性
  seat.bot = false; // 有人接手，代行停止（§13.5）
  room.notice('SEAT_TAKEOVER', `座位 ${seatIndex + 1} ${seat.nickname} 已換機`, now);
  ctx.conn.playerId = seat.playerId;
  ctx.conn.pinFails = 0;
  ctx.welcome(room.issue(seat));
  return OK;
}

/** 房主把座位標為離開（全自動代行）或取消（§13.5） */
export function setBot(ctx: TakeoverContext, p: C2SPayload<'C2S_HOST_SET_BOT'>): CommandResult {
  const g = ctx.room.game;
  if (!g || g.state.phase === 'GAME_OVER') return invalid('沒有進行中的遊戲');
  const seat = ctx.room.seats.find((s) => s.seatIndex === p.seatIndex);
  if (!seat) return invalid('這個座位沒有玩家');
  if (seat.playerId === ctx.conn.playerId) return invalid('不能把自己標為離開');
  if (Boolean(seat.bot) !== p.bot) {
    const text = p.bot ? `${seat.nickname} 暫時離開，由系統代行` : `${seat.nickname} 回來了`;
    ctx.room.notice('BOT_SEAT', text, ctx.now());
  }
  seat.bot = p.bot;
  if (p.bot) seat.autoPiloted = true;
  g.broadcast();
  return OK;
}

/** 對決裁決：只有目前的裁決者（房主、房主是當事人時的指定玩家、或暫代者）能送 */
export function verdict(
  ctx: TakeoverContext,
  p: C2SPayload<'C2S_HOST_DUEL_VERDICT'>,
): CommandResult {
  const g = ctx.room.game;
  if (!g) return invalid('遊戲尚未開始');
  if (g.paused) return { ok: false, code: 'PAUSED', message: '遊戲暫停中' };
  if (g.state.duel?.duelId !== p.duelId)
    return { ok: false, code: 'STALE', message: '這個請求已經過期' };
  if (g.adjudicator() !== ctx.conn.playerId)
    return { ok: false, code: 'FORBIDDEN', message: '你不是這場對決的裁決者' };
  return g.dispatch({ type: 'DUEL_VERDICT', duelId: p.duelId, winner: p.winner });
}

/**
 * 目前代行房主職權的玩家（§13.3）：房主在線、或離線未滿 30 秒時是房主本人；
 * 超過後是座位順序中房主之後第一位在線玩家；都不在線時仍是房主。
 */
export function actingHostId(room: Room, online: (playerId: string) => boolean): string {
  const host = room.host;
  if (!host) return '';
  if (online(host.playerId) || !room.hostDelegating) return host.playerId;
  const order = [...room.seats].sort((a, b) => a.seatIndex - b.seatIndex);
  const i = order.indexOf(host);
  for (let k = 1; k < order.length; k++) {
    const s = order[(i + k) % order.length];
    if (s && online(s.playerId)) return s.playerId;
  }
  return host.playerId;
}
