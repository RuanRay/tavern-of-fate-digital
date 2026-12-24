/** 同一條連線的 PIN 錯誤計數：錯 5 次鎖 60 秒 */
import type { CommandResult } from '@tavern/protocol';

interface PinContext {
  now: () => number;
  conn: { pinFails: number; lockedUntil: number };
}

export const PIN_MAX_FAILS = 5;
export const PIN_LOCK_MS = 60_000;
const invalid = (message: string): CommandResult => ({ ok: false, code: 'INVALID', message });

/** PIN 錯誤計數：同一連線錯 5 次鎖 60 秒。回傳鎖定中的錯誤，未鎖定回 null */
export function locked(ctx: PinContext): CommandResult | null {
  if (ctx.now() < ctx.conn.lockedUntil) return invalid('PIN 錯誤次數過多，請 60 秒後再試');
  return null;
}

export function pinFailed(ctx: PinContext, message: string): CommandResult {
  const c = ctx.conn;
  c.pinFails += 1;
  if (c.pinFails >= PIN_MAX_FAILS) {
    c.pinFails = 0;
    c.lockedUntil = ctx.now() + PIN_LOCK_MS;
  }
  return invalid(message);
}
