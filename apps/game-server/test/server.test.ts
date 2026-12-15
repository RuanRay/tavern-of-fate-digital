import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerInfo, ServerToClientEvents } from '@tavern/protocol';
import { startGameServer, type GameServer } from '../src/server.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

let server: GameServer;
const clients: Client[] = [];

function open(auth: Record<string, string>): Client {
  const c: Client = connect(`http://127.0.0.1:${server.port}`, {
    auth,
    transports: ['websocket'],
    reconnection: false,
  });
  clients.push(c);
  return c;
}

beforeEach(async () => {
  server = await startGameServer({ port: 0, host: '127.0.0.1' });
});
afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server.close();
});

describe('game-server 連線', () => {
  it('手機連線後收到伺服器資訊', async () => {
    const info = await new Promise<ServerInfo>((resolve) =>
      open({}).on('S2C_SERVER_INFO', resolve),
    );
    expect(info.role).toBe('MOBILE');
  });

  it('大螢幕帶正確 screenKey 才能以 SCREEN 身分連線', async () => {
    const info = await new Promise<ServerInfo>((resolve) =>
      open({ screenKey: server.screenKey }).on('S2C_SERVER_INFO', resolve),
    );
    expect(info.role).toBe('SCREEN');
  });

  it('screenKey 錯誤時拒絕連線', async () => {
    const err = await new Promise<Error>((resolve) =>
      open({ screenKey: 'wrong' }).on('connect_error', resolve),
    );
    expect(err.message).toBe('FORBIDDEN');
  });

  it('指令以 CommandResult 回條，格式錯誤回 INVALID', async () => {
    const c = open({});
    await new Promise((resolve) => c.on('connect', () => resolve(null)));
    const ok = await c.emitWithAck('C2S_HELLO', { clientMsgId: 'msg-0001', payload: {} });
    expect(ok).toEqual({ ok: true, stateVersion: 0 });
    const bad = await c.emitWithAck('C2S_HELLO', { clientMsgId: 'x', payload: {} });
    expect(bad).toMatchObject({ ok: false, code: 'INVALID' });
  });
});
