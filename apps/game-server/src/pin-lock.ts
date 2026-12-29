/** 同一個來源 IP 的 PIN 錯誤計數：錯 5 次鎖 60 秒。重新連線或成功入座都不歸零 */
import type { CommandResult } from '@tavern/protocol';

export interface PinState {
  fails: number;
  lockedUntil: number;
}

interface PinContext {
  now: () => number;
  conn: { pin: PinState };
}

export const PIN_MAX_FAILS = 5;
export const PIN_LOCK_MS = 60_000;
const invalid = (message: string): CommandResult => ({ ok: false, code: 'INVALID', message });

/** 回傳鎖定中的錯誤，未鎖定回 null */
export function locked(ctx: PinContext): CommandResult | null {
  if (ctx.now() < ctx.conn.pin.lockedUntil) return invalid('PIN 錯誤次數過多，請 60 秒後再試');
  return null;
}

export function pinFailed(ctx: PinContext, message: string): CommandResult {
  const c = ctx.conn.pin;
  c.fails += 1;
  if (c.fails >= PIN_MAX_FAILS) {
    c.fails = 0;
    c.lockedUntil = ctx.now() + PIN_LOCK_MS;
  }
  return invalid(message);
}
