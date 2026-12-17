import { randomBytes } from 'node:crypto';
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server, type Socket } from 'socket.io';
import type { GameState } from '@tavern/game-rules';
import {
  PROTOCOL_VERSION,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@tavern/protocol';
import { dispatch, type ConnData } from './commands.ts';
import { Room, type Seat } from './room.ts';
import { GameSession, type Viewer } from './session.ts';
import { Storage } from './storage/index.ts';
import { serveStatic, type StaticMount } from './static.ts';

export interface GameServerOptions {
  port: number;
  host?: string;
  staticMounts?: StaticMount[];
  /** 開發時 Vite 在其他埠，允許跨來源；正式版同源，不需要 */
  allowCors?: boolean;
  /** 只供端對端測試固定大螢幕密鑰；正常執行時每次啟動隨機產生 */
  screenKey?: string;
  /** 房間 PIN；不給時隨機產生 */
  roomPin?: string;
  /** 時鐘（PIN 鎖定計時用），測試可替換 */
  now?: () => number;
  /** 資料目錄（規格書 §13.7）；不給時不提供存檔功能 */
  dataDir?: string;
  /** 決策逾時（毫秒），測試用；不給時依房規 */
  decisionTimeoutMs?: number;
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
  close: () => Promise<void>;
}

const LOCALHOST = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

const conn = (role: ConnData['role'], playerId: string | null): ConnData => ({
  role,
  playerId,
  results: new Map(),
  pinFails: 0,
  lockedUntil: 0,
});

export async function startGameServer(options: GameServerOptions): Promise<GameServer> {
  const screenKey = options.screenKey ?? randomBytes(16).toString('hex');
  const mounts = options.staticMounts ?? [];
  const room = new Room(options.roomPin);
  const now = options.now ?? Date.now;
  const storage = options.dataDir ? new Storage(options.dataDir) : null;
  // 啟動清理：刪除超過保留天數的單局存檔（§13.7）
  storage?.cleanup(now());

  const http = createServer((req, res) => {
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
    ...(options.allowCors ? { cors: { origin: true } } : {}),
  });

  // 身分判定依連線，不信任訊息內容（規格書 §3.1）
  io.use((socket, next) => {
    const auth = socket.handshake.auth as Record<string, unknown>;
    if (typeof auth['screenKey'] === 'string') {
      if (auth['screenKey'] !== screenKey || !LOCALHOST.has(socket.handshake.address)) {
        next(new Error('FORBIDDEN'));
        return;
      }
      socket.data = conn('SCREEN', null);
    } else {
      // sessionToken 對得上座位就直接回到原座位；對不上視為尚未入座
      const token = auth['sessionToken'];
      const seat = typeof token === 'string' ? room.byToken(token) : undefined;
      socket.data = conn('MOBILE', seat?.playerId ?? null);
    }
    next();
  });

  type Sock = Socket<ClientToServerEvents, ServerToClientEvents, Record<string, never>, ConnData>;
  const viewerOf = (sock: Sock): Viewer => ({
    viewer: sock.data.role === 'SCREEN' ? null : sock.data.playerId,
    send: (msg) => sock.emit('S2C_VIEW', msg),
  });
  const newSession = (state: GameState) =>
    new GameSession(state, {
      viewers: () => [...io.sockets.sockets.values()].map(viewerOf),
      seats: () =>
        Object.fromEntries(
          room.seats.map((seat) => [
            seat.playerId,
            {
              connected: [...io.sockets.sockets.values()].some(
                (x) => x.data.playerId === seat.playerId,
              ),
              bot: false,
            },
          ]),
        ),
      now,
      strictLeaks: options.strictLeaks ?? process.env['NODE_ENV'] !== 'production',
      ...(options.decisionTimeoutMs ? { decisionTimeoutMs: options.decisionTimeoutMs } : {}),
      log: (msg) => console.error(msg),
    });

  io.on('connection', (socket) => {
    const data = socket.data;
    socket.emit('S2C_SERVER_INFO', {
      protocolVersion: PROTOCOL_VERSION,
      role: data.role,
      serverTime: Date.now(),
    });
    const welcome = (seat: Seat) => {
      socket.emit('S2C_WELCOME', {
        playerId: seat.playerId,
        seatIndex: seat.seatIndex,
        sessionToken: seat.sessionToken,
        isHost: seat.isHost,
        profileId: seat.profileId,
      });
      room.game?.sendTo(viewerOf(socket));
    };
    const reconnected = data.playerId ? room.byPlayerId(data.playerId) : undefined;
    // 重連（或大螢幕、未入座手機連上）立即送一次完整投影（規格書 §4.6）
    if (reconnected) welcome(reconnected);
    else room.game?.sendTo(viewerOf(socket));

    const sendSaveList = (p: Parameters<ServerToClientEvents['S2C_SAVE_LIST']>[0]) =>
      socket.emit('S2C_SAVE_LIST', p);
    // 所有 C2S 事件（含不認得的事件名）走同一條管線，見 commands.ts
    socket.onAny((event: string, ...args: unknown[]) => {
      dispatch(
        { room, conn: data, now, welcome, newSession, storage, sendSaveList },
        event,
        args[0],
        args[1],
      );
    });
  });

  await new Promise<void>((resolve) =>
    http.listen(options.port, options.host ?? '0.0.0.0', resolve),
  );
  const port = (http.address() as AddressInfo).port;

  return {
    http,
    io,
    room,
    storage,
    screenKey,
    port,
    close: () =>
      new Promise<void>((resolve) => {
        room.game?.stop();
        void io.close(() => resolve());
      }),
  };
}
