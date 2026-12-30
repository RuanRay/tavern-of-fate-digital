/** 大螢幕首頁：SCREEN 連線可以接續、開新局、改房規與開局，但不能請離 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import { DEFAULT_HOUSE_RULES } from '@tavern/protocol';
import type { ClientToServerEvents, ServerToClientEvents } from '@tavern/protocol';
import { startGameServer, type GameServer } from '../src/server.ts';
import type { ViewMsg } from '../src/session.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const clients: Client[] = [];
const dirs: string[] = [];
let server: GameServer | null = null;
let seq = 0;
const mid = () => `menu-${String(++seq).padStart(6, '0')}`;

async function kill() {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
}
afterEach(async () => {
  await kill();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function boot(dataDir: string) {
  server = await startGameServer({
    port: 0,
    host: '127.0.0.1',
    roomPin: '1234',
    screenKey: 'key',
    dataDir,
  });
}

async function client(auth: Record<string, string> = {}) {
  const c: Client = connect(`http://127.0.0.1:${server?.port ?? 0}`, {
    transports: ['websocket'],
    reconnection: false,
    auth,
  });
  clients.push(c);
  const views: ViewMsg[] = [];
  c.on('S2C_VIEW', (v) => views.push(v));
  await new Promise((r) => c.on('connect', () => r(null)));
  return { c, views };
}

async function seat(n: number) {
  const phones: Client[] = [];
  for (let i = 0; i < n; i++) {
    const { c } = await client();
    await c.emitWithAck('C2S_JOIN_ROOM', {
      clientMsgId: mid(),
      payload: { roomPin: '1234', nickname: `玩家${i + 1}`, seatPin: '7391' },
    });
    phones.push(c);
  }
  return phones;
}

/** 開一局後重啟，回到「有未完成存檔」的狀態 */
async function savedGame() {
  const dir = mkdtempSync(join(tmpdir(), 'tavern-menu-'));
  dirs.push(dir);
  await boot(dir);
  await seat(3);
  const screen = await client({ screenKey: 'key' });
  expect(
    await screen.c.emitWithAck('C2S_HOST_START_GAME', { clientMsgId: mid(), payload: {} }),
  ).toMatchObject({ ok: true });
  await kill();
  await boot(dir);
  return client({ screenKey: 'key' });
}

describe('大螢幕首頁', () => {
  it('集結畫面帶 QR 資訊；大螢幕可接續並解除暫停', async () => {
    const { c, views } = await savedGame();
    await expect.poll(() => views.at(-1)?.publicView.phase).toBe('RESUME_LOBBY');
    const lobby = views.at(-1)?.publicView.lobby;
    expect(lobby?.roomPin).toBe('1234');
    expect(lobby?.joinUrls[0]).toContain('pin=1234');
    expect(lobby?.resumable.map((s) => s.saveId)).toEqual([server?.room.resumeSaveId]);
    const saveId = lobby?.resumable[0]?.saveId ?? '';
    expect(
      await c.emitWithAck('C2S_HOST_RESUME_SAVE', { clientMsgId: mid(), payload: { saveId } }),
    ).toMatchObject({ ok: true });
    expect(
      await c.emitWithAck('C2S_HOST_PAUSE', { clientMsgId: mid(), payload: { paused: false } }),
    ).toMatchObject({ ok: true });
    expect(server?.room.game?.paused).toBe(false);
  });

  it('開新局清掉沒回來的座位，之後第一位入座的人是房主', async () => {
    const { c } = await savedGame();
    expect(server?.room.seats).toHaveLength(3);
    await c.emitWithAck('C2S_HOST_DISCARD_RESUME', { clientMsgId: mid(), payload: {} });
    expect(server?.room.seats).toHaveLength(0);
    await seat(1);
    expect(server?.room.seats[0]?.isHost).toBe(true);
  });

  it('大螢幕能改房規，但不能請離或轉讓房主', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tavern-menu-'));
    dirs.push(dir);
    await boot(dir);
    await seat(2);
    const { c } = await client({ screenKey: 'key' });
    const update = (payload: object) =>
      c.emitWithAck('C2S_HOST_UPDATE_LOBBY', { clientMsgId: mid(), payload });
    expect(
      await update({ houseRules: { ...DEFAULT_HOUSE_RULES, decisionTimeoutSec: 45 } }),
    ).toMatchObject({ ok: true });
    expect(server?.room.houseRules.decisionTimeoutSec).toBe(45);
    const other = server?.room.seats[1]?.playerId ?? '';
    for (const p of [{ kickPlayerId: other }, { transferHostTo: other }])
      expect(await update(p)).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    expect(server?.room.seats).toHaveLength(2);
  });
});
