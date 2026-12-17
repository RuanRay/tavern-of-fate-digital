import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import {
  ENGINE_VERSION,
  makeRand,
  randomAction,
  toDecisionRequest,
  type GameState,
} from '@tavern/game-rules';
import type { ClientToServerEvents, ServerToClientEvents } from '@tavern/protocol';
import { startGameServer, type GameServer } from '../src/server.ts';
import { restoreGame } from '../src/saves.ts';
import { Storage } from '../src/storage/index.ts';
import type { ViewMsg } from '../src/session.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;
type Welcome = Parameters<ServerToClientEvents['S2C_WELCOME']>[0];

const PINS = ['7391', '8264', '5027'];
const dirs: string[] = [];
const clients: Client[] = [];
let server: GameServer | null = null;
let seq = 0;
const mid = () => `save-${String(++seq).padStart(6, '0')}`;
const hash = (s: GameState) => createHash('sha256').update(JSON.stringify(s)).digest('hex');

afterEach(async () => {
  await kill();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** 關掉伺服器與所有連線（存檔是同步寫入，關閉時不會再補寫任何東西） */
async function kill(): Promise<void> {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
}

async function boot(dataDir: string): Promise<GameServer> {
  server = await startGameServer({ port: 0, host: '127.0.0.1', roomPin: '1234', dataDir });
  return server;
}

async function client(
  token?: string,
): Promise<{ c: Client; views: ViewMsg[]; welcomes: Welcome[] }> {
  if (!server) throw new Error('伺服器未啟動');
  const c: Client = connect(`http://127.0.0.1:${server.port}`, {
    transports: ['websocket'],
    reconnection: false,
    ...(token ? { auth: { sessionToken: token } } : {}),
  });
  clients.push(c);
  const views: ViewMsg[] = [];
  const welcomes: Welcome[] = [];
  c.on('S2C_VIEW', (v) => views.push(v));
  c.on('S2C_WELCOME', (w) => welcomes.push(w));
  await new Promise((r) => c.on('connect', () => r(null)));
  return { c, views, welcomes };
}

/** 3 人入座並開局；回傳各座位的 S2C_WELCOME（含明文 token） */
async function table(dataDir: string): Promise<{ welcomes: Welcome[]; host: Client }> {
  await boot(dataDir);
  const welcomes: Welcome[] = [];
  let host: Client | null = null;
  for (const [i, seatPin] of PINS.entries()) {
    const { c } = await client();
    host ??= c;
    const w = new Promise<Welcome>((r) => c.once('S2C_WELCOME', r));
    await c.emitWithAck('C2S_JOIN_ROOM', {
      clientMsgId: mid(),
      payload: { roomPin: '1234', nickname: `玩家${i + 1}`, seatPin },
    });
    welcomes.push(await w);
  }
  if (!host) throw new Error('沒有房主');
  await host.emitWithAck('C2S_HOST_START_GAME', { clientMsgId: mid(), payload: {} });
  return { welcomes, host };
}

const game = () => {
  const g = server?.room.game;
  if (!g) throw new Error('尚未開局');
  return g;
};

const rand = makeRand(20261217);

/** 以模擬器的合法動作推進 n 個動作；stop 成立時提早停 */
function drive(n: number, stop: (s: GameState) => boolean = () => false): number {
  let done = 0;
  while (done < n && !stop(game().state) && game().state.phase !== 'GAME_OVER') {
    const a = randomAction(game().state, rand);
    if (!a) throw new Error('沒有合法動作');
    expect(game().dispatch(a)).toMatchObject({ ok: true });
    done += 1;
  }
  return done;
}

/** 重啟到 RESUME_LOBBY，房主以原 token 歸位並按「繼續」 */
async function restart(dataDir: string, hostToken: string): Promise<void> {
  await kill();
  await boot(dataDir);
  expect(server?.room.resumeSaveId).not.toBeNull();
  const { c } = await client(hostToken);
  const r = await c.emitWithAck('C2S_HOST_RESUME_SAVE', {
    clientMsgId: mid(),
    payload: { saveId: server?.room.resumeSaveId ?? '' },
  });
  expect(r).toMatchObject({ ok: true });
  // 還原後一律暫停（§13.8），房主按繼續
  expect(game().paused).toBe(true);
  expect(
    await c.emitWithAck('C2S_HOST_PAUSE', { clientMsgId: mid(), payload: { paused: false } }),
  ).toMatchObject({ ok: true });
}

function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'tavern-saves-'));
  dirs.push(d);
  return d;
}

describe('P2-03 存檔與還原', () => {
  it('A1 跑 30 個動作後殺掉伺服器重啟 → 還原後狀態雜湊與殺掉前相同', async () => {
    const dir = tempDir();
    const { welcomes } = await table(dir);
    expect(drive(30)).toBe(30);
    const before = hash(game().state);
    const version = game().stateVersion;
    await restart(dir, welcomes[0]?.sessionToken ?? '');
    expect(hash(game().state)).toBe(before);
    expect(game().stateVersion).toBe(version);
    // 接續後還能繼續玩，且再次重啟仍一致
    drive(5);
    const again = hash(game().state);
    await restart(dir, welcomes[0]?.sessionToken ?? '');
    expect(hash(game().state)).toBe(again);
  });

  it('A2 存檔時正處於決策請求 → 還原後同一決策仍在、選項相同', async () => {
    const dir = tempDir();
    const { welcomes } = await table(dir);
    drive(500, (s) => s.pending?.kind === 'DECISION');
    const pend = game().state.pending;
    if (pend?.kind !== 'DECISION') throw new Error('500 個動作內沒有出現決策請求');
    const who = pend.request.responderPlayerId;
    const req = toDecisionRequest(game().state, who);
    await restart(dir, welcomes[0]?.sessionToken ?? '');
    expect(toDecisionRequest(game().state, who)).toEqual(req);
  });

  it('A3 寫入一半中斷（rename 前崩潰）→ 讀到上一份完整快照，不崩潰', async () => {
    const dir = tempDir();
    const { welcomes } = await table(dir);
    drive(12);
    const before = hash(game().state);
    const gameId = game().state.gameId;
    await kill();
    const d = join(dir, 'saves', gameId);
    // 模擬崩潰：暫存檔只寫了一半、動作紀錄最後一行寫到一半
    writeFileSync(join(d, 'snapshot.json.tmp'), '{"stateVersion":99,"sta');
    writeFileSync(join(d, 'meta.json.tmp'), '{"gam');
    appendFileSync(join(d, 'actions.jsonl'), '{"index":9999,"act');
    const r = restoreGame(new Storage(dir), gameId);
    if (typeof r === 'string') throw new Error(r);
    expect(hash(r.state)).toBe(before);
    await restart(dir, welcomes[0]?.sessionToken ?? '');
    expect(hash(game().state)).toBe(before);
  });

  it('A4 RESUME_LOBBY 時玩家以原 sessionToken 重連可回到原座位', async () => {
    const dir = tempDir();
    const { welcomes } = await table(dir);
    drive(3);
    const { players, turnOrder } = game().state;
    const order = turnOrder.map((id) => players[id]?.nickname);
    await kill();
    await boot(dir);
    const w = welcomes[1];
    if (!w) throw new Error('沒有第二位玩家');
    // 座位是開局時排定的順序，不是加入順序
    const { views, welcomes: back } = await client(w.sessionToken);
    const seats = server?.room.seats ?? [];
    expect(seats.map((s) => s.seatIndex)).toEqual([0, 1, 2]);
    const seatOf = (nick: string) => seats.findIndex((s) => s.nickname === nick);
    await expect
      .poll(() => back[0])
      .toMatchObject({ playerId: w.playerId, seatIndex: seatOf('玩家2') });
    await expect.poll(() => views.at(-1)?.publicView.phase).toBe('RESUME_LOBBY');
    expect(views.at(-1)?.publicView.resumeWaiting).toEqual(
      order.map((nickname, seatIndex) => ({
        seatIndex,
        nickname,
        connected: nickname === '玩家2',
      })),
    );
    // 集結中不能新入座；錯的 token 不會回到任何座位
    const stranger = await client('not-a-token');
    const r = await stranger.c.emitWithAck('C2S_JOIN_ROOM', {
      clientMsgId: mid(),
      payload: { roomPin: '1234', nickname: '路人', seatPin: '1111' },
    });
    expect(r).toMatchObject({ ok: false, code: 'INVALID' });
    // 以座位 PIN 找回座位也可以
    const lost = await client();
    const re = await lost.c.emitWithAck('C2S_RECLAIM_SEAT', {
      clientMsgId: mid(),
      payload: { seatIndex: seatOf('玩家3'), seatPin: PINS[2] ?? '' },
    });
    expect(re).toMatchObject({ ok: true });
  });

  it('A5 存檔中不含 sessionToken 與座位 PIN 明文（PIN 存雜湊）', async () => {
    const dir = tempDir();
    const { welcomes } = await table(dir);
    drive(10);
    const d = join(dir, 'saves', game().state.gameId);
    const all = readdirSync(d)
      .map((f) => readFileSync(join(d, f), 'utf8'))
      .join('\n');
    expect(all.length).toBeGreaterThan(0);
    for (const w of welcomes) expect(all).not.toContain(w.sessionToken);
    for (const pin of PINS) expect(all).not.toContain(`"${pin}"`);
    expect(all).not.toMatch(/sessionToken|seatPin/);
    const meta = JSON.parse(readFileSync(join(d, 'meta.json'), 'utf8')) as {
      seats: { pinHash: string }[];
      appVersion: string;
      engineVersion: string;
      saveFormatVersion: number;
    };
    expect(meta.seats).toHaveLength(3);
    expect(meta.seats.every((s) => /^[0-9a-f]{64}$/.test(s.pinHash))).toBe(true);
    expect(meta).toMatchObject({
      appVersion: '0.0.0',
      engineVersion: ENGINE_VERSION,
      saveFormatVersion: 1,
    });
  });
});
