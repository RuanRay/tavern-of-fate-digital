/**
 * C2S 指令管線（任務 P2-01）。每個事件固定流程：
 * Zod 校驗 → 權限表 → clientMsgId 去重 → 處理 → ack(CommandResult)。
 * P2-02 起接上規則引擎：開局、玩家動作、決策回應、對決回報。
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { createGame, type GameState } from '@tavern/game-rules';
import { setAudio } from './audio.ts';
import type { BugReports } from './bug-report.ts';
import {
  C2S_PAYLOADS,
  CommandEnvelopeSchema,
  type C2SEventName,
  type C2SPayload,
  type CommandResult,
  type LogEntry,
  type PlayerRecordSummary,
  type SaveSummary,
  type ServerToClientEvents,
} from '@tavern/protocol';
import { isAllowed, rolesOf } from './permissions.ts';
import {
  houseRulesError,
  noAlcohol,
  pickRole,
  rename,
  startBlockReason,
  updateLobby,
} from './lobby.ts';
import type { Issued, Room } from './room.ts';
import { listSaves, restoreGame, type Restored } from './saves.ts';
import type { GameSession } from './session.ts';
import type { Applicant, MidgameJoins } from './midgame.ts';
import { locked, pinFailed, type PinState } from './pin-lock.ts';
import { claimTakeover, setBot, startTakeover, verdict } from './takeover.ts';
import { requestUndo, respondUndo } from './undo.ts';
import { clearAllRecords, deleteMyRecords, getMyRecords } from './records.ts';
import { linkProfile, profileCommand, type ProfileContext } from './profiles.ts';
import type { RecordsDb } from './storage/records.ts';
import type { RetentionDays, Storage } from './storage/index.ts';

export const DEDUPE_LIMIT = 200;

/** 綁在一條 WebSocket 連線上的狀態（身分依連線判定，不信任訊息內容） */
export interface ConnData {
  role: 'SCREEN' | 'MOBILE';
  playerId: string | null;
  /** 最近的回條，依 clientMsgId 去重（Map 保留插入順序，超過上限丟最舊的） */
  results: Map<string, CommandResult>;
  /** 同一來源 IP 的連線共用（pin-lock.ts） */
  pin: PinState;
  /** 手機握手帶的玩家資料 ID（未入座時查戰績用） */
  profileId: string | null;
}

export interface CommandContext extends ProfileContext {
  /** 音量改了：送給大螢幕與房主 */
  audioChanged: () => void;
  joins: MidgameJoins;
  bugReports: BugReports;
  applicant: Applicant;
  room: Room;
  conn: ConnData;
  now: () => number;
  /** 端對端測試固定開局種子 */
  seed?: number[];
  /** 入座或找回座位成功時通知這條連線（明文 token 只在這裡送出） */
  welcome: (issued: Issued) => void;
  /** 建立一局（掛上這台伺服器的連線、計時與存檔）；restored 為接續存檔 */
  newSession: (state: GameState, restored?: Restored) => GameSession;
  /** 換機接管或請離：送 S2C_SEAT_REVOKED 給該座位所有連線並斷開 */
  revokeSeat: (playerId: string, reason: 'TAKEOVER' | 'KICKED') => void;
  /** 接管碼只送給發起的房主這條連線 */
  sendTakeoverCode: (payload: {
    seatIndex: number;
    takeoverCode: string;
    expiresAt: number;
  }) => void;
  /** 目前代行房主職權的玩家（房主離線超過寬限時間時為暫代者，§13.3） */
  actingHostId: () => string;
  /** 這個座位目前有沒有手機連著 */
  online: (playerId: string) => boolean;
  /** 開局前（大廳或存檔集結）有變動：版本 +1，對所有連線重送投影；遊戲中不做事 */
  lobbyChanged: () => void;
  /** 房主換人後重新判斷房主是否在線（§13.3） */
  hostChanged: () => void;
  /** 資料目錄未設定時為 null（例如部分測試） */
  storage: Storage | null;
  /** 跨局資料（tavern.db）；資料目錄未設定時為 null */
  records: RecordsDb | null;
  sendMyRecords: (payload: PlayerRecordSummary) => void;
  sendRecordBoard: (payload: Parameters<ServerToClientEvents['S2C_RECORD_BOARD']>[0]) => void;
  /** 整局紀錄只送給查詢的這條連線（S2C_FULL_LOG） */
  sendFullLog: (payload: { entries: LogEntry[] }) => void;
  /** 回傳存檔清單給這條連線（S2C_SAVE_LIST） */
  sendSaveList: (payload: { saves: SaveSummary[]; retentionDays: RetentionDays }) => void;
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
  if (!parsed.success) return reply(invalid(houseRulesError(parsed.error.issues) ?? '格式錯誤'));

  const { conn, room } = ctx;
  const seat = conn.playerId ? room.byPlayerId(conn.playerId) : undefined;
  const roles = rolesOf({
    role: conn.role,
    seated: !!seat,
    host: !!seat && seat.playerId === ctx.actingHostId(),
  });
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
    case 'C2S_HOST_LIST_SAVES':
      return saves(ctx, () => null);
    case 'C2S_HOST_DELETE_SAVE':
      return saves(ctx, (st) =>
        st.deleteSaves((payload as C2SPayload<'C2S_HOST_DELETE_SAVE'>).saveIds, activeGameId(ctx)),
      );
    case 'C2S_HOST_SET_RETENTION':
      return saves(ctx, (st) => {
        st.setRetention((payload as C2SPayload<'C2S_HOST_SET_RETENTION'>).days);
        return null;
      });
    case 'C2S_HOST_RESUME_SAVE':
      return resume(ctx, (payload as C2SPayload<'C2S_HOST_RESUME_SAVE'>).saveId);
    case 'C2S_HOST_DISCARD_RESUME':
      if (!ctx.room.resumeSaveId) return invalid('沒有待接續的存檔');
      ctx.room.resumeSaveId = null;
      // 從大螢幕開新局：沒回來的舊座位清掉，換一批人才坐得進來
      if (ctx.conn.role === 'SCREEN') ctx.room.dropSeats((s) => !ctx.online(s.playerId));
      ctx.lobbyChanged();
      return OK;
    case 'C2S_PICK_ROLE':
      return pickRole(ctx, payload as C2SPayload<'C2S_PICK_ROLE'>);
    case 'C2S_RENAME':
      return rename(ctx, payload as C2SPayload<'C2S_RENAME'>);
    case 'C2S_NO_ALCOHOL':
      return noAlcohol(ctx);
    case 'C2S_HOST_UPDATE_LOBBY': {
      const p = payload as C2SPayload<'C2S_HOST_UPDATE_LOBBY'>;
      // 大螢幕只能改房規，請離與轉讓仍限房主
      if (ctx.conn.role === 'SCREEN' && (p.kickPlayerId || p.transferHostTo))
        return { ok: false, code: 'FORBIDDEN', message: '沒有權限執行這個指令' };
      return updateLobby(ctx, p);
    }
    case 'C2S_HOST_START_GAME':
      return startGame(ctx);
    case 'C2S_HOST_RETURN_LOBBY':
      return returnToLobby(ctx);
    case 'C2S_ACTION':
      return inGame(ctx, (g, pid) => {
        const p = g.state.pending;
        if (p?.kind !== 'FREE_ACTION' || p.playerId !== pid) return NOT_YOUR_TURN;
        const action = payload as C2SPayload<'C2S_ACTION'>;
        return g.dispatch({ type: 'PLAYER_ACTION', playerId: pid, action });
      });
    case 'C2S_SET_REACTION_PREFS':
      // 不看輪到誰：偏好是玩家自己的設定（規格書 §6.7）
      return inGame(ctx, (g, pid) => {
        const { prefs } = payload as C2SPayload<'C2S_SET_REACTION_PREFS'>;
        return g.dispatch({ type: 'SET_REACTION_PREFS', playerId: pid, prefs });
      });
    case 'C2S_DECISION_RESPONSE':
      return inGame(ctx, (g, pid) => {
        const { decisionId, choice } = payload as C2SPayload<'C2S_DECISION_RESPONSE'>;
        const p = g.state.pending;
        if (p?.kind !== 'DECISION' || p.request.decisionId !== decisionId) return STALE;
        if (p.request.responderPlayerId !== pid) return NOT_YOUR_TURN;
        return g.dispatch({
          type: 'DECIDE',
          playerId: pid,
          decisionId,
          optionIds: choice.optionIds,
        });
      });
    case 'C2S_HOST_SET_AUDIO': {
      const r = setAudio(ctx.room, ctx.storage, payload as C2SPayload<'C2S_HOST_SET_AUDIO'>);
      ctx.audioChanged();
      return r;
    }
    case 'C2S_BUG_REPORT':
      // 暫停中也能回報（§13.8）
      return ctx.bugReports.report(ctx.conn.playerId, payload as C2SPayload<'C2S_BUG_REPORT'>);
    case 'C2S_SCREEN_SNAPSHOT':
      return ctx.bugReports.screenshot(payload as C2SPayload<'C2S_SCREEN_SNAPSHOT'>);
    case 'C2S_HOST_SEAT_TAKEOVER':
      return startTakeover(ctx, payload as C2SPayload<'C2S_HOST_SEAT_TAKEOVER'>);
    case 'C2S_REQUEST_MIDGAME_JOIN': {
      const p = payload as C2SPayload<'C2S_REQUEST_MIDGAME_JOIN'>;
      const lock = locked(ctx);
      if (lock) return lock;
      if (!ctx.room.checkPin(p.roomPin)) return pinFailed(ctx, '房間 PIN 錯誤');
      return ctx.joins.request(ctx.applicant, p);
    }
    case 'C2S_CANCEL_MIDGAME_JOIN':
      return ctx.joins.cancel(ctx.applicant.conn, payload);
    case 'C2S_HOST_ANSWER_JOIN':
      return ctx.joins.answer(payload as C2SPayload<'C2S_HOST_ANSWER_JOIN'>);
    case 'C2S_HOST_SET_BOT':
      return setBot(ctx, payload as C2SPayload<'C2S_HOST_SET_BOT'>);
    case 'C2S_CLAIM_SEAT_TAKEOVER': {
      const lock = locked(ctx);
      if (lock) return lock;
      return claimTakeover(ctx, payload as C2SPayload<'C2S_CLAIM_SEAT_TAKEOVER'>, (m) =>
        pinFailed(ctx, m),
      );
    }
    case 'C2S_HOST_PAUSE': {
      const g = ctx.room.game;
      if (!g || g.state.phase === 'GAME_OVER') return invalid('沒有進行中的遊戲');
      g.setPaused((payload as C2SPayload<'C2S_HOST_PAUSE'>).paused, ctx.conn.playerId);
      return { ok: true, stateVersion: g.stateVersion };
    }
    case 'C2S_REQUEST_PAUSE':
      return inGame(ctx, (g, pid) => g.requestPause(pid));
    case 'C2S_GET_FULL_LOG': {
      // 唯讀：暫停中與結算後都能查
      const g = ctx.room.game;
      if (!g) return invalid('遊戲尚未開始');
      const entries = g.fullLog({
        viewer: ctx.conn.playerId,
        screen: ctx.conn.role === 'SCREEN',
      });
      if (!entries) return invalid('目前無法提供紀錄');
      ctx.sendFullLog({ entries });
      return { ok: true, stateVersion: g.stateVersion };
    }
    case 'C2S_HOST_END_GAME': {
      const p = payload as C2SPayload<'C2S_HOST_END_GAME'>;
      return inGame(ctx, (g) => ('cancel' in p ? g.cancelEndCountdown() : g.startEndCountdown()));
    }
    case 'C2S_SCRIPT_ACK':
      ctx.room.game?.ackScript((payload as C2SPayload<'C2S_SCRIPT_ACK'>).scriptId);
      return OK;
    case 'C2S_GET_MY_RECORDS':
      return getMyRecords(ctx);
    case 'C2S_DELETE_MY_RECORDS':
      return deleteMyRecords(ctx);
    case 'C2S_LIST_RECORDS':
      if (!ctx.records) return invalid('這台主機沒有啟用戰績');
      ctx.sendRecordBoard({ players: ctx.records.board() });
      return OK;
    case 'C2S_HOST_CLEAR_ALL_RECORDS':
      return clearAllRecords(ctx);
    case 'C2S_CREATE_PROFILE_TRANSFER':
    case 'C2S_LIST_PROFILES':
    case 'C2S_SET_PROFILE_PIN':
    case 'C2S_HOST_RESET_PROFILE_PIN':
      return profileCommand(ctx, event, payload);
    case 'C2S_LINK_PROFILE':
      return (
        locked(ctx) ??
        linkProfile(ctx, payload as C2SPayload<'C2S_LINK_PROFILE'>, (m) => pinFailed(ctx, m))
      );
    case 'C2S_HOST_UNDO':
      return requestUndo(ctx);
    case 'C2S_UNDO_RESPONSE':
      return respondUndo(ctx, payload as C2SPayload<'C2S_UNDO_RESPONSE'>);
    case 'C2S_HOST_DUEL_VERDICT':
      return verdict(ctx, payload as C2SPayload<'C2S_HOST_DUEL_VERDICT'>);
    case 'C2S_DUEL_OPEN_CUPS':
      return inGame(ctx, (g, pid) => {
        const { duelId } = payload as C2SPayload<'C2S_DUEL_OPEN_CUPS'>;
        const d = g.state.duel;
        if (d?.duelId !== duelId) return STALE;
        // 點數擲出前、或已經開過，都不能開
        if (!d.dice || d.liarOpen) return invalid('現在不能開杯');
        return g.dispatch({ type: 'DUEL_OPEN_CUPS', playerId: pid, duelId });
      });
    case 'C2S_DUEL_REPORT':
      return inGame(ctx, (g, pid) => {
        const { duelId, winner } = payload as C2SPayload<'C2S_DUEL_REPORT'>;
        if (g.state.duel?.duelId !== duelId) return STALE;
        return g.dispatch({ type: 'DUEL_REPORT', playerId: pid, duelId, winner });
      });
    default:
      // 其餘指令由後續任務接上（P2-02 起）；明確拒絕，不假裝成功
      return invalid('這個指令尚未開放');
  }
}

const STALE: CommandResult = { ok: false, code: 'STALE', message: '這個請求已經過期' };
const NOT_YOUR_TURN: CommandResult = {
  ok: false,
  code: 'NOT_YOUR_TURN',
  message: '現在不是你的行動時段',
};

/** 遊戲中的指令：沒開局回 INVALID、暫停回 PAUSED，其餘交給 fn */
function inGame(
  ctx: CommandContext,
  fn: (g: GameSession, pid: string) => CommandResult,
): CommandResult {
  const g = ctx.room.game;
  const pid = ctx.conn.playerId;
  if (!g || !pid || !g.state.players[pid]) return invalid('遊戲尚未開始');
  if (g.paused) return { ok: false, code: 'PAUSED', message: '遊戲暫停中' };
  return fn(g, pid);
}

const activeGameId = (ctx: CommandContext): string | null => {
  const g = ctx.room.game;
  return g && g.state.phase !== 'GAME_OVER' ? g.state.gameId : null;
};

/** 存檔管理（§13.7）：fn 回傳錯誤訊息或 null；成功後送最新清單 */
function saves(ctx: CommandContext, fn: (st: Storage) => string | null): CommandResult {
  const st = ctx.storage;
  if (!st) return invalid('伺服器沒有設定資料目錄');
  const err = fn(st);
  if (err) return invalid(err);
  ctx.sendSaveList({ saves: listSaves(st, activeGameId(ctx)), retentionDays: st.retention() });
  ctx.lobbyChanged(); // 大廳的可接續存檔可能變了
  return OK;
}

function startGame(ctx: CommandContext): CommandResult {
  const { room } = ctx;
  if (room.game && room.game.state.phase !== 'GAME_OVER') return invalid('遊戲已經開始');
  if (room.resumeSaveId) return invalid('請先決定是否接續存檔');
  const block = startBlockReason(room);
  if (block) return invalid(block);
  const seed = ctx.seed ?? [0, 1, 2, 3].map((i) => randomBytes(16).readUInt32LE(i * 4));
  const state = createGame({
    gameId: randomUUID(),
    seed,
    players: [...room.seats]
      .sort((a, b) => a.seatIndex - b.seatIndex)
      .map((s) => {
        const roleId = room.pickedRoles.get(s.playerId);
        return {
          id: s.playerId,
          nickname: s.nickname,
          isHost: s.isHost,
          ...(roleId ? { roleId } : {}),
        };
      }),
    houseRules: room.houseRules,
    startedAt: ctx.now(),
  });
  ctx.records?.saveLastHouseRules(room.houseRules, ctx.now());
  room.game?.stop();
  room.reseat(state.turnOrder);
  for (const s of room.seats) {
    s.bot = false;
    s.autoPiloted = false;
  }
  room.game = ctx.newSession(state);
  ctx.storage?.writeInitial(state.gameId, { seed: [...seed], state, from: 0 });
  room.game.start();
  return OK;
}

/** 結算後回到大廳：這一局已存檔並寫入戰績，座位、房規與已選角色都留著 */
function returnToLobby(ctx: CommandContext): CommandResult {
  const { room } = ctx;
  if (!room.game) return invalid('已經在大廳');
  if (room.game.state.phase !== 'GAME_OVER') {
    // 大螢幕可以中途離開：進度留在存檔，回到「繼續上一局」（§13.1）
    if (ctx.conn.role !== 'SCREEN') return invalid('遊戲還沒結束');
    const saveId = room.game.state.gameId;
    if (!ctx.storage || typeof restoreGame(ctx.storage, saveId) === 'string')
      return invalid('目前無法存檔，離開會失去進度');
    if (ctx.storage.warning() === 'SAVE_FAILED') return invalid('目前無法存檔，離開會失去進度');
    room.game.setPaused(true);
    ctx.joins.clear();
    room.resumeSaveId = saveId;
  }
  room.game.stop();
  room.viewVersion = room.nextVersion();
  room.game = null;
  ctx.lobbyChanged();
  return OK;
}

/** RESUME_LOBBY：房主按「繼續」→ 讀快照＋重播，接續這一局（§13.1） */
function resume(ctx: CommandContext, saveId: string): CommandResult {
  const { room, storage } = ctx;
  if (!storage || room.resumeSaveId !== saveId) return invalid('沒有這個待接續的存檔');
  const r = restoreGame(storage, saveId);
  if (typeof r === 'string') return invalid(r);
  // 舊版存檔：快照之後的紀錄先清掉，否則新紀錄的序號會重複
  if (r.migrated && !storage.truncateActions(saveId, r.actionCount))
    return invalid('無法寫入存檔，請檢查磁碟空間');
  room.resumeSaveId = null;
  room.game = ctx.newSession(r.state, r);
  // 舊版的重播起點在新引擎下不成立（更早的存檔則沒有起點），改從還原的狀態重播
  if (r.migrated || !storage.hasInitial(saveId))
    storage.writeInitial(saveId, { seed: null, state: r.state, from: r.actionCount });
  room.game.start(); // 還原後一律暫停（§13.8），房主按繼續後倒數才開始
  return { ok: true, stateVersion: room.game.stateVersion };
}

function seatIn(ctx: CommandContext, issued: Issued): CommandResult {
  ctx.conn.playerId = issued.seat.playerId;
  ctx.welcome(issued);
  ctx.lobbyChanged();
  return OK;
}

function join(ctx: CommandContext, p: C2SPayload<'C2S_JOIN_ROOM'>): CommandResult {
  const lock = locked(ctx);
  if (lock) return lock;
  if (!ctx.room.checkPin(p.roomPin)) return pinFailed(ctx, '房間 PIN 錯誤');
  if (ctx.conn.playerId && ctx.room.byPlayerId(ctx.conn.playerId)) return invalid('你已經入座');
  // 接續存檔時座位固定，只能以原手機或座位 PIN 歸位
  if (ctx.room.resumeSaveId) return invalid('正在接續存檔，請用原座位歸位');
  // 同一局內兩個座位不能是同一份玩家資料（§13.7）
  if (p.profileId && ctx.room.seats.some((s) => s.profileId === p.profileId))
    return invalid('這份玩家資料已經入座');
  const seat = ctx.room.join(p);
  if (!seat) return invalid('房間已滿');
  ctx.records?.touchProfile(seat.seat.profileId, seat.seat.nickname, ctx.now());
  return seatIn(ctx, seat);
}

function reclaim(ctx: CommandContext, p: C2SPayload<'C2S_RECLAIM_SEAT'>): CommandResult {
  const lock = locked(ctx);
  if (lock) return lock;
  const seat = ctx.room.reclaim(p.seatIndex, p.seatPin);
  if (!seat) return pinFailed(ctx, '座位或座位 PIN 錯誤');
  return seatIn(ctx, seat);
}
