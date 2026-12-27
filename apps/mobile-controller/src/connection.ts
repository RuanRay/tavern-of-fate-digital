/** 與伺服器的連線：畫面只依 S2C_VIEW 的完整投影呈現（規格書 §4.1） */
import { reactive } from 'vue';
import { io, type Socket } from 'socket.io-client';
import type {
  C2SEventName,
  C2SPayload,
  ClientToServerEvents,
  CommandResult,
  PrivateView,
  PublicView,
  ServerToClientEvents,
  AudioSettings,
} from '@tavern/protocol';
import { mobileStrings } from '@tavern/ui-tokens';

const TOKEN = 'tavern.sessionToken';
/** 玩家資料 ID：跨局保留，戰績靠它累積（規格書 §13.7） */
const PROFILE = 'tavern.profileId';
const ADULT = 'tavern.adultFor';
/** 已看過角色揭曉的座位；回到大廳就清掉，下一局重新揭曉 */
const ROLE_SEEN = 'tavern.roleSeenFor';
const ACK_TIMEOUT_MS = 8000;

type Takeover = Parameters<ServerToClientEvents['S2C_TAKEOVER_CODE']>[0];
type SaveList = Parameters<ServerToClientEvents['S2C_SAVE_LIST']>[0];
type Records = Parameters<ServerToClientEvents['S2C_MY_RECORDS']>[0];
type Transfer = Parameters<ServerToClientEvents['S2C_PROFILE_TRANSFER_CODE']>[0];
type Profiles = Parameters<ServerToClientEvents['S2C_PROFILE_LIST']>[0];
type Linked = Parameters<ServerToClientEvents['S2C_PROFILE_LINKED']>[0];
type JoinPending = Parameters<ServerToClientEvents['S2C_JOIN_PENDING']>[0];
type ViewMsg = Parameters<ServerToClientEvents['S2C_VIEW']>[0];
declare global {
  interface Window {
    /** 只在網址帶 ?fixture 時提供：端對端測試直接送投影進來、讀取送出的指令 */
    __tavernView?: (msg: ViewMsg) => void;
    __tavernSent?: { event: string; payload: unknown }[];
    __tavernClose?: (decisionId: string) => void;
    __tavernConn?: (online: boolean) => void;
    __tavernRevoke?: (reason: 'TAKEOVER' | 'KICKED') => void;
    __tavernTakeover?: (code: Takeover) => void;
    __tavernSaves?: (list: SaveList) => void;
    __tavernRecords?: (records: Records) => void;
    __tavernProfiles?: (list: Profiles) => void;
    __tavernJoin?: (pending: JoinPending) => void;
    __tavernAudio?: (audio: AudioSettings) => void;
  }
}
const fixture = new URLSearchParams(location.search).has('fixture');

export const net = reactive({
  conn: 'connecting' as 'connecting' | 'connected' | 'disconnected',
  view: null as PublicView | null,
  me: null as PrivateView | null,
  /** 座位被收回的說明 */
  notice: '',
  /** 這個座位已確認年滿 18 歲；換座位（新 token）要重新確認 */
  adult: isAdult(),
  roleSeen: localStorage.getItem(ROLE_SEEN) === seatKey(),
  /** 伺服器時鐘減手機時鐘，倒數用 */
  clockOffset: 0,
  /** 伺服器說已經關閉的決策 */
  closedDecision: '',
  /** 斷線超過 3 秒（規格書 §12.5 階段 B） */
  offlineLong: false,
  /** 座位被另一支手機接手；不再重連 */
  revoked: false,
  /** 房主剛發出的換機接管碼（只送到房主這支手機） */
  takeover: null as Takeover | null,
  /** 目前這組接管碼是否要重設座位 PIN（放這裡，收起面板再打開說明才不會變回去） */
  takeoverReset: false,
  /** 大螢幕音量（§11.5）：只有房主（或暫代者）收得到 */
  audio: null as AudioSettings | null,
  saves: null as SaveList | null,
  records: null as Records | null,
  /** 這支手機是否已有玩家資料（沒有時詢問要不要接上舊戰績） */
  hasProfile: localStorage.getItem(PROFILE) !== null,
  transfer: null as Transfer | null,
  profiles: null as Profiles | null,
  linked: null as Linked | null,
  /** 自己的中途加入申請（規格書 §13.11） */
  join: null as JoinPending | null,
  /** 重連後自己數值的變化，顯示 2.5 秒 */
  summary: [] as { stat: Stat; from: number; to: number }[],
});

const STATS = ['hp', 'drunk', 'crystals', 'soulFire'] as const;
type Stat = (typeof STATS)[number];
const myStats = () => net.view?.game?.players.find((p) => p.id === net.me?.playerId);
/** 斷線前自己的數值；重連後的第一份投影拿來比 */
let before: Record<Stat, number> | null = null;
let offlineTimer: ReturnType<typeof setTimeout> | undefined;
let summaryTimer: ReturnType<typeof setTimeout> | undefined;

function lost(): void {
  net.conn = 'disconnected';
  const me = myStats();
  before ??= me ? { ...me } : null;
  clearTimeout(offlineTimer);
  offlineTimer = setTimeout(() => (net.offlineLong = true), 3000);
}
function online(): void {
  net.conn = 'connected';
  net.offlineLong = false;
  clearTimeout(offlineTimer);
  // 還在等的申請重送一次，伺服器靠暱稱與座位 PIN 接回
  if (joinForm && net.join?.status.startsWith('WAITING'))
    void send('C2S_REQUEST_MIDGAME_JOIN', joinForm);
}
/** 只比較兩份投影的差異，不推算規則 */
function summarize(): void {
  const old = before;
  const now = myStats();
  before = null;
  if (!old || !now) return;
  net.summary = STATS.filter((k) => old[k] !== now[k]).map((k) => ({
    stat: k,
    from: old[k],
    to: now[k],
  }));
  clearTimeout(summaryTimer);
  summaryTimer = setTimeout(() => (net.summary = []), 2500);
}

/** 這支手機的玩家資料 ID；還沒有時回空物件 */
export function profile(): { profileId?: string } {
  const profileId = localStorage.getItem(PROFILE);
  return profileId ? { profileId } : {};
}
function seatKey(): string {
  return localStorage.getItem(TOKEN) ?? '';
}
export function setRoleSeen(seen: boolean): void {
  if (seen) localStorage.setItem(ROLE_SEEN, seatKey());
  else localStorage.removeItem(ROLE_SEEN);
  net.roleSeen = seen;
}
function isAdult(): boolean {
  const token = localStorage.getItem(TOKEN);
  return token !== null && localStorage.getItem(ADULT) === token;
}
export function confirmAdult(): void {
  localStorage.setItem(ADULT, localStorage.getItem(TOKEN) ?? '');
  net.adult = isAdult();
}

/** 目前的投影版本；每次連線重新起算，因為伺服器重啟後號碼可能變小 */
let version = -1;

const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io({
  autoConnect: !fixture,
  auth: (cb) => {
    const sessionToken = localStorage.getItem(TOKEN);
    cb({ ...(sessionToken ? { sessionToken } : {}), ...profile() });
  },
});
socket.on('connect', () => (version = -1));
socket.on('S2C_SERVER_INFO', ({ serverTime }) => {
  online();
  net.clockOffset = serverTime - Date.now();
});
function closeDecision(decisionId: string): void {
  net.closedDecision = decisionId;
}
socket.on('S2C_DECISION_CLOSED', ({ decisionId }) => closeDecision(decisionId));
socket.io.on('reconnect_attempt', () => (net.conn = 'connecting'));
socket.on('S2C_WELCOME', ({ sessionToken, profileId }) => {
  localStorage.setItem(TOKEN, sessionToken);
  if (profileId) saveProfile(profileId);
  net.notice = '';
  net.adult = isAdult();
  joinForm = null;
  net.join = null;
});
function receive({ stateVersion, publicView, privateView }: ViewMsg): void {
  if (stateVersion < version) return;
  version = stateVersion;
  net.view = publicView;
  net.me = privateView ?? null;
  summarize();
  if (publicView.phase === 'LOBBY' && net.roleSeen) setRoleSeen(false);
}
/** 只放在記憶體：裡面有座位 PIN */
let joinForm: C2SPayload<'C2S_REQUEST_MIDGAME_JOIN'> | null = null;
export async function requestJoin(
  form: C2SPayload<'C2S_REQUEST_MIDGAME_JOIN'>,
): Promise<string | null> {
  joinForm = form;
  return send('C2S_REQUEST_MIDGAME_JOIN', form);
}
export function cancelJoin(): void {
  const requestId = net.join?.requestId;
  joinForm = null;
  net.join = null;
  if (requestId) void send('C2S_CANCEL_MIDGAME_JOIN', { requestId });
}
function joinPending(pending: JoinPending): void {
  net.join = pending;
}
function saveProfile(profileId: string): void {
  localStorage.setItem(PROFILE, profileId);
  net.hasProfile = true;
}
socket.on('S2C_VIEW', receive);
socket.on('S2C_JOIN_PENDING', joinPending);
socket.on('S2C_PROFILE_TRANSFER_CODE', (transfer) => (net.transfer = transfer));
socket.on('S2C_PROFILE_LIST', (list) => (net.profiles = list));
socket.on('S2C_PROFILE_LINKED', (linked) => {
  saveProfile(linked.profileId);
  net.linked = linked;
});
socket.on('S2C_TAKEOVER_CODE', (code) => (net.takeover = code));
socket.on('S2C_SAVE_LIST', (list) => (net.saves = list));
socket.on('S2C_AUDIO_SETTINGS', (audio) => (net.audio = audio));
socket.on('S2C_MY_RECORDS', (records) => (net.records = records));
if (fixture) {
  window.__tavernView = receive;
  window.__tavernSent = [];
  window.__tavernClose = closeDecision;
  window.__tavernConn = (up) => (up ? online() : lost());
  window.__tavernRevoke = revoke;
  window.__tavernTakeover = (code) => (net.takeover = code);
  window.__tavernSaves = (list) => (net.saves = list);
  window.__tavernRecords = (records) => (net.records = records);
  window.__tavernProfiles = (list) => (net.profiles = list);
  window.__tavernJoin = joinPending;
  window.__tavernAudio = (audio) => (net.audio = audio);
  net.conn = 'connected';
}
function revoke(reason: 'TAKEOVER' | 'KICKED'): void {
  localStorage.removeItem(TOKEN);
  net.notice = mobileStrings.seatRevoked[reason];
  if (reason === 'TAKEOVER') net.revoked = true;
}
socket.on('S2C_SEAT_REVOKED', ({ reason }) => revoke(reason));
socket.on('disconnect', (reason) => {
  lost();
  if (net.revoked) return;
  // 伺服器主動斷線（請離）時 Socket.IO 不會自動重連
  if (reason === 'io server disconnect') socket.connect();
});
/** 不等退避時間，立刻重連 */
export function reconnect(): void {
  if (!fixture) socket.disconnect().connect();
}

/** 不用 crypto.randomUUID：區網 HTTP 不是安全環境，手機上沒有這個函式（規格書 §2.3） */
const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');

/** 送出指令；成功回 null，失敗回要給玩家看的原因 */
export async function send<E extends C2SEventName>(
  event: E,
  payload: C2SPayload<E>,
): Promise<string | null> {
  // 斷線時不送：Socket.IO 會先存著、重連後補送，可能變成重複操作
  if (net.conn !== 'connected') return mobileStrings.offlineNoSend;
  if (fixture) {
    window.__tavernSent?.push({ event, payload });
    return null;
  }
  try {
    const result = (await (socket as Socket)
      .timeout(ACK_TIMEOUT_MS)
      .emitWithAck(event, { clientMsgId: newId(), payload })) as CommandResult;
    return result.ok ? null : result.message;
  } catch {
    return mobileStrings.noReply;
  }
}
