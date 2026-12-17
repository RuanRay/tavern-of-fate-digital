import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { io as connect, type Socket } from 'socket.io-client';
import { makeRand, randomAction } from '@tavern/game-rules';
import {
  C2S_PAYLOADS,
  DEFAULT_HOUSE_RULES,
  type ClientToServerEvents,
  type GameResult,
  type PlayerRecordSummary,
  type ServerToClientEvents,
} from '@tavern/protocol';
import { startGameServer, type GameServer } from '../src/server.ts';
import { MIGRATIONS } from '../src/storage/migrations/index.ts';
import { RecordsDb, migrate } from '../src/storage/records.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const dirs: string[] = [];
const clients: Client[] = [];
let server: GameServer | null = null;
let seq = 0;
const mid = () => `recd-${String(++seq).padStart(6, '0')}`;
const PROFILES = ['prof-a', 'prof-b', 'prof-c'];

afterEach(async () => {
  await kill();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function kill(): Promise<void> {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
}

function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'tavern-rec-'));
  dirs.push(d);
  return d;
}

async function boot(dataDir: string): Promise<GameServer> {
  server = await startGameServer({
    port: 0,
    host: '127.0.0.1',
    roomPin: '1234',
    dataDir,
    endCountdownMs: 30,
  });
  return server;
}

async function client(): Promise<Client> {
  if (!server) throw new Error('伺服器未啟動');
  const c: Client = connect(`http://127.0.0.1:${server.port}`, {
    transports: ['websocket'],
    reconnection: false,
  });
  clients.push(c);
  await new Promise((r) => c.on('connect', () => r(null)));
  return c;
}

/** 3 人（各帶 profileId）入座 */
async function seat(): Promise<Client[]> {
  const out: Client[] = [];
  for (const [i, profileId] of PROFILES.entries()) {
    const c = await client();
    await c.emitWithAck('C2S_JOIN_ROOM', {
      clientMsgId: mid(),
      payload: { roomPin: '1234', nickname: `玩家${i + 1}`, seatPin: '0000', profileId },
    });
    out.push(c);
  }
  return out;
}

const game = () => {
  const g = server?.room.game;
  if (!g) throw new Error('尚未開局');
  return g;
};

/** 房主開局、推進若干步後提前結束，等 S2C_GAME_OVER */
async function playOne(players: Client[], steps: number, seed: number): Promise<GameResult> {
  const [host] = players;
  if (!host) throw new Error('沒有房主');
  await host.emitWithAck('C2S_HOST_START_GAME', { clientMsgId: mid(), payload: {} });
  const rand = makeRand(seed);
  for (let i = 0; i < steps && game().state.phase !== 'GAME_OVER'; i++) {
    const a = randomAction(game().state, rand);
    if (a) game().dispatch(a);
  }
  const over = new Promise<GameResult>((r) => host.once('S2C_GAME_OVER', r));
  if (game().state.phase !== 'GAME_OVER')
    await host.emitWithAck('C2S_HOST_END_GAME', {
      clientMsgId: mid(),
      payload: { confirm: 'END' },
    });
  return over;
}

async function mine(c: Client): Promise<PlayerRecordSummary> {
  const got = new Promise<PlayerRecordSummary>((r) => c.once('S2C_MY_RECORDS', r));
  expect(
    await c.emitWithAck('C2S_GET_MY_RECORDS', { clientMsgId: mid(), payload: {} }),
  ).toMatchObject({ ok: true });
  return got;
}

describe('P2-17 跨局資料 SQLite', () => {
  it('A1 一局結束後每位玩家戰績＋1，含勝負、喝酒、對決勝敗', async () => {
    await boot(tempDir());
    const players = await seat();
    await playOne(players, 300, 11);
    const s = game().state;
    const ids = s.turnOrder;
    for (const [i, c] of players.entries()) {
      const r = await mine(c);
      const pid = `p${i + 1}`;
      const st = s.stats.perPlayer[pid];
      expect(ids).toContain(pid);
      expect(r).toMatchObject({
        profileId: PROFILES[i],
        nickname: `玩家${i + 1}`,
        games: 1,
        wins: s.result?.winnerIds.includes(pid) ? 1 : 0,
        totalDrinks: st?.drinks ?? 0,
        duelsWon: st?.duelsWon ?? 0,
        duelsLost: st?.duelsLost ?? 0,
      });
      expect(r.recent).toHaveLength(1);
      expect(r.recent[0]).toMatchObject({ gameId: s.gameId, playerCount: 3 });
    }
    // 第二局：各＋1
    await playOne(players, 50, 12);
    for (const c of players) expect((await mine(c)).games).toBe(2);
  }, 30_000); // 兩局各推進數百步

  it('A1 同一份玩家資料不能同時坐兩個座位', async () => {
    await boot(tempDir());
    await seat();
    const dup = await client();
    const join = (profileId: string) =>
      dup.emitWithAck('C2S_JOIN_ROOM', {
        clientMsgId: mid(),
        payload: { roomPin: '1234', nickname: '重複', seatPin: '0000', profileId },
      });
    expect(await join('prof-a')).toMatchObject({ ok: false, code: 'INVALID' });
    expect(server?.room.seats).toHaveLength(3);
    expect(await join('prof-d')).toMatchObject({ ok: true });
  });

  it('A2 玩家刪除自己的戰績後查詢為空，他人不受影響', async () => {
    await boot(tempDir());
    const players = await seat();
    await playOne(players, 100, 3);
    const [a, b] = players;
    if (!a || !b) throw new Error('座位不足');
    const before = await mine(b);
    expect(
      await a.emitWithAck('C2S_DELETE_MY_RECORDS', { clientMsgId: mid(), payload: {} }),
    ).toMatchObject({ ok: true });
    expect(await mine(a)).toMatchObject({ games: 0, wins: 0, recent: [] });
    expect(await mine(b)).toEqual(before);
  });

  it('A3 清除全部戰績必須 confirm="CLEAR"，非房主 FORBIDDEN', async () => {
    await boot(tempDir());
    const players = await seat();
    await playOne(players, 100, 4);
    const [host, other] = players;
    if (!host || !other) throw new Error('座位不足');
    expect(
      await other.emitWithAck('C2S_HOST_CLEAR_ALL_RECORDS', {
        clientMsgId: mid(),
        payload: { confirm: 'CLEAR' },
      }),
    ).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    // confirm 不是 "CLEAR" 的訊息在 Zod 校驗就被擋下（管線回 INVALID「格式錯誤」）
    expect(C2S_PAYLOADS.C2S_HOST_CLEAR_ALL_RECORDS.safeParse({ confirm: 'clear' }).success).toBe(
      false,
    );
    expect((await mine(other)).games).toBe(1);
    expect(
      await host.emitWithAck('C2S_HOST_CLEAR_ALL_RECORDS', {
        clientMsgId: mid(),
        payload: { confirm: 'CLEAR' },
      }),
    ).toMatchObject({ ok: true });
    for (const c of players) expect((await mine(c)).games).toBe(0);
  });

  it('A4 空資料庫自動建表；schema_version=1 的資料庫能遷移到最新版並先備份', () => {
    const dir = tempDir();
    const db = new RecordsDb(dir);
    expect(db.schemaVersion()).toBe(MIGRATIONS.at(-1)?.version);
    db.close();
    expect(existsSync(join(dir, 'tavern.db.bak'))).toBe(false); // 新建不需備份

    // 以 v1 建立並放入資料，再用「v1＋假想的 v2」遷移
    const file = join(dir, 'v1.db');
    const v1 = MIGRATIONS.filter((m) => m.version === 1);
    const old = new DatabaseSync(file);
    migrate(old, null, v1);
    old
      .prepare('INSERT INTO player_profiles VALUES (?, ?, ?, ?, ?, ?)')
      .run('prof-x', '老玩家', null, null, 1, 2);
    old.close();

    const v2 = { version: 2, sql: 'ALTER TABLE player_profiles ADD COLUMN note TEXT' };
    const db2 = new DatabaseSync(file);
    migrate(db2, file, [...v1, v2]);
    expect(db2.prepare('SELECT version FROM schema_version').get()).toEqual({ version: 2 });
    expect(db2.prepare('SELECT nickname, note FROM player_profiles').get()).toEqual({
      nickname: '老玩家',
      note: null,
    });
    db2.close();
    expect(existsSync(`${file}.bak`)).toBe(true);
  });

  it('A5 房規預設：房主改房規後下次開房帶入', async () => {
    const dir = tempDir();
    await boot(dir);
    const rules = {
      ...DEFAULT_HOUSE_RULES,
      penaltyTheme: 'PURE_BOARDGAME',
      decisionTimeoutSec: 45,
    } as const;
    expect(server?.room.houseRules).toEqual(DEFAULT_HOUSE_RULES);
    // 改房規的大廳指令在 P2-28；這裡直接設定房間的房規
    if (server) server.room.houseRules = rules;
    const players = await seat();
    await players[0]?.emitWithAck('C2S_HOST_START_GAME', { clientMsgId: mid(), payload: {} });
    expect(game().state.houseRules).toEqual(rules);
    await kill();

    await boot(dir);
    expect(server?.room.houseRules).toEqual(rules);
  });
});
