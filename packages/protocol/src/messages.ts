/** Socket.IO 事件（規格書 §4.2、§4.3）與輸入校驗。所有網路輸入先經這裡的 Zod schema 校驗。 */
import { z } from 'zod';
import { PlayerActionSchema } from './actions.ts';
import { DecisionChoiceSchema, type DecisionRequest } from './decision.ts';
import { ReactionPrefSchema, RoleIdSchema } from './enums.ts';
import { AudioSettingsSchema, HouseRulesConfigSchema, type AudioSettings } from './house-rules.ts';
import type { GameResult, LogEntry, PrivateView, PublicView } from './views.ts';
import type { VisualAction } from './visual.ts';

export const PROTOCOL_VERSION = '1.0.0';

export const CommandResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), stateVersion: z.number().int().nonnegative() }),
  z.object({
    ok: z.literal(false),
    code: z.enum(['FORBIDDEN', 'STALE', 'INVALID', 'NOT_YOUR_TURN', 'PAUSED']),
    message: z.string(),
  }),
]);
export type CommandResult = z.infer<typeof CommandResultSchema>;

export const CommandEnvelopeSchema = <T extends z.ZodType>(payload: T) =>
  z.object({ clientMsgId: z.string().min(8).max(64), payload });

const pin4 = z.string().regex(/^\d{4}$/, '請輸入 4 位數字');
const nickname = z.string().trim().min(1, '請輸入暱稱').max(12, '暱稱最多 12 個字');

/** 每個 C2S 事件的 payload schema；伺服器依事件名稱查表校驗 */
export const C2S_PAYLOADS = {
  C2S_HELLO: z.object({}).strict(),
  C2S_JOIN_ROOM: z.object({
    roomPin: z.string().regex(/^\d{4}$/),
    nickname,
    seatPin: pin4,
    profileId: z.string().max(64).optional(),
  }),
  C2S_RECLAIM_SEAT: z.object({ seatIndex: z.number().int().min(0).max(5), seatPin: pin4 }),
  C2S_PICK_ROLE: z.object({ roleId: RoleIdSchema.nullable() }),
  /** 開局前改自己的暱稱 */
  C2S_RENAME: z.object({ nickname }),
  /** 開局前私下告訴房主自己不喝酒（只有房主看得到） */
  C2S_NO_ALCOHOL: z.object({}),
  C2S_HOST_UPDATE_LOBBY: z.object({
    houseRules: HouseRulesConfigSchema.optional(),
    kickPlayerId: z.string().max(40).optional(),
    transferHostTo: z.string().max(40).optional(),
  }),
  C2S_HOST_START_GAME: z.object({}),
  /** 結算後回到大廳：保留座位、房規與已選角色，可換人、改設定後再開局 */
  C2S_HOST_RETURN_LOBBY: z.object({}),
  C2S_HOST_RESUME_SAVE: z.object({ saveId: z.string().max(80) }),
  C2S_HOST_DISCARD_RESUME: z.object({}),
  C2S_HOST_SEAT_TAKEOVER: z.object({
    seatIndex: z.number().int().min(0).max(5),
    cancel: z.boolean().optional(),
    /** 玩家忘記座位 PIN：認領時輸入的 4 位數成為新 PIN */
    resetPin: z.boolean().optional(),
  }),
  C2S_HOST_SET_BOT: z.object({ seatIndex: z.number().int().min(0).max(5), bot: z.boolean() }),
  C2S_CLAIM_SEAT_TAKEOVER: z.object({ takeoverCode: z.string().regex(/^\d{6}$/), seatPin: pin4 }),
  C2S_ACTION: PlayerActionSchema,
  C2S_DECISION_RESPONSE: z.object({ decisionId: z.string().max(40), choice: DecisionChoiceSchema }),
  C2S_DUEL_REPORT: z.object({
    duelId: z.string().max(40),
    winner: z.enum(['ATTACKER', 'DEFENDER', 'TIE']),
  }),
  C2S_DUEL_OPEN_CUPS: z.object({ duelId: z.string().max(40) }),
  C2S_HOST_DUEL_VERDICT: z.object({
    duelId: z.string().max(40),
    winner: z.enum(['ATTACKER', 'DEFENDER', 'REMATCH']),
  }),
  C2S_SCRIPT_ACK: z.object({ scriptId: z.string().max(40) }),
  C2S_SET_REACTION_PREFS: z.object({ prefs: z.record(z.string().max(40), ReactionPrefSchema) }),
  C2S_HOST_LIST_SAVES: z.object({}),
  C2S_HOST_DELETE_SAVE: z.object({ saveIds: z.array(z.string().max(80)).max(100) }),
  C2S_HOST_SET_RETENTION: z.object({
    days: z.union([z.literal(30), z.literal(90), z.literal(180), z.null()]),
  }),
  C2S_GET_MY_RECORDS: z.object({}),
  C2S_DELETE_MY_RECORDS: z.object({}),
  /** 大螢幕首頁的「戰績與玩家」，以 S2C_RECORD_BOARD 回覆 */
  C2S_LIST_RECORDS: z.object({}),
  C2S_CREATE_PROFILE_TRANSFER: z.object({}),
  C2S_LIST_PROFILES: z.object({}),
  C2S_LINK_PROFILE: z.union([
    z.object({ transferCode: z.string().regex(/^\d{6}$/) }),
    z.object({ profileId: z.string().max(64), profilePin: pin4 }),
  ]),
  C2S_SET_PROFILE_PIN: z.object({ profilePin: pin4 }),
  C2S_HOST_RESET_PROFILE_PIN: z.object({ profileId: z.string().max(64), newPin: pin4 }),
  C2S_HOST_PAUSE: z.object({ paused: z.boolean() }),
  /** 一般玩家請求暫停；是否暫停由房主決定（§13.8） */
  C2S_REQUEST_PAUSE: z.object({}),
  /** 查看整局紀錄（§12.6），以 S2C_FULL_LOG 回覆 */
  C2S_GET_FULL_LOG: z.object({}),
  C2S_HOST_END_GAME: z.union([
    z.object({ confirm: z.literal('END') }),
    z.object({ cancel: z.literal(true) }),
  ]),
  C2S_HOST_UNDO: z.object({}),
  /** 回覆撤銷請求（PrivateView.undoRequest）：同意後才撤銷 */
  C2S_UNDO_RESPONSE: z.object({ requestId: z.string().max(40), accept: z.boolean() }),
  C2S_BUG_REPORT: z.object({
    description: z.string().max(500),
    screenshotPng: z.string().max(2_800_000).optional(),
  }),
  C2S_SCREEN_SNAPSHOT: z.object({
    reportId: z.string().max(80),
    screenshotPng: z.string().max(2_800_000),
  }),
  C2S_HOST_SET_AUDIO: AudioSettingsSchema.partial(),
  C2S_REQUEST_MIDGAME_JOIN: z.object({
    roomPin: z.string().regex(/^\d{4}$/),
    nickname,
    seatPin: pin4,
    profileId: z.string().max(64).optional(),
    /** 房規為自選角色時可指定；沒給或隨機模式由引擎抽 */
    roleId: RoleIdSchema.optional(),
  }),
  C2S_CANCEL_MIDGAME_JOIN: z.object({ requestId: z.string().max(40) }),
  C2S_HOST_ANSWER_JOIN: z.object({
    requestId: z.string().max(40),
    approve: z.boolean(),
    insertAfterPlayerId: z.string().max(40).optional(),
  }),
  C2S_HOST_CLEAR_ALL_RECORDS: z.object({ confirm: z.literal('CLEAR') }),
} as const;

export type C2SEventName = keyof typeof C2S_PAYLOADS;
export type C2SPayload<E extends C2SEventName> = z.infer<(typeof C2S_PAYLOADS)[E]>;

type Handler<E extends C2SEventName> = (
  msg: { clientMsgId: string; payload: C2SPayload<E> },
  ack: (r: CommandResult) => void,
) => void;
export type ClientToServerEvents = { [E in C2SEventName]: Handler<E> };

/** 大廳連線自我檢查的網卡候選（規格書 §16.5） */
export interface LanCandidate {
  interfaceName: string;
  address: string;
  /** 建議使用：私有網段優先 */
  recommended: boolean;
}

export interface ServerInfo {
  protocolVersion: string;
  role: 'SCREEN' | 'MOBILE';
  serverTime: number;
  /** 大廳連線自我檢查（§16.5）；伺服器尚未完成檢查時省略 */
  lan?: {
    port: number;
    candidates: LanCandidate[];
    /** 從區網 IP 連回自己的結果；reason 為繁體中文說明（失敗時才有） */
    selfCheck: { ok: boolean; reason?: string };
  };
}

export interface PlayerRecordSummary {
  profileId: string;
  nickname: string;
  games: number;
  wins: number;
  totalDrinks: number;
  duelsWon: number;
  duelsLost: number;
  hasPin: boolean;
  recent: {
    gameId: string;
    endedAt: number;
    rank: number;
    playerCount: number;
    victoryType: string;
    roleId: string;
  }[];
}

export interface SaveSummary {
  saveId: string;
  savedAt: number;
  createdAt: number;
  nicknames: string[];
  status: 'OK' | 'OLD_VERSION' | 'UNREADABLE';
  reason?: string;
  finished: boolean;
  /** 進行中的那一局：不能刪除（§13.7） */
  active: boolean;
  /** 存到第幾輪；讀不到存檔資訊時為 0 */
  round: number;
  /** 本局時間（扣掉暫停） */
  playedMs?: number;
  /** 月相；舊存檔沒有 */
  moon?: { position: number; max: number };
}

export type PrivateEvent =
  | { kind: 'ITEM_GAINED'; templateId: string }
  | {
      kind: 'PEEK';
      title: string;
      cards: {
        kind: 'MINOR' | 'MAJOR' | 'ITEM' | 'CONSTELLATION' | 'RELIC';
        templateId: string;
        orientation?: 'UPRIGHT' | 'REVERSED';
      }[];
    }
  | { kind: 'SEE_HAND'; playerId: string; templateIds: string[] }
  | { kind: 'NOTICE'; text: string };

export interface ServerToClientEvents {
  S2C_SERVER_INFO: (payload: ServerInfo) => void;
  S2C_VIEW: (msg: {
    stateVersion: number;
    publicView: PublicView;
    privateView?: PrivateView;
  }) => void;
  S2C_WELCOME: (payload: {
    playerId: string;
    seatIndex: number;
    sessionToken: string;
    isHost: boolean;
    profileId: string;
  }) => void;
  S2C_DECISION_REQUEST: (payload: DecisionRequest) => void;
  S2C_DECISION_CLOSED: (payload: {
    decisionId: string;
    reason: 'ANSWERED' | 'TIMEOUT' | 'CANCELLED';
  }) => void;
  S2C_EXECUTE_SCRIPT: (payload: { scriptId: string; actions: VisualAction[] }) => void;
  S2C_PRIVATE_EVENT: (payload: PrivateEvent) => void;
  S2C_TAKEOVER_CODE: (payload: {
    seatIndex: number;
    takeoverCode: string;
    expiresAt: number;
  }) => void;
  S2C_SEAT_REVOKED: (payload: { reason: 'TAKEOVER' | 'KICKED' }) => void;
  S2C_GAME_OVER: (payload: GameResult) => void;
  /** 整局紀錄：公開紀錄＋本人的私有紀錄，依 seq 由舊到新（大螢幕與未入座者只有公開） */
  S2C_FULL_LOG: (payload: { entries: LogEntry[] }) => void;
  S2C_SAVE_LIST: (payload: { saves: SaveSummary[]; retentionDays: 30 | 90 | 180 | null }) => void;
  S2C_SCREEN_SNAPSHOT_REQUEST: (payload: { reportId: string }) => void;
  S2C_AUDIO_SETTINGS: (payload: AudioSettings) => void;
  S2C_JOIN_REQUEST: (payload: { requestId: string; nickname: string; expiresAt: number }) => void;
  S2C_JOIN_PENDING: (payload: {
    requestId: string;
    status: 'WAITING_HOST' | 'WAITING_TURN_END' | 'REJECTED' | 'EXPIRED' | 'JOINED';
  }) => void;
  S2C_MY_RECORDS: (payload: PlayerRecordSummary) => void;
  /** 只有公開可看的累計；不含 profileId（等同戰績憑證）、PIN 與喝酒杯數 */
  S2C_RECORD_BOARD: (payload: {
    players: { nickname: string; games: number; wins: number; lastSeenAt: number }[];
  }) => void;
  S2C_PROFILE_TRANSFER_CODE: (payload: { code: string; expiresAt: number }) => void;
  S2C_PROFILE_LIST: (payload: {
    profiles: { profileId: string; nickname: string; lastSeenAt: number }[];
  }) => void;
  S2C_PROFILE_LINKED: (payload: {
    profileId: string;
    nickname: string;
    mergedGames: number;
  }) => void;
}

/** 握手資料：手機帶 sessionToken（加入前可省略）與 profileId，大螢幕帶 screenKey（規格書 §3.1） */
export type HandshakeAuth = { sessionToken?: string; profileId?: string } | { screenKey: string };
