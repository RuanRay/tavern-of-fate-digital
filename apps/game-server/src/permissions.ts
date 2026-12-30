/**
 * 權限表（規格書 §3.2）。每個 C2S 事件允許哪些身分送出，集中在這一張表，handler 裡不再另外判斷。
 * - ANY：任何手機連線（含尚未入座）
 * - SEATED：已入座的玩家（房主也算）
 * - HOST：房主
 * - SCREEN：大螢幕
 * 大螢幕只能送標了 SCREEN 的指令。
 */
import type { C2SEventName } from '@tavern/protocol';

export type Role = 'SCREEN' | 'HOST' | 'SEATED' | 'ANY';

export const PERMISSIONS: Record<C2SEventName, readonly Role[]> = {
  C2S_HELLO: ['ANY', 'SCREEN'],
  C2S_JOIN_ROOM: ['ANY'],
  C2S_RECLAIM_SEAT: ['ANY'],
  C2S_PICK_ROLE: ['SEATED'],
  C2S_RENAME: ['SEATED'],
  C2S_NO_ALCOHOL: ['SEATED'],
  C2S_HOST_UPDATE_LOBBY: ['HOST', 'SCREEN'],
  C2S_HOST_START_GAME: ['HOST', 'SCREEN'],
  C2S_HOST_RETURN_LOBBY: ['HOST', 'SCREEN'],
  C2S_HOST_RESUME_SAVE: ['HOST', 'SCREEN'],
  C2S_HOST_DISCARD_RESUME: ['HOST', 'SCREEN'],
  C2S_HOST_SEAT_TAKEOVER: ['HOST'],
  C2S_HOST_SET_BOT: ['HOST'],
  C2S_CLAIM_SEAT_TAKEOVER: ['ANY'],
  C2S_ACTION: ['SEATED'],
  C2S_DECISION_RESPONSE: ['SEATED'],
  C2S_DUEL_REPORT: ['SEATED'],
  C2S_DUEL_OPEN_CUPS: ['SEATED'],
  // 房主是當事人時由指定玩家、房主離線時由暫代者裁決（§10.4、§13.3）：
  // 已入座者都能送，是否為目前裁決者由 takeover.ts 的 verdict() 判斷
  C2S_HOST_DUEL_VERDICT: ['SEATED'],
  C2S_SCRIPT_ACK: ['SCREEN'],
  C2S_SET_REACTION_PREFS: ['SEATED'],
  C2S_HOST_LIST_SAVES: ['HOST'],
  C2S_HOST_DELETE_SAVE: ['HOST'],
  C2S_HOST_SET_RETENTION: ['HOST'],
  C2S_GET_MY_RECORDS: ['ANY'],
  C2S_DELETE_MY_RECORDS: ['ANY'],
  C2S_LIST_RECORDS: ['SCREEN'],
  C2S_CREATE_PROFILE_TRANSFER: ['ANY'],
  C2S_LIST_PROFILES: ['ANY'],
  C2S_LINK_PROFILE: ['ANY'],
  C2S_SET_PROFILE_PIN: ['ANY'],
  C2S_HOST_RESET_PROFILE_PIN: ['HOST'],
  C2S_HOST_PAUSE: ['HOST', 'SCREEN'],
  C2S_REQUEST_PAUSE: ['SEATED'],
  // 大螢幕與未入座的手機只拿得到公開紀錄
  C2S_GET_FULL_LOG: ['ANY', 'SCREEN'],
  C2S_HOST_END_GAME: ['HOST'],
  C2S_HOST_UNDO: ['HOST'],
  // 動作者本人同意；動作者離線時由房主決定。是否為該請求的回覆者由 undo.ts 判斷
  C2S_UNDO_RESPONSE: ['SEATED'],
  C2S_BUG_REPORT: ['ANY'],
  C2S_SCREEN_SNAPSHOT: ['SCREEN'],
  C2S_HOST_SET_AUDIO: ['HOST', 'SCREEN'],
  C2S_REQUEST_MIDGAME_JOIN: ['ANY'],
  C2S_CANCEL_MIDGAME_JOIN: ['ANY'],
  C2S_HOST_ANSWER_JOIN: ['HOST'],
  C2S_HOST_CLEAR_ALL_RECORDS: ['HOST'],
};

/** 一條連線目前擁有的身分 */
export function rolesOf(conn: { role: 'SCREEN' | 'MOBILE'; seated: boolean; host: boolean }) {
  const roles = new Set<Role>();
  if (conn.role === 'SCREEN') return roles.add('SCREEN');
  roles.add('ANY');
  if (conn.seated) roles.add('SEATED');
  if (conn.host) roles.add('HOST');
  return roles;
}

export const isAllowed = (event: C2SEventName, roles: Set<Role>) =>
  PERMISSIONS[event].some((r) => roles.has(r));
