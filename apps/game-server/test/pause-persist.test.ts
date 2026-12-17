import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import { makeRand, randomAction } from '@tavern/game-rules';
import type { ClientToServerEvents, ServerToClientEvents } from '@tavern/protocol';
import { startGameServer, type GameServer } from '../src/server.ts';
import { Storage } from '../src/storage/index.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;
type Welcome = Parameters<ServerToClientEvents['S2C_WELCOME']>[0];

const dirs: string[] = [];
const clients: Client[] = [];
let server: GameServer | null = null;
let clock = 1_800_000_000_000;
let seq = 0;
const mid = () => `ppst-${String(++seq).padStart(6, '0')}`;
const MIN = 60_000;

afterEach(async () => {
  await kill();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function kill(): Promise<void> {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
}

async function boot(dataDir: string): Promise<GameServer> {
  server = await startGameServer({
    port: 0,
    host: '127.0.0.1',
    roomPin: '1234',
    dataDir,
    now: () => clock,
    endCountdownMs: 50,
  });
  return server;
}

async function client(token?: string): Promise<Client> {
  if (!server) throw new Error('伺服器未啟動');
  const c: Client = connect(`http://127.0.0.1:${server.port}`, {
    transports: ['websocket'],
    reconnection: false,
    ...(token ? { auth: { sessionToken: token } } : {}),
  });
  clients.push(c);
  await new Promise((r) => c.on('connect', () => r(null)));
  return c;
}

/** 3 人入座開局；回傳房主連線與房主 token */
async function table(dataDir: string): Promise<{ host: Client; token: string }> {
  await boot(dataDir);
  let host: Client | null = null;
  let token = '';
  for (let i = 0; i < 3; i++) {
    const c = await client();
    const w = new Promise<Welcome>((r) => c.once('S2C_WELCOME', r));
    await c.emitWithAck('C2S_JOIN_ROOM', {
      clientMsgId: mid(),
      payload: { roomPin: '1234', nickname: `玩家${i + 1}`, seatPin: '0000' },
    });
    const welcome = await w;
    if (!host) {
      host = c;
      token = welcome.sessionToken;
    }
  }
  if (!host) throw new Error('沒有房主');
  await host.emitWithAck('C2S_HOST_START_GAME', { clientMsgId: mid(), payload: {} });
  return { host, token };
}

const game = () => {
  const g = server?.room.game;
  if (!g) throw new Error('尚未開局');
  return g;
};

const pause = (c: Client, paused: boolean) =>
  c.emitWithAck('C2S_HOST_PAUSE', { clientMsgId: mid(), payload: { paused } });

const meta = (dir: string) => {
  const id = game().state.gameId;
  return new Storage(dir).readSave(id)?.meta;
};

describe('暫停狀態寫進存檔（§13.8）', () => {
  it('暫停與繼續都寫進 meta.json，不寫動作紀錄', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tavern-pause-'));
    dirs.push(dir);
    const { host } = await table(dir);
    const actions = new Storage(dir).readSave(game().state.gameId)?.actions.length;

    clock += 3 * MIN;
    await pause(host, true);
    expect(meta(dir)?.pause).toEqual({ paused: true, pausedAt: clock, pausedMs: 0 });
    clock += 7 * MIN;
    await pause(host, false);
    expect(meta(dir)?.pause).toEqual({ paused: false, pausedAt: null, pausedMs: 7 * MIN });
    expect(new Storage(dir).readSave(game().state.gameId)?.actions.length).toBe(actions);
  });

  it('還原後一律暫停；本局時間扣除還原前的暫停與停機時間', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tavern-pause-'));
    dirs.push(dir);
    const { host, token } = await table(dir);
    clock += 10 * MIN; // 玩 10 分
    await pause(host, true);
    clock += 20 * MIN; // 暫停 20 分
    await pause(host, false);
    clock += 5 * MIN; // 再玩 5 分，最後一個動作後伺服器當機
    const a = randomAction(game().state, makeRand(1));
    if (!a) throw new Error('沒有合法動作');
    expect(game().dispatch(a)).toMatchObject({ ok: true });
    await kill();
    clock += 60 * MIN; // 停機 1 小時
    await boot(dir);
    const c = await client(token);
    expect(
      await c.emitWithAck('C2S_HOST_RESUME_SAVE', {
        clientMsgId: mid(),
        payload: { saveId: server?.room.resumeSaveId ?? '' },
      }),
    ).toMatchObject({ ok: true });
    expect(game().paused).toBe(true);
    expect(meta(dir)?.pause?.paused).toBe(true);

    clock += 30 * MIN; // 還原後還在暫停
    expect(await pause(c, false)).toMatchObject({ ok: true });
    clock += 3 * MIN; // 再玩 3 分
    const over = new Promise<{ stats: { durationText: string } }>((r) =>
      c.once('S2C_GAME_OVER', r),
    );
    await c.emitWithAck('C2S_HOST_END_GAME', { clientMsgId: mid(), payload: { confirm: 'END' } });
    expect((await over).stats.durationText).toBe('18 分');
  });
});
