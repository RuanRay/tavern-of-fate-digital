import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import { makeRand, randomAction, type GameState } from '@tavern/game-rules';
import type { ClientToServerEvents, ServerToClientEvents } from '@tavern/protocol';
import { listSaves, restoreGame } from '../src/saves.ts';
import { startGameServer, type GameServer } from '../src/server.ts';
import { Storage, type SaveMeta } from '../src/storage/index.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const SAMPLE = new URL(
  '../../../packages/game-rules/test/fixtures/saves/v3-sample.json',
  import.meta.url,
);
const NOTE = '此存檔來自舊版本，將從最近的回合開始繼續';

let server: GameServer | null = null;
const dirs: string[] = [];
const clients: Client[] = [];
let seq = 0;
const env = <P>(payload: P) => ({ clientMsgId: `old-${String(++seq).padStart(6, '0')}`, payload });
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), 'tavern-old-'));
  dirs.push(d);
  return d;
};

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** 用樣本狀態寫一個舊版引擎的存檔 */
function oldSave(dir: string, state: unknown): Storage {
  const storage = new Storage(dir);
  const meta: SaveMeta = {
    gameId: 'old',
    createdAt: 1,
    updatedAt: 2,
    status: 'IN_PROGRESS',
    players: [{ nickname: '玩家1', roleId: 'RANGER' }],
    round: 1,
    appVersion: '0.0.0',
    engineVersion: '0.9.0',
    saveFormatVersion: 1,
    seats: [],
  };
  storage.writeSnapshot(meta, { state, stateVersion: 7, actionCount: 1 });
  storage.appendAction('old', { index: 0, at: 1, action: { type: 'NONE' } }, 2);
  // 快照之後的紀錄：舊版引擎寫的，不能重播
  storage.appendAction('old', { index: 1, at: 2, action: { type: 'NONE' } }, 2);
  return storage;
}

async function boot(dataDir: string): Promise<GameServer> {
  server = await startGameServer({ port: 0, host: '127.0.0.1', roomPin: '1234', dataDir });
  return server;
}

async function client(token?: string): Promise<Client> {
  const c: Client = connect(`http://127.0.0.1:${server?.port}`, {
    transports: ['websocket'],
    reconnection: false,
    ...(token ? { auth: { sessionToken: token } } : {}),
  });
  clients.push(c);
  await new Promise((r) => c.on('connect', () => r(null)));
  return c;
}

const game = () => {
  const g = server?.room.game;
  if (!g) throw new Error('尚未開局');
  return g;
};
const rand = makeRand(3);
function step(): void {
  const a = randomAction(game().state, rand);
  if (!a) throw new Error('沒有合法動作');
  expect(game().dispatch(a)).toMatchObject({ ok: true });
}

describe('P2-24 讀舊版存檔', () => {
  it('A1 舊 engineVersion 的樣本存檔：只讀快照、不重播', () => {
    const sample = JSON.parse(readFileSync(SAMPLE, 'utf8')) as GameState;
    const storage = oldSave(tempDir(), sample);
    const r = restoreGame(storage, 'old');
    if (typeof r === 'string') throw new Error(r);
    expect(r).toMatchObject({ migrated: true, actionCount: 1, stateVersion: 7 });
    expect(r.state).toEqual(sample);
    expect(listSaves(storage)[0]).toMatchObject({ status: 'OK' });
  });

  it('A2 損毀存檔：清單標示無法讀取與原因，不自動刪除', () => {
    const dir = tempDir();
    const storage = oldSave(dir, { schemaVersion: 99 });
    expect(listSaves(storage)[0]).toMatchObject({
      status: 'UNREADABLE',
      reason: expect.stringContaining('較新版本') as string,
    });
    writeFileSync(join(dir, 'saves', 'old', 'snapshot.json'), '{"sta');
    expect(listSaves(storage)[0]).toMatchObject({
      status: 'UNREADABLE',
      reason: '存檔損毀或不存在',
    });
    expect(storage.cleanup(3)).toEqual([]);
    expect(existsSync(join(dir, 'saves', 'old'))).toBe(true);
  });

  it('A3 接續舊版存檔：全員收到提示、第一步撤銷被拒、之後仍讀得回來', async () => {
    const dir = tempDir();
    await boot(dir);
    const tokens: string[] = [];
    let host: Client | undefined;
    for (let i = 0; i < 3; i++) {
      const c = await client();
      host ??= c;
      c.on('S2C_WELCOME', (w) => tokens.push(w.sessionToken));
      await c.emitWithAck(
        'C2S_JOIN_ROOM',
        env({ roomPin: '1234', nickname: `玩家${i + 1}`, seatPin: '0000' }),
      );
    }
    await host?.emitWithAck('C2S_HOST_START_GAME', env({}));
    for (let i = 0; i < 12; i++) step();
    const { gameId } = game().state;
    for (const c of clients.splice(0)) c.close();
    await server?.close();
    const metaFile = join(dir, 'saves', gameId, 'meta.json');
    const meta = JSON.parse(readFileSync(metaFile, 'utf8')) as SaveMeta;
    writeFileSync(metaFile, JSON.stringify({ ...meta, engineVersion: '0.9.0' }));

    await boot(dir);
    const back = await client(tokens[0]);
    expect(await back.emitWithAck('C2S_HOST_RESUME_SAVE', env({ saveId: gameId }))).toMatchObject({
      ok: true,
    });
    expect(game().view(null).publicView.log.at(-1)?.text).toBe(NOTE);
    expect(
      game()
        .view(game().state.turnOrder[0] ?? null)
        .publicView.log.at(-1)?.text,
    ).toBe(NOTE);
    await back.emitWithAck('C2S_HOST_PAUSE', env({ paused: false }));
    step();
    expect(await back.emitWithAck('C2S_HOST_UNDO', env({}))).toMatchObject({
      ok: false,
      message: expect.stringContaining('遷移後') as string,
    });
    for (let i = 0; i < 3; i++) step();
    const r = restoreGame(new Storage(dir), gameId);
    if (typeof r === 'string') throw new Error(r);
    expect(r.state).toEqual(game().state);
  });
});
