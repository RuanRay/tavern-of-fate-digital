import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import type { AudioSettings, ClientToServerEvents, ServerToClientEvents } from '@tavern/protocol';
import { startGameServer, type GameServer } from '../src/server.ts';
import { Storage } from '../src/storage/index.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

let server: GameServer | null = null;
let dir = '';
const clients: Client[] = [];
let seq = 0;
const env = <P>(payload: P) => ({
  clientMsgId: `audio-${String(++seq).padStart(6, '0')}`,
  payload,
});

async function stop(): Promise<void> {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
}

afterEach(async () => {
  await stop();
  rmSync(dir, { recursive: true, force: true });
});

async function boot(): Promise<void> {
  server = await startGameServer({ port: 0, host: '127.0.0.1', roomPin: '1234', dataDir: dir });
}

async function client(
  auth: Record<string, string> = {},
): Promise<{ c: Client; heard: AudioSettings[] }> {
  const c: Client = connect(`http://127.0.0.1:${server?.port}`, {
    transports: ['websocket'],
    reconnection: false,
    auth,
  });
  clients.push(c);
  const heard: AudioSettings[] = [];
  c.on('S2C_AUDIO_SETTINGS', (a) => heard.push(a));
  await new Promise((r) => c.on('connect', () => r(null)));
  return { c, heard };
}

async function join_(nickname: string) {
  const p = await client();
  await p.c.emitWithAck('C2S_JOIN_ROOM', env({ roomPin: '1234', nickname, seatPin: '0000' }));
  return p;
}

async function table() {
  dir = mkdtempSync(join(tmpdir(), 'tavern-audio-'));
  await boot();
  const screen = await client({ screenKey: server?.screenKey ?? '' });
  const host = await join_('房主');
  const guest = await join_('客人');
  return { screen, host, guest };
}

describe('P2-26 音量設定', () => {
  it('A1 非房主設定 → FORBIDDEN；房主調整只送給大螢幕與房主', async () => {
    const { screen, host, guest } = await table();
    expect(await guest.c.emitWithAck('C2S_HOST_SET_AUDIO', env({ muted: true }))).toMatchObject({
      ok: false,
      code: 'FORBIDDEN',
    });
    expect(await host.c.emitWithAck('C2S_HOST_SET_AUDIO', env({ music: 25 }))).toMatchObject({
      ok: true,
    });
    const next = { master: 80, music: 25, sfx: 80, muted: false };
    await expect.poll(() => screen.heard.at(-1)).toEqual(next);
    await expect.poll(() => host.heard.at(-1)).toEqual(next);
    expect(guest.heard).toEqual([]);
  });

  it('A2 重啟伺服器後設定保留，改保留天數也不會洗掉', async () => {
    const { host } = await table();
    await host.c.emitWithAck('C2S_HOST_SET_AUDIO', env({ master: 10, muted: true }));
    await host.c.emitWithAck('C2S_HOST_SET_RETENTION', env({ days: 30 }));
    await stop();
    await boot();
    const screen = await client({ screenKey: server?.screenKey ?? '' });
    await expect
      .poll(() => screen.heard.at(-1))
      .toEqual({ master: 10, music: 60, sfx: 80, muted: true });
    expect(new Storage(dir).retention()).toBe(30);
  });

  it('A3 數值超範圍 → INVALID，設定不變', async () => {
    const { host } = await table();
    for (const bad of [{ master: 101 }, { music: -1 }, { sfx: 1.5 }])
      expect(await host.c.emitWithAck('C2S_HOST_SET_AUDIO', env(bad))).toMatchObject({
        ok: false,
        code: 'INVALID',
      });
    expect(server?.room.audio).toEqual({ master: 80, music: 60, sfx: 80, muted: false });
  });
});
