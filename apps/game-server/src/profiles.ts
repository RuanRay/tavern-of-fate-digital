/** 換手機接上戰績：轉移碼、戰績 PIN、合併、房主重設（任務 P2-19，規格書 §13.7） */
import { createHmac, randomBytes, randomInt, scryptSync } from 'node:crypto';
import type { C2SPayload, CommandResult, ServerToClientEvents } from '@tavern/protocol';
import { samePin, type Room } from './room.ts';
import type { RecordsDb } from './storage/records.ts';

export const TRANSFER_TTL_MS = 10 * 60_000;
const PROFILE_LOCK_MS = 10 * 60_000;
const PROFILE_MAX_FAILS = 5;

/**
 * 轉移碼與 PIN 錯誤次數只存記憶體（ponytail: 伺服器重啟即清空，需要跨重啟再寫進 tavern.db）。
 * profileId 本身就是讀寫戰績的憑證，清單只送 handle（每次啟動不同的代號）。
 */
export class ProfileLinks {
  private readonly secret = randomBytes(32);
  readonly codes = new Map<string, { profileId: string; expiresAt: number }>();
  readonly fails = new Map<string, { count: number; lockedUntil: number }>();

  handle(profileId: string): string {
    return createHmac('sha256', this.secret).update(profileId).digest('hex').slice(0, 32);
  }
}

type Payload<E extends keyof ServerToClientEvents> = Parameters<ServerToClientEvents[E]>[0];

export interface ProfileContext {
  room: Room;
  conn: { playerId: string | null; profileId: string | null };
  now: () => number;
  lobbyChanged: () => void;
  records: RecordsDb | null;
  links: ProfileLinks;
  sendTransferCode: (p: Payload<'S2C_PROFILE_TRANSFER_CODE'>) => void;
  sendProfileList: (p: Payload<'S2C_PROFILE_LIST'>) => void;
  sendProfileLinked: (p: Payload<'S2C_PROFILE_LINKED'>) => void;
}

const invalid = (message: string): CommandResult => ({ ok: false, code: 'INVALID', message });
const OK: CommandResult = { ok: true, stateVersion: 0 };
const NO_DB = '這台主機沒有啟用戰績';

const seatOf = (ctx: ProfileContext) =>
  ctx.conn.playerId ? ctx.room.byPlayerId(ctx.conn.playerId) : undefined;
const myProfile = (ctx: ProfileContext) => seatOf(ctx)?.profileId ?? ctx.conn.profileId;
const playing = (room: Room) => room.game !== null && room.game.state.phase !== 'GAME_OVER';

const hashPin = (pin: string, salt = randomBytes(16).toString('hex')) =>
  `${salt}:${scryptSync(pin, salt, 32).toString('hex')}`;
const pinMatches = (pin: string, stored: string) =>
  samePin(hashPin(pin, stored.split(':')[0]), stored);

/** 清單代號 → 有設 PIN 的玩家資料 */
const byHandle = (ctx: ProfileContext, records: RecordsDb, handle: string) =>
  records.pinned().find((p) => ctx.links.handle(p.profileId) === handle);

function createTransfer(ctx: ProfileContext): CommandResult {
  if (!ctx.records) return invalid(NO_DB);
  const id = myProfile(ctx);
  if (!id || !ctx.records.profile(id)) return invalid('沒有可轉移的玩家資料');
  const { codes } = ctx.links;
  // 過期的與同一人的舊碼一併作廢
  for (const [code, c] of codes)
    if (c.profileId === id || c.expiresAt < ctx.now()) codes.delete(code);
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const expiresAt = ctx.now() + TRANSFER_TTL_MS;
  codes.set(code, { profileId: id, expiresAt });
  ctx.sendTransferCode({ code, expiresAt });
  return OK;
}

function listProfiles(ctx: ProfileContext): CommandResult {
  if (!ctx.records) return invalid(NO_DB);
  const mine = myProfile(ctx);
  ctx.sendProfileList({
    profiles: ctx.records
      .pinned()
      .filter((p) => p.profileId !== mine)
      .map((p) => ({ ...p, profileId: ctx.links.handle(p.profileId) })),
  });
  return OK;
}

/** 驗證 PIN；錯誤次數記在玩家資料上，換連線也一樣鎖住 */
function checkPin(
  ctx: ProfileContext,
  records: RecordsDb,
  handle: string,
  pin: string,
): { profileId: string } | { error: string } {
  const target = byHandle(ctx, records, handle);
  const stored = target && records.profile(target.profileId)?.pinHash;
  if (!target || !stored) return { error: '找不到這份玩家資料' };
  const f = ctx.links.fails.get(target.profileId) ?? { count: 0, lockedUntil: 0 };
  if (ctx.now() < f.lockedUntil) return { error: 'PIN 錯誤次數過多，請 10 分鐘後再試' };
  if (pinMatches(pin, stored)) {
    ctx.links.fails.delete(target.profileId);
    return { profileId: target.profileId };
  }
  f.count += 1;
  if (f.count >= PROFILE_MAX_FAILS) {
    f.count = 0;
    f.lockedUntil = ctx.now() + PROFILE_LOCK_MS;
  }
  ctx.links.fails.set(target.profileId, f);
  return { error: '戰績 PIN 錯誤' };
}

/** codeFailed：轉移碼猜錯時記在連線上（呼叫端負責鎖定） */
export function linkProfile(
  ctx: ProfileContext,
  p: C2SPayload<'C2S_LINK_PROFILE'>,
  codeFailed: (message: string) => CommandResult,
): CommandResult {
  const { records, links, room } = ctx;
  if (!records) return invalid(NO_DB);
  if (playing(room)) return invalid('遊戲進行中不能接上戰績');
  let target: string;
  if ('transferCode' in p) {
    const c = links.codes.get(p.transferCode);
    if (!c || c.expiresAt < ctx.now()) return codeFailed('轉移碼錯誤或已過期');
    target = c.profileId;
  } else {
    const r = checkPin(ctx, records, p.profileId, p.profilePin);
    if ('error' in r) return invalid(r.error);
    target = r.profileId;
  }
  const profile = records.profile(target);
  if (!profile) return invalid('找不到這份玩家資料');
  const mine = myProfile(ctx);
  if (mine === target) return invalid('這支手機已經是這份玩家資料');
  const seat = seatOf(ctx);
  if (room.seats.some((s) => s !== seat && s.profileId === target))
    return invalid('這份玩家資料已經入座');
  const mergedGames = mine ? records.merge(mine, target) : 0;
  if ('transferCode' in p) links.codes.delete(p.transferCode);
  if (seat) seat.profileId = target;
  ctx.conn.profileId = target;
  ctx.sendProfileLinked({ profileId: target, nickname: profile.nickname, mergedGames });
  return OK;
}

function setProfilePin(ctx: ProfileContext, p: C2SPayload<'C2S_SET_PROFILE_PIN'>): CommandResult {
  if (!ctx.records) return invalid(NO_DB);
  const id = myProfile(ctx);
  if (!id || !ctx.records.setPin(id, hashPin(p.profilePin))) return invalid('沒有玩家資料');
  return OK;
}

function hostResetProfilePin(
  ctx: ProfileContext,
  p: C2SPayload<'C2S_HOST_RESET_PROFILE_PIN'>,
): CommandResult {
  if (!ctx.records) return invalid(NO_DB);
  if (playing(ctx.room)) return invalid('遊戲進行中不能重設戰績 PIN');
  const target = byHandle(ctx, ctx.records, p.profileId);
  if (!target) return invalid('找不到這份玩家資料');
  ctx.records.setPin(target.profileId, hashPin(p.newPin));
  ctx.links.fails.delete(target.profileId);
  ctx.room.notice('PIN_RESET', `${target.nickname} 的戰績 PIN 已被房主重設`, ctx.now());
  ctx.lobbyChanged();
  return OK;
}

/** 連線不需鎖定的玩家資料指令（接上另走 linkProfile） */
export function profileCommand(
  ctx: ProfileContext,
  event:
    | 'C2S_CREATE_PROFILE_TRANSFER'
    | 'C2S_LIST_PROFILES'
    | 'C2S_SET_PROFILE_PIN'
    | 'C2S_HOST_RESET_PROFILE_PIN',
  payload: unknown,
): CommandResult {
  switch (event) {
    case 'C2S_CREATE_PROFILE_TRANSFER':
      return createTransfer(ctx);
    case 'C2S_LIST_PROFILES':
      return listProfiles(ctx);
    case 'C2S_SET_PROFILE_PIN':
      return setProfilePin(ctx, payload as C2SPayload<'C2S_SET_PROFILE_PIN'>);
    case 'C2S_HOST_RESET_PROFILE_PIN':
      return hostResetProfilePin(ctx, payload as C2SPayload<'C2S_HOST_RESET_PROFILE_PIN'>);
  }
}
