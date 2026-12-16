/**
 * C2S 指令管線（任務 P2-01）。每個事件固定流程：
 * Zod 校驗 → 權限表 → clientMsgId 去重 → 處理 → ack(CommandResult)。
 * 此階段不接規則引擎（P2-02 才接）。
 */
import {
  C2S_PAYLOADS,
  CommandEnvelopeSchema,
  type C2SEventName,
  type C2SPayload,
  type CommandResult,
} from '@tavern/protocol';
import { isAllowed, rolesOf } from './permissions.ts';
import type { Room, Seat } from './room.ts';

export const PIN_MAX_FAILS = 5;
export const PIN_LOCK_MS = 60_000;
export const DEDUPE_LIMIT = 200;

/** 綁在一條 WebSocket 連線上的狀態（身分依連線判定，不信任訊息內容） */
export interface ConnData {
  role: 'SCREEN' | 'MOBILE';
  playerId: string | null;
  /** 最近的回條，依 clientMsgId 去重（Map 保留插入順序，超過上限丟最舊的） */
  results: Map<string, CommandResult>;
  pinFails: number;
  lockedUntil: number;
}

export interface CommandContext {
  room: Room;
  conn: ConnData;
  now: () => number;
  /** 入座或找回座位成功時通知這條連線 */
  welcome: (seat: Seat) => void;
}

const OK: CommandResult = { ok: true, stateVersion: 0 };
const invalid = (message: string): CommandResult => ({ ok: false, code: 'INVALID', message });

const isC2SEvent = (e: string): e is C2SEventName => Object.hasOwn(C2S_PAYLOADS, e);

/** 處理一則原始訊息；ack 不是函式時無法回應，直接忽略 */
export function dispatch(ctx: CommandContext, event: string, msg: unknown, ack: unknown): void {
  if (typeof ack !== 'function') return;
  const reply = (r: CommandResult) => {
    (ack as (r: CommandResult) => void)(r);
  };
  if (!isC2SEvent(event)) return reply(invalid('不支援的指令'));
  const parsed = CommandEnvelopeSchema(C2S_PAYLOADS[event]).safeParse(msg);
  if (!parsed.success) return reply(invalid('格式錯誤'));

  const { conn, room } = ctx;
  const seat = conn.playerId ? room.byPlayerId(conn.playerId) : undefined;
  const roles = rolesOf({ role: conn.role, seated: !!seat, host: !!seat?.isHost });
  if (!isAllowed(event, roles)) {
    return reply({ ok: false, code: 'FORBIDDEN', message: '沒有權限執行這個指令' });
  }

  const id = parsed.data.clientMsgId;
  const cached = conn.results.get(id);
  if (cached) return reply(cached);

  const result = handle(ctx, event, parsed.data.payload);
  conn.results.set(id, result);
  if (conn.results.size > DEDUPE_LIMIT) {
    const oldest = conn.results.keys().next().value;
    if (oldest !== undefined) conn.results.delete(oldest);
  }
  reply(result);
}

function handle(ctx: CommandContext, event: C2SEventName, payload: unknown): CommandResult {
  switch (event) {
    case 'C2S_HELLO':
      return OK;
    case 'C2S_JOIN_ROOM':
      return join(ctx, payload as C2SPayload<'C2S_JOIN_ROOM'>);
    case 'C2S_RECLAIM_SEAT':
      return reclaim(ctx, payload as C2SPayload<'C2S_RECLAIM_SEAT'>);
    default:
      // 其餘指令由後續任務接上（P2-02 起）；明確拒絕，不假裝成功
      return invalid('這個指令尚未開放');
  }
}

/** PIN 錯誤計數：同一連線錯 5 次鎖 60 秒。回傳鎖定中的錯誤，未鎖定回 null */
function locked(ctx: CommandContext): CommandResult | null {
  if (ctx.now() < ctx.conn.lockedUntil) return invalid('PIN 錯誤次數過多，請 60 秒後再試');
  return null;
}

function pinFailed(ctx: CommandContext, message: string): CommandResult {
  const c = ctx.conn;
  c.pinFails += 1;
  if (c.pinFails >= PIN_MAX_FAILS) {
    c.pinFails = 0;
    c.lockedUntil = ctx.now() + PIN_LOCK_MS;
  }
  return invalid(message);
}

function seatIn(ctx: CommandContext, seat: Seat): CommandResult {
  ctx.conn.playerId = seat.playerId;
  ctx.conn.pinFails = 0;
  ctx.welcome(seat);
  return OK;
}

function join(ctx: CommandContext, p: C2SPayload<'C2S_JOIN_ROOM'>): CommandResult {
  const lock = locked(ctx);
  if (lock) return lock;
  if (!ctx.room.checkPin(p.roomPin)) return pinFailed(ctx, '房間 PIN 錯誤');
  if (ctx.conn.playerId && ctx.room.byPlayerId(ctx.conn.playerId)) return invalid('你已經入座');
  const seat = ctx.room.join(p);
  if (!seat) return invalid('房間已滿');
  return seatIn(ctx, seat);
}

function reclaim(ctx: CommandContext, p: C2SPayload<'C2S_RECLAIM_SEAT'>): CommandResult {
  const lock = locked(ctx);
  if (lock) return lock;
  const seat = ctx.room.reclaim(p.seatIndex, p.seatPin);
  if (!seat) return pinFailed(ctx, '座位或座位 PIN 錯誤');
  return seatIn(ctx, seat);
}
