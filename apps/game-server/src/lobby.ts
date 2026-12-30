import { warningField } from './session.ts';
/**
 * 開局前的大廳（任務 P2-28，規格書 §2.1、§14）：投影、選角色、房規、轉讓房主、請離座位。
 * 沒有遊戲資料；投影不含座位 PIN、token 或其雜湊，未入座的連線也拿不到房間 PIN。
 */
import {
  HouseRulesConfigSchema,
  type C2SPayload,
  type CommandResult,
  type HouseRulesConfig,
  type PrivateView,
  type PublicView,
  type SaveSummary,
} from '@tavern/protocol';
import { setupOf } from './public-status.ts';
import { MAX_SEATS, type Room } from './room.ts';

const MIN_PLAYERS = 3;
const OK: CommandResult = { ok: true, stateVersion: 0 };
const invalid = (message: string): CommandResult => ({ ok: false, code: 'INVALID', message });

const bySeat = (room: Room) => [...room.seats].sort((a, b) => a.seatIndex - b.seatIndex);

/** 第一個不滿足的開局條件（§14）；可以開局時為 null。座位 PIN 加入時必填，不需另外檢查 */
export function startBlockReason(room: Room): string | null {
  if (room.seats.length < MIN_PLAYERS) return `至少 ${MIN_PLAYERS} 人才能開始`;
  if (room.seats.length > MAX_SEATS) return `最多 ${MAX_SEATS} 人`;
  if (!HouseRulesConfigSchema.safeParse(room.houseRules).success) return '房規不合法，請重新設定';
  if (room.houseRules.roleMode === 'PICK') {
    const waiting = bySeat(room).filter((s) => !room.pickedRoles.has(s.playerId));
    if (waiting.length > 0) return `還沒選角色：${waiting.map((s) => s.nickname).join('、')}`;
  }
  return null;
}

const RULE_ERRORS: Record<string, string> = {
  penaltyTheme: '飲酒模式不正確',
  decisionTimeoutSec: '決策時限只能是 20、30 或 45 秒',
  roleMode: '角色分配方式不正確',
  customMinigames: '自訂小遊戲需要名稱（20 字內）與說明（200 字內）',
  disabledMinigames: '至少保留 2 種可用小遊戲',
};

/** 房規沒通過 Schema 時給房主看的原因；不是房規的問題時為 null */
export function houseRulesError(issues: { path: PropertyKey[] }[]): string | null {
  const issue = issues.find((i) => i.path[0] === 'payload' && i.path[1] === 'houseRules');
  if (!issue) return null;
  return RULE_ERRORS[String(issue.path[2])] ?? '房規格式錯誤';
}

/** 大廳指令的 context（commands.ts 的 CommandContext 符合此形狀） */
export interface LobbyContext {
  room: Room;
  conn: { playerId: string | null };
  revokeSeat: (playerId: string, reason: 'TAKEOVER' | 'KICKED') => void;
  /** 房主換人後重新判斷房主是否在線（§13.3 暫代） */
  hostChanged: () => void;
  lobbyChanged: () => void;
  records: {
    saveLastHouseRules: (rules: HouseRulesConfig, now: number) => void;
    touchProfile: (profileId: string, nickname: string, now: number) => void;
  } | null;
  now: () => number;
}

const notInLobby = (room: Room): CommandResult | null => {
  if (room.game) return invalid('遊戲已經開始');
  if (room.resumeSaveId) return invalid('請先決定是否接續存檔');
  return null;
};

/** 選角色：先選先得；null 取消選擇 */
export function pickRole(ctx: LobbyContext, p: C2SPayload<'C2S_PICK_ROLE'>): CommandResult {
  const { room } = ctx;
  const blocked = notInLobby(room);
  if (blocked) return blocked;
  const me = ctx.conn.playerId;
  if (!me) return invalid('尚未入座');
  if (room.houseRules.roleMode !== 'PICK') return invalid('目前是隨機分配角色');
  if (p.roleId === null) room.pickedRoles.delete(me);
  else {
    for (const [id, role] of room.pickedRoles)
      if (role === p.roleId && id !== me) return invalid('這個角色已經有人選了');
    room.pickedRoles.set(me, p.roleId);
  }
  ctx.lobbyChanged();
  return OK;
}

export function rename(ctx: LobbyContext, p: C2SPayload<'C2S_RENAME'>): CommandResult {
  const blocked = notInLobby(ctx.room);
  if (blocked) return blocked;
  const seat = ctx.conn.playerId ? ctx.room.byPlayerId(ctx.conn.playerId) : undefined;
  if (!seat) return invalid('尚未入座');
  seat.nickname = p.nickname;
  ctx.records?.touchProfile(seat.profileId, p.nickname, ctx.now());
  ctx.lobbyChanged();
  return OK;
}

/** 「我不喝酒」：只記下來給房主看，由房主決定換不換模式 */
export function noAlcohol(ctx: LobbyContext): CommandResult {
  const blocked = notInLobby(ctx.room);
  if (blocked) return blocked;
  if (!ctx.conn.playerId) return invalid('尚未入座');
  ctx.room.noAlcohol.add(ctx.conn.playerId);
  ctx.lobbyChanged();
  return OK;
}

/** 房規、請離、轉讓：全部檢查通過才一起套用 */
export function updateLobby(
  ctx: LobbyContext,
  p: C2SPayload<'C2S_HOST_UPDATE_LOBBY'>,
): CommandResult {
  const { room } = ctx;
  const blocked = notInLobby(room);
  if (blocked) return blocked;
  const kick = p.kickPlayerId === undefined ? null : room.byPlayerId(p.kickPlayerId);
  if (kick === undefined) return invalid('這位玩家不在座位上');
  // 暫代者操作時，「自己」與「房主」是不同人：兩者都不能請離
  if (kick && (kick.isHost || kick.playerId === ctx.conn.playerId))
    return invalid('不能請離房主或自己');
  const heir = p.transferHostTo === undefined ? null : room.byPlayerId(p.transferHostTo);
  if (heir === undefined || (heir && heir === kick)) return invalid('只能轉讓給已入座的玩家');

  if (p.houseRules) {
    room.houseRules = p.houseRules;
    if (p.houseRules.roleMode === 'RANDOM') room.pickedRoles.clear();
    ctx.records?.saveLastHouseRules(p.houseRules, ctx.now());
  }
  if (kick) {
    room.removeSeat(kick);
    ctx.revokeSeat(kick.playerId, 'KICKED');
  }
  if (heir) {
    for (const s of room.seats) s.isHost = s === heir;
    ctx.hostChanged();
  }
  ctx.lobbyChanged();
  return OK;
}

export interface LobbyViewDeps {
  screenOnline: boolean;
  storageWarning: PublicView['storageWarning'];
  online: (playerId: string) => boolean;
  actingHostId: string;
  /** 加入網址，不含房間 PIN，推薦網卡在前 */
  joinUrls: string[];
  saves: SaveSummary[];
}

/** 開局前的投影；viewer 為已入座玩家的 playerId，showPin 為大螢幕或已入座 */
export function lobbyView(
  room: Room,
  viewer: string | null,
  showPin: boolean,
  deps: LobbyViewDeps,
): { publicView: PublicView; privateView?: PrivateView } {
  const seats = bySeat(room).map((s) => ({
    playerId: s.playerId,
    nickname: s.nickname,
    seatIndex: s.seatIndex,
    isHost: s.isHost,
    connected: deps.online(s.playerId),
  }));
  const block = startBlockReason(room);
  const publicView: PublicView = {
    phase: 'LOBBY',
    paused: false,
    screenOnline: deps.screenOnline,
    ...warningField(deps.storageWarning),
    houseRules: room.houseRules,
    lobby: {
      roomPin: showPin ? room.pin : null,
      joinUrls: showPin ? deps.joinUrls.map((u) => `${u}?pin=${room.pin}`) : deps.joinUrls,
      seats: seats.map((s) => ({ ...s, pickedRole: room.pickedRoles.get(s.playerId) ?? null })),
      canStart: block === null,
      startBlockReason: block,
      resumable: deps.saves
        .filter((s) => s.status === 'OK' && !s.finished)
        .map(({ saveId, savedAt, nicknames, round, playedMs, moon }) => ({
          saveId,
          savedAt,
          nicknames,
          round,
          ...(playedMs === undefined ? {} : { playedMs }),
          ...(moon ? { moon } : {}),
        })),
      setup: setupOf(room.seats.length),
    },
    game: null,
    log: [],
    endCountdown: null,
    resumeWaiting: null,
    notices: room.notices,
  };
  const me = viewer ? room.byPlayerId(viewer) : undefined;
  if (!me) return { publicView };
  const isHost = me.playerId === deps.actingHostId;
  const sober =
    room.houseRules.penaltyTheme === 'ALCOHOL_STANDARD'
      ? seats.filter((s) => room.noAlcohol.has(s.playerId)).map((s) => s.nickname)
      : [];
  return {
    publicView,
    privateView: {
      playerId: me.playerId,
      seatIndex: me.seatIndex,
      isHost,
      items: [],
      majors: [],
      reactionPrefs: {},
      available: null,
      decision: null,
      liarDie: null,
      log: [],
      host: isHost
        ? {
            joinRequests: [],
            duelVerdict: null,
            seatStatus: seats.map(({ seatIndex, playerId, nickname, connected }) => ({
              seatIndex,
              playerId,
              nickname,
              connected,
              bot: false,
            })),
            ...(sober.length > 0 ? { noAlcohol: sober } : {}),
          }
        : null,
      duelVerdict: null,
    },
  };
}
