import { randomBytes } from 'node:crypto';
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server, type Socket } from 'socket.io';
import type { GameState } from '@tavern/game-rules';
import {
  DEFAULT_HOUSE_RULES,
  HouseRulesConfigSchema,
  PROTOCOL_VERSION,
  type LanCandidate,
  type PublicView,
  type ServerInfo,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@tavern/protocol';
import { dispatch, type ConnData } from './commands.ts';
import { lobbyView } from './lobby.ts';
import { Room, type Issued } from './room.ts';
import { GameSession, type PauseInfo, type Viewer, warningField } from './session.ts';
import { Storage } from './storage/index.ts';
import { RecordsDb } from './storage/records.ts';
import { resultRow } from './records.ts';
import { ProfileLinks } from './profiles.ts';
import { MidgameJoins } from './midgame.ts';
import { sendAudio } from './audio.ts';
import { BugReports } from './bug-report.ts';
import { Recorder, findResumable, listSaves, pauseAfterRestore, type Restored } from './saves.ts';
import { serveStatic, type StaticMount } from './static.ts';
import { SELF_CHECK_PATH, lanCandidates, selfCheck } from './lan.ts';
import type { PinState } from './pin-lock.ts';
import { HOST_GRACE_MS, actingHostId } from './takeover.ts';

export interface GameServerOptions {
  port: number;
  host?: string;
  staticMounts?: StaticMount[];
  /** 開發時 Vite 在其他埠，允許跨來源；正式版同源，不需要 */
  allowCors?: boolean;
  /** 只供端對端測試固定大螢幕密鑰；正常執行時每次啟動隨機產生 */
  screenKey?: string;
  /** 只供端對端測試固定開局種子；不給時每局隨機 */
  seed?: number[];
  /** 房間 PIN；不給時隨機產生 */
  roomPin?: string;
  /** 時鐘（PIN 鎖定計時用），測試可替換 */
  now?: () => number;
  /** 資料目錄（規格書 §13.7）；不給時不提供存檔功能 */
  dataDir?: string;
  /** 磁碟空間警告門檻（§13.7）；測試用 */
  minFreeBytes?: number;
  /** 決策逾時（毫秒），測試用；不給時依房規 */
  decisionTimeoutMs?: number;
  /** 房主離線多久後由下一位在線玩家暫代（§13.3）；測試可縮短 */
  hostGraceMs?: number;
  /** 中途加入申請的有效時間（§13.11）；測試可縮短 */
  joinTtlMs?: number;
  /** 代行座位行動前的停頓（§13.5）；測試可縮短 */
  botDelayMs?: number;
  /** 沒有可裁決者時伺服器擲 D8 前的等待（§10.4）；測試可縮短 */
  verdictWaitMs?: number;
  reportWaitMs?: number;
  /** 等大螢幕演出 ACK 的上限（§11.4）；測試可縮短 */
  scriptAckMs?: number;
  /** 提前結束的取消倒數（§13.9）；測試可縮短 */
  endCountdownMs?: number;
  /** 撤銷請求的回覆期限；測試可縮短 */
  undoTimeoutMs?: number;
  /** 網卡候選；測試可替換，不給時列舉本機網卡 */
  lanCandidates?: LanCandidate[];
  /** 手機頁面的埠（開發時 Vite 在 5174）；不給時與伺服器同埠 */
  mobilePort?: number;
  /** 指定埠被占用時往後試幾個埠（§16.5）；預設 10，埠 0 不需要 */
  portRetries?: number;
  /** 發現投影外洩時丟錯；預設非正式環境（NODE_ENV !== 'production'）才丟 */
  strictLeaks?: boolean;
}

export interface GameServer {
  http: HttpServer;
  io: Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, ConnData>;
  room: Room;
  storage: Storage | null;
  /** 大螢幕的一次性密鑰（規格書 §3.1），只接受 localhost 連線 */
  screenKey: string;
  port: number;
  /** 指定埠被占用而改用其他埠時的說明（啟動訊息用）；沒換埠時為 null */
  portNote: string | null;
  /** 大廳連線自我檢查完成時的結果 */
  lanReady: Promise<NonNullable<ServerInfo['lan']>>;
  close: () => Promise<void>;
}

const LOCALHOST = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

const conn = (
  role: ConnData['role'],
  playerId: string | null,
  profileId: string | null,
  pin: PinState,
): ConnData => ({
  role,
  playerId,
  profileId,
  results: new Map(),
  pin,
});

export async function startGameServer(options: GameServerOptions): Promise<GameServer> {
  const screenKey = options.screenKey ?? randomBytes(16).toString('hex');
  const mounts = options.staticMounts ?? [];
  const room = new Room(options.roomPin);
  const now = options.now ?? Date.now;
  const storage = options.dataDir ? new Storage(options.dataDir, options.minFreeBytes) : null;
  const records = options.dataDir ? new RecordsDb(options.dataDir) : null;
  const links = new ProfileLinks();
  // 上次開局用的房規（不合法或沒有時用預設）
  const lastRules = HouseRulesConfigSchema.safeParse(records?.lastHouseRules());
  if (lastRules.success) room.houseRules = lastRules.data;
  // 啟動清理：刪除超過保留天數的單局存檔（§13.7）
  storage?.cleanup(now());
  if (storage) room.audio = storage.audio();
  // 有未結束的存檔 → RESUME_LOBBY：放回原座位（只有雜湊），等房主決定（§13.1）
  const resumable = storage ? findResumable(storage) : null;
  if (resumable) {
    room.restoreSeats(resumable.seats);
    room.resumeSaveId = resumable.saveId;
  }

  const http = createServer((req, res) => {
    if (req.url === SELF_CHECK_PATH) {
      res.writeHead(200).end('ok');
      return;
    }
    if (serveStatic(mounts, req, res)) return;
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('找不到頁面');
  });

  const io = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    Record<string, never>,
    ConnData
  >(http, {
    pingInterval: 5000,
    pingTimeout: 10000,
    // 回報問題的截圖上限 2 MB（base64），預設的 1 MB 會直接斷線
    maxHttpBufferSize: 3_000_000,
    ...(options.allowCors ? { cors: { origin: true } } : {}),
  });

  // PIN 錯誤次數按來源 IP 累計：換連線猜 PIN 一樣會被鎖
  const pins = new Map<string, PinState>();
  const pinOf = (address: string) => {
    const state = pins.get(address) ?? { fails: 0, lockedUntil: 0 };
    pins.set(address, state);
    return state;
  };
  // 身分判定依連線，不信任訊息內容（規格書 §3.1）
  io.use((socket, next) => {
    const auth = socket.handshake.auth as Record<string, unknown>;
    if (typeof auth['screenKey'] === 'string') {
      if (auth['screenKey'] !== screenKey || !LOCALHOST.has(socket.handshake.address)) {
        next(new Error('FORBIDDEN'));
        return;
      }
      socket.data = conn('SCREEN', null, null, pinOf(socket.handshake.address));
    } else {
      // sessionToken 對得上座位就直接回到原座位；對不上視為尚未入座
      const token = auth['sessionToken'];
      const seat = typeof token === 'string' ? room.byToken(token) : undefined;
      const profileId = auth['profileId'];
      socket.data = conn(
        'MOBILE',
        seat?.playerId ?? null,
        typeof profileId === 'string' && profileId.length <= 64 ? profileId : null,
        pinOf(socket.handshake.address),
      );
    }
    next();
  });

  type Sock = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, ConnData>;
  const viewerOf = (sock: Sock): Viewer => ({
    viewer: sock.data.role === 'SCREEN' ? null : sock.data.playerId,
    screen: sock.data.role === 'SCREEN',
    send: (msg) => sock.emit('S2C_VIEW', msg),
  });
  const online = (playerId: string) =>
    [...io.sockets.sockets.values()].some((x) => x.data.playerId === playerId);
  /** 玩家斷線當下的時間；重新連上就不再使用（投影只在離線時帶出） */
  const offlineSince = new Map<string, number>();
  const screens = () => [...io.sockets.sockets.values()].filter((s) => s.data.role === 'SCREEN');
  const audioChanged = (sockets: Iterable<Sock> = io.sockets.sockets.values()) =>
    sendAudio(room, actingHostId(room, online), sockets);
  /** RESUME_LOBBY 集結畫面：各座位連線燈號 */
  const resumeView = (): PublicView => ({
    phase: 'RESUME_LOBBY',
    paused: false,
    screenOnline: screens().length > 0,
    ...warningField(storage?.warning()),
    houseRules: DEFAULT_HOUSE_RULES,
    lobby: null,
    game: null,
    log: [],
    endCountdown: null,
    notices: room.notices,
    resumeWaiting: room.seats.map((s) => ({
      seatIndex: s.seatIndex,
      nickname: s.nickname,
      connected: online(s.playerId),
    })),
  });
  const candidates = options.lanCandidates ?? lanCandidates();
  /** 開局前的投影：存檔集結或大廳（P2-28） */
  const sendPregame = (socks: Iterable<Sock>) => {
    if (room.game) return;
    const stateVersion = room.viewVersion;
    const resume = room.resumeSaveId ? resumeView() : null;
    const mobilePort = options.mobilePort ?? (http.address() as AddressInfo).port;
    const deps = {
      online,
      screenOnline: screens().length > 0,
      storageWarning: storage?.warning(),
      actingHostId: actingHostId(room, online),
      joinUrls: candidates.map((c) => `http://${c.address}:${mobilePort}/`),
      // 接續中只列待接續的那一局，大螢幕照著它送指令
      saves: storage
        ? listSaves(storage).filter((s) => !resume || s.saveId === room.resumeSaveId)
        : [],
    };
    for (const sock of socks) {
      const { role, playerId } = sock.data;
      const base = lobbyView(room, playerId, role === 'SCREEN' || playerId !== null, deps);
      // 接續中也帶大廳資訊：大螢幕要顯示 QR Code 讓玩家回來
      const view = resume ? { publicView: { ...resume, lobby: base.publicView.lobby } } : base;
      sock.emit('S2C_VIEW', { stateVersion, ...view });
    }
  };
  const lobbyChanged = () => {
    if (room.game) return;
    room.viewVersion = room.nextVersion();
    sendPregame(io.sockets.sockets.values());
  };
  // 房主上下線（§13.3）：離線滿寬限時間後重送投影，讓暫代者收到裁決請求
  const hostGrace = options.hostGraceMs ?? HOST_GRACE_MS;
  let graceTimer: ReturnType<typeof setTimeout> | null = null;
  const hostPresence = () => {
    const host = room.host;
    if (!host) return;
    const isOnline = online(host.playerId);
    if (isOnline === (room.hostOfflineSince === null)) return;
    if (graceTimer) clearTimeout(graceTimer);
    graceTimer = null;
    room.hostOfflineSince = isOnline ? null : now();
    room.hostDelegating = false;
    if (!isOnline)
      graceTimer = setTimeout(() => {
        room.hostDelegating = true;
        const acting = room.byPlayerId(actingHostId(room, online));
        if (acting && !acting.isHost)
          room.notice('HOST_DELEGATE', `由 ${acting.nickname} 暫代房主`, now());
        room.game?.broadcast();
        lobbyChanged();
        audioChanged(); // 暫代者要拿到目前的音量
      }, hostGrace);
    room.game?.broadcast(); // 房主回來：暫代者收回房主面板
  };
  const joins = new MidgameJoins(
    room,
    now,
    records,
    (request) => {
      const host = actingHostId(room, online);
      for (const s of io.sockets.sockets.values())
        if (s.data.playerId === host) s.emit('S2C_JOIN_REQUEST', request);
    },
    options.joinTtlMs,
  );
  const bugReports = new BugReports({
    room,
    storage,
    now,
    devices: () =>
      [...io.sockets.sockets.values()].map((s) => ({
        role: s.data.role,
        playerId: s.data.playerId,
        connected: s.connected,
        userAgent: s.handshake.headers['user-agent'] ?? '',
      })),
    requestScreenshot: (reportId) => {
      for (const s of screens()) s.emit('S2C_SCREEN_SNAPSHOT_REQUEST', { reportId });
    },
  });
  const newSession = (state: GameState, restored?: Restored) => {
    joins.clear(); // 上一局留下的申請作廢
    const pausedMs = restored ? pauseAfterRestore(restored, now()) : 0;
    const recorder = storage
      ? new Recorder(
          storage,
          () => room.seats,
          now,
          restored?.actionCount ?? 0,
          restored?.createdAt ?? now(),
          restored ? { paused: true, pausedAt: now(), pausedMs } : undefined,
        )
      : null;
    // 開局或接續時先存一份快照，之後每個動作追加紀錄
    const stateVersion = Math.max(restored?.stateVersion ?? 0, room.nextVersion());
    recorder?.snapshot(state, stateVersion);
    return new GameSession(state, {
      viewers: () => [...io.sockets.sockets.values()].map(viewerOf),
      seats: () =>
        Object.fromEntries(
          room.seats.map((seat) => [
            seat.playerId,
            {
              connected: online(seat.playerId),
              bot: seat.bot ?? false,
            },
          ]),
        ),
      now,
      stateVersion,
      actingHostId: () => actingHostId(room, online),
      notices: () => room.notices,
      offlineSince: (playerId) => offlineSince.get(playerId),
      joinRequests: () => joins.waiting(),
      storageWarning: () => storage?.warning(),
      onTurnEnd: () => joins.turnEnded(),
      onGameOver: (result) => {
        joins.clear();
        // 戰績在遊戲結束時一次寫入（§13.7）；寫入失敗不影響結算畫面
        const g = room.game;
        if (records && g) {
          try {
            records.writeResult(resultRow(g.state, room.seats, now(), g.playedMs));
            g.recordsSaved = true;
            g.broadcast();
          } catch (e) {
            console.error('戰績寫入失敗', e);
          }
        }
        io.emit('S2C_GAME_OVER', result);
      },
      sendScript: (msg) => {
        for (const s of screens()) s.emit('S2C_EXECUTE_SCRIPT', msg);
        return screens().length > 0;
      },
      ...(options.scriptAckMs === undefined ? {} : { scriptAckMs: options.scriptAckMs }),
      ...(options.endCountdownMs === undefined ? {} : { endCountdownMs: options.endCountdownMs }),
      notify: (kind, text) => room.notice(kind, text, now()),
      ...(options.verdictWaitMs === undefined ? {} : { verdictWaitMs: options.verdictWaitMs }),
      ...(options.botDelayMs === undefined ? {} : { botDelayMs: options.botDelayMs }),
      ...(options.reportWaitMs === undefined ? {} : { reportWaitMs: options.reportWaitMs }),
      ...(options.undoTimeoutMs === undefined ? {} : { undoTimeoutMs: options.undoTimeoutMs }),
      strictLeaks: options.strictLeaks ?? process.env['NODE_ENV'] !== 'production',
      ...(options.decisionTimeoutMs ? { decisionTimeoutMs: options.decisionTimeoutMs } : {}),
      log: (msg) => console.error(msg),
      ...(restored
        ? {
            pastEvents: restored.pastEvents,
            startPaused: { pausedMs },
            migrated: restored.migrated,
          }
        : {}),
      ...(recorder ? { onPause: (p: PauseInfo) => recorder.setPause(state.gameId, p) } : {}),
      ...(recorder
        ? { onCommit: recorder.record.bind(recorder), onUndo: recorder.undo.bind(recorder) }
        : {}),
    });
  };

  /** 大廳連線自我檢查結果（監聽後才開始測） */
  let lan: NonNullable<ServerInfo['lan']> | null = null;
  const sendInfo = (sock: Sock) =>
    sock.emit('S2C_SERVER_INFO', {
      protocolVersion: PROTOCOL_VERSION,
      role: sock.data.role,
      serverTime: Date.now(),
      ...(lan ? { lan } : {}),
    });

  io.on('connection', (socket) => {
    const data = socket.data;
    sendInfo(socket);
    const welcome = ({ seat, token }: Issued) => {
      socket.emit('S2C_WELCOME', {
        playerId: seat.playerId,
        seatIndex: seat.seatIndex,
        sessionToken: token,
        isHost: seat.isHost,
        profileId: seat.profileId,
      });
      room.game?.sendTo(viewerOf(socket)); // 演出中 broadcast 只送大螢幕，本人要先拿到
      room.game?.broadcast(); // 其他人要看到這個座位回到在線
      hostPresence(); // 入座、找回、接管、重連都會經過這裡
      audioChanged([socket]);
    };
    const reconnected = data.playerId ? room.byPlayerId(data.playerId) : undefined;
    // 重連（或大螢幕、未入座手機連上）立即送一次完整投影（規格書 §4.6）
    if (reconnected)
      welcome({ seat: reconnected, token: String(socket.handshake.auth['sessionToken']) });
    else room.game?.sendTo(viewerOf(socket));
    if (data.role === 'SCREEN') audioChanged([socket]);
    // 同時只允許一個大螢幕：新的連上就斷開舊的（§11.7）。正在播的演出不重播，手機不用再等
    if (data.role === 'SCREEN') {
      for (const old of screens()) if (old !== socket) old.disconnect(true);
      room.game?.releaseScript();
      room.game?.broadcast(); // 手機的大螢幕在線狀態
    }
    // 開局前：燈號有變時通知所有連線
    if (reconnected || data.role === 'SCREEN') lobbyChanged();
    else sendPregame([socket]);
    socket.on('disconnect', () => {
      // 大螢幕離線時不等待演出（§11.4）
      if (data.role === 'SCREEN') {
        if (screens().length === 0) room.game?.releaseScript();
        room.game?.broadcast();
        lobbyChanged();
        return;
      }
      if (!data.playerId) return;
      if (!online(data.playerId)) offlineSince.set(data.playerId, now());
      hostPresence();
      lobbyChanged();
      room.game?.broadcast(); // 離線標記；也讓對決的伺服器擲骰計時重新判斷
    });

    const revokeSeat = (playerId: string, reason: 'TAKEOVER' | 'KICKED') => {
      for (const sock of io.sockets.sockets.values()) {
        if (sock.data.playerId !== playerId) continue;
        sock.emit('S2C_SEAT_REVOKED', { reason });
        sock.data.playerId = null;
        sock.disconnect(true);
      }
      // 上面清掉了 playerId，disconnect 不會重送：這裡補送離線狀態
      offlineSince.set(playerId, now());
      lobbyChanged();
      room.game?.broadcast();
    };
    const sendTakeoverCode = (p: Parameters<ServerToClientEvents['S2C_TAKEOVER_CODE']>[0]) =>
      socket.emit('S2C_TAKEOVER_CODE', p);
    const sendSaveList = (p: Parameters<ServerToClientEvents['S2C_SAVE_LIST']>[0]) =>
      socket.emit('S2C_SAVE_LIST', p);
    // 所有 C2S 事件（含不認得的事件名）走同一條管線，見 commands.ts
    socket.onAny((event: string, ...args: unknown[]) => {
      dispatch(
        {
          room,
          conn: data,
          now,
          welcome,
          newSession,
          ...(options.seed ? { seed: options.seed } : {}),
          lobbyChanged,
          hostChanged: () => {
            hostPresence();
            audioChanged(); // 新房主要拿到目前的音量
          },
          audioChanged,
          storage,
          sendSaveList,
          revokeSeat,
          sendTakeoverCode,
          records,
          sendMyRecords: (p) => socket.emit('S2C_MY_RECORDS', p),
          sendRecordBoard: (p) => socket.emit('S2C_RECORD_BOARD', p),
          links,
          joins,
          bugReports,
          applicant: {
            conn: data,
            connected: () => socket.connected,
            pending: (p) => socket.emit('S2C_JOIN_PENDING', p),
            welcome,
          },
          sendTransferCode: (p) => socket.emit('S2C_PROFILE_TRANSFER_CODE', p),
          sendProfileList: (p) => socket.emit('S2C_PROFILE_LIST', p),
          sendProfileLinked: (p) => socket.emit('S2C_PROFILE_LINKED', p),
          sendFullLog: (p) => socket.emit('S2C_FULL_LOG', p),
          online,
          actingHostId: () => actingHostId(room, online),
        },
        event,
        args[0],
        args[1],
      );
    });
  });

  const wanted = options.port;
  const retries = wanted === 0 ? 0 : (options.portRetries ?? 10);
  let portNote: string | null = null;
  for (let i = 0; ; i++) {
    try {
      await listen(http, wanted + i, options.host ?? '0.0.0.0');
      if (i > 0) portNote = `連接埠 ${wanted} 已被其他程式占用，已自動改用 ${wanted + i}`;
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE' || i >= retries)
        throw new Error(
          `連接埠 ${wanted}～${wanted + i} 都被占用，請關閉占用的程式，或以 PORT=<其他埠> 重新啟動`,
          { cause: e },
        );
    }
  }
  const port = (http.address() as AddressInfo).port;

  // 自我連線測試（§16.5）：完成後通知所有連線
  const lanReady = selfCheck(candidates, port).then((check) => {
    lan = { port, candidates, selfCheck: check };
    for (const sock of io.sockets.sockets.values()) sendInfo(sock);
    return lan;
  });

  return {
    http,
    io,
    room,
    storage,
    screenKey,
    port,
    portNote,
    lanReady,
    close: () =>
      new Promise<void>((resolve) => {
        room.game?.stop();
        if (graceTimer) clearTimeout(graceTimer);
        records?.close();
        void io.close(() => resolve());
      }),
  };
}

/** 開始監聽；埠被占用時以 EADDRINUSE 拒絕 */
function listen(http: HttpServer, port: number, host: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (e: Error) => reject(e);
    http.once('error', onError);
    http.listen(port, host, () => {
      http.off('error', onError);
      resolve();
    });
  });
}
