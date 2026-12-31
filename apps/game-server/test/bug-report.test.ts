import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { io as connect, type Socket } from 'socket.io-client';
import { makeRand, randomAction } from '@tavern/game-rules';
import type { ClientToServerEvents, ServerToClientEvents } from '@tavern/protocol';
import { startGameServer, type GameServer } from '../src/server.ts';
import { Storage } from '../src/storage/index.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const SIM = new URL('../../../tools/simulator/', import.meta.url);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]).toString('base64');
const SEED = [987654321, 123456789, 555555555, 42424242];

let server: GameServer | null = null;
let dir = '';
let clock = 1_000_000;
let received = '';
const clients: Client[] = [];
let seq = 0;
const env = <P>(payload: P) => ({ clientMsgId: `bug-${String(++seq).padStart(6, '0')}`, payload });

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
  rmSync(dir, { recursive: true, force: true });
});

async function client(auth: Record<string, string> = {}): Promise<Client> {
  const c: Client = connect(`http://127.0.0.1:${server?.port}`, {
    transports: ['websocket'],
    reconnection: false,
    auth,
  });
  clients.push(c);
  c.onAny((...args: unknown[]) => (received += JSON.stringify(args)));
  await new Promise((r) => c.on('connect', () => r(null)));
  return c;
}

const game = () => {
  const g = server?.room.game;
  if (!g) throw new Error('尚未開局');
  return g;
};
const rand = makeRand(3);
function play(steps: number): void {
  for (let i = 0; i < steps; i++) {
    const a = randomAction(game().state, rand);
    if (!a) throw new Error('沒有合法動作');
    expect(game().dispatch(a)).toMatchObject({ ok: true });
  }
}

async function table(): Promise<{ host: Client; screen: Client; requests: string[] }> {
  dir = mkdtempSync(join(tmpdir(), 'tavern-bug-'));
  received = '';
  clock = 1_000_000;
  server = await startGameServer({
    port: 0,
    host: '127.0.0.1',
    roomPin: '1234',
    seed: SEED,
    decisionTimeoutMs: 600_000,
    dataDir: dir,
    now: () => clock,
  });
  const screen = await client({ screenKey: server.screenKey });
  const requests: string[] = [];
  screen.on('S2C_SCREEN_SNAPSHOT_REQUEST', (r) => requests.push(r.reportId));
  const phones: Client[] = [];
  for (let i = 0; i < 3; i++) {
    const c = await client();
    await c.emitWithAck(
      'C2S_JOIN_ROOM',
      env({ roomPin: '1234', nickname: `玩家${i + 1}`, seatPin: '0000' }),
    );
    phones.push(c);
  }
  const host = phones[0] as Client;
  await host.emitWithAck('C2S_HOST_START_GAME', env({}));
  return { host, screen, requests };
}

const reports = () => readdirSync(join(dir, 'reports'));
const file = (name: string) => join(dir, 'reports', reports()[0] ?? '', name);
const json = (name: string) => JSON.parse(readFileSync(file(name), 'utf8')) as unknown;
const report = (host: Client, screenshotPng?: string) =>
  host.emitWithAck(
    'C2S_BUG_REPORT',
    env({ description: '卡住了', ...(screenshotPng ? { screenshotPng } : {}) }),
  );

describe('P2-23 一鍵回報問題', () => {
  it('A1 報告資料夾包含 §15.4 第 3 點所列全部項目', async () => {
    const { host, screen, requests } = await table();
    play(10);
    const before = { version: game().stateVersion, state: game().state };
    expect(await report(host, PNG)).toMatchObject({ ok: true });
    await expect.poll(() => requests.length).toBe(1);
    const reportId = requests[0] ?? '';
    expect(
      await screen.emitWithAck('C2S_SCREEN_SNAPSHOT', env({ reportId, screenshotPng: PNG })),
    ).toMatchObject({ ok: true });
    // 不中斷遊戲、不寫進動作紀錄
    expect(game().stateVersion).toBe(before.version);
    expect(json('report.json')).toMatchObject({
      description: '卡住了',
      reporter: { nickname: '玩家1' },
      appVersion: expect.any(String) as string,
      engineVersion: expect.any(String) as string,
      screenshots: { mobile: 'OK', screen: 'OK' },
    });
    expect(json('initial.json')).toMatchObject({ seed: SEED, from: 0 });
    expect(json('snapshot.json')).toMatchObject({ state: before.state });
    expect(readFileSync(file('actions.jsonl'), 'utf8').trim().split('\n')).toHaveLength(10);
    expect(json('events.json')).toHaveProperty('public');
    expect(Array.isArray(json('logs.json'))).toBe(true);
    expect(json('devices.json')).toContainEqual(
      expect.objectContaining({ role: 'SCREEN', connected: true }),
    );
    expect(existsSync(file('mobile.png'))).toBe(true);
    expect(existsSync(file('screen.png'))).toBe(true);
  });

  it('慢的大螢幕 9 秒才回：截圖照收', async () => {
    const { host, screen, requests } = await table();
    expect(await report(host)).toMatchObject({ ok: true });
    await expect.poll(() => requests.length).toBe(1);
    clock += 9000;
    expect(
      await screen.emitWithAck(
        'C2S_SCREEN_SNAPSHOT',
        env({ reportId: requests[0] ?? '', screenshotPng: PNG }),
      ),
    ).toMatchObject({ ok: true });
    expect(json('report.json')).toMatchObject({ screenshots: { screen: 'OK' } });
  });

  it('A2 大螢幕 10 秒沒回：報告照寫，截圖欄標示缺', async () => {
    const { host, screen, requests } = await table();
    expect(await report(host)).toMatchObject({ ok: true });
    await expect.poll(() => requests.length).toBe(1);
    clock += 10_001;
    expect(
      await screen.emitWithAck(
        'C2S_SCREEN_SNAPSHOT',
        env({ reportId: requests[0] ?? '', screenshotPng: PNG }),
      ),
    ).toMatchObject({ ok: false });
    expect(json('report.json')).toMatchObject({
      screenshots: { mobile: 'MISSING', screen: 'MISSING' },
    });
  });

  it('A3 sim --replay 重播到回報當下，狀態雜湊相同', async () => {
    const { host } = await table();
    play(25);
    await report(host);
    const require = createRequire(new URL('package.json', SIM));
    const out = execFileSync(
      process.execPath,
      [
        require.resolve('tsx/cli'),
        fileURLToPath(new URL('src/main.ts', SIM)),
        '--replay',
        join(dir, 'reports', reports()[0] ?? ''),
      ],
      { cwd: fileURLToPath(SIM), encoding: 'utf8' },
    );
    expect(out).toContain('已重現回報當下的狀態');
  });

  it('A4 外洩：種子不出現在任何 emit 中', async () => {
    const { host } = await table();
    play(5);
    await report(host);
    await host.emitWithAck('C2S_GET_FULL_LOG', env({}));
    expect(received).toContain('S2C_SCREEN_SNAPSHOT_REQUEST');
    for (const n of SEED) expect(received).not.toContain(String(n));
  });

  it('A5 報告適用保留天數清理', async () => {
    const { host } = await table();
    await report(host);
    const storage = new Storage(dir);
    storage.cleanup(clock + 1);
    expect(reports()).toHaveLength(1);
    storage.cleanup(clock + 91 * 24 * 60 * 60 * 1000);
    expect(reports()).toHaveLength(0);
  });
});
