import { randomBytes } from 'node:crypto';
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server } from 'socket.io';
import {
  CommandEnvelopeSchema,
  PROTOCOL_VERSION,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@tavern/protocol';
import { z } from 'zod';
import { serveStatic, type StaticMount } from './static.ts';

export interface GameServerOptions {
  port: number;
  host?: string;
  staticMounts?: StaticMount[];
  /** 開發時 Vite 在其他埠，允許跨來源；正式版同源，不需要 */
  allowCors?: boolean;
  /** 只供端對端測試固定大螢幕密鑰；正常執行時每次啟動隨機產生 */
  screenKey?: string;
}

export interface GameServer {
  http: HttpServer;
  io: Server<ClientToServerEvents, ServerToClientEvents>;
  /** 大螢幕的一次性密鑰（規格書 §3.1），只接受 localhost 連線 */
  screenKey: string;
  port: number;
  close: () => Promise<void>;
}

const LOCALHOST = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const HelloSchema = CommandEnvelopeSchema(z.object({}).strict());

export async function startGameServer(options: GameServerOptions): Promise<GameServer> {
  const screenKey = options.screenKey ?? randomBytes(16).toString('hex');
  const mounts = options.staticMounts ?? [];

  const http = createServer((req, res) => {
    if (serveStatic(mounts, req, res)) return;
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('找不到頁面');
  });

  const io = new Server<ClientToServerEvents, ServerToClientEvents>(http, {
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
      socket.data = { role: 'SCREEN' };
    } else {
      socket.data = { role: 'MOBILE' };
    }
    next();
  });

  io.on('connection', (socket) => {
    const role = (socket.data as { role: 'SCREEN' | 'MOBILE' }).role;
    socket.emit('S2C_SERVER_INFO', {
      protocolVersion: PROTOCOL_VERSION,
      role,
      serverTime: Date.now(),
    });

    socket.on('C2S_HELLO', (msg, ack) => {
      if (typeof ack !== 'function') return;
      const parsed = HelloSchema.safeParse(msg);
      ack(
        parsed.success
          ? { ok: true, stateVersion: 0 }
          : { ok: false, code: 'INVALID', message: '格式錯誤' },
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
    screenKey,
    port,
    close: () =>
      new Promise<void>((resolve) => {
        void io.close(() => resolve());
      }),
  };
}
