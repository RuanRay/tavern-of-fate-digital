import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, renameSync, rmdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import { makeRand, randomAction } from '@tavern/game-rules';
import type { ClientToServerEvents, ServerToClientEvents } from '@tavern/protocol';
import { restoreGame } from '../src/saves.ts';
import { startGameServer, type GameServer } from '../src/server.ts';
import { Storage } from '../src/storage/index.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

let server: GameServer | null = null;
let dir = '';
const clients: Client[] = [];
let seq = 0;
const env = <P>(payload: P) => ({ clientMsgId: `disk-${String(++seq).padStart(6, '0')}`, payload });

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
  rmSync(dir, { recursive: true, force: true });
});

async function start(minFreeBytes = 0) {
  dir = mkdtempSync(join(tmpdir(), 'tavern-disk-'));
  server = await startGameServer({
    port: 0,
    host: '127.0.0.1',
    roomPin: '1234',
    seed: [5, 6, 7, 8],
    decisionTimeoutMs: 600_000,
    dataDir: dir,
    minFreeBytes,
  });
  const phones: Client[] = [];
  for (let i = 0; i < 3; i++) {
    const c: Client = connect(`http://127.0.0.1:${server.port}`, {
      transports: ['websocket'],
      reconnection: false,
    });
    clients.push(c);
    await new Promise((r) => c.on('connect', () => r(null)));
    await c.emitWithAck(
      'C2S_JOIN_ROOM',
      env({ roomPin: '1234', nickname: `玩家${i + 1}`, seatPin: '0000' }),
    );
    phones.push(c);
  }
  await phones[0]?.emitWithAck('C2S_HOST_START_GAME', env({}));
}

const game = () => {
  const g = server?.room.game;
  if (!g) throw new Error('尚未開局');
  return g;
};
const warning = () => game().view(null).publicView.storageWarning;
const rand = makeRand(3);
function step(): void {
  const a = randomAction(game().state, rand);
  if (!a) throw new Error('沒有合法動作');
  expect(game().dispatch(a)).toMatchObject({ ok: true });
}

describe('§13.7 磁碟保護', () => {
  it('寫入失敗時遊戲照常進行並提示；恢復後存檔可完整讀回', async () => {
    await start();
    for (let i = 0; i < 5; i++) step();
    expect(warning()).toBeUndefined();
    const save = join(dir, 'saves', game().state.gameId);
    // 用同名資料夾擋住紀錄檔與快照的暫存檔
    renameSync(join(save, 'actions.jsonl'), join(save, 'actions.bak'));
    mkdirSync(join(save, 'actions.jsonl'));
    mkdirSync(join(save, 'snapshot.json.tmp'));
    for (let i = 0; i < 5; i++) step();
    expect(warning()).toBe('SAVE_FAILED');
    rmdirSync(join(save, 'actions.jsonl'));
    rmdirSync(join(save, 'snapshot.json.tmp'));
    renameSync(join(save, 'actions.bak'), join(save, 'actions.jsonl'));
    for (let i = 0; i < 5; i++) step();
    expect(warning()).toBeUndefined();
    const restored = restoreGame(new Storage(dir), game().state.gameId);
    if (typeof restored === 'string') throw new Error(restored);
    expect(restored.state).toEqual(game().state);
  });

  it('可用空間低於門檻時提示', async () => {
    await start(Number.MAX_SAFE_INTEGER);
    expect(warning()).toBe('LOW_DISK');
  });
});
