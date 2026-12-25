import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import {
  C2S_PAYLOADS,
  type C2SEventName,
  type C2SPayload,
  type ClientToServerEvents,
  type CommandResult,
  type ServerToClientEvents,
} from '@tavern/protocol';
import { startGameServer, type GameServer } from '../src/server.ts';
import { RecordsDb, type GameResultRow, type ResultPlayer } from '../src/storage/records.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const clients: Client[] = [];
let server: GameServer | null = null;
let dir = '';
let clock = 1_000_000;
let seq = 0;

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
  rmSync(dir, { recursive: true, force: true });
});

const player = (profileId: string): ResultPlayer => ({
  profileId,
  nickname: profileId,
  seatIndex: 0,
  roleId: 'ranger',
  won: true,
  rank: 1,
  finalScore: 1,
  hp: 1,
  crystals: 0,
  taverns: 0,
  deaths: 0,
  blackouts: 0,
  drinks: 2,
  duelsWon: 0,
  duelsLost: 0,
  autoPiloted: false,
});

const result = (gameId: string, ...ids: string[]): GameResultRow => ({
  gameId,
  startedAt: 0,
  endedAt: 1,
  victoryType: 'EARLY_END',
  durationMs: 1,
  houseRules: {} as GameResultRow['houseRules'],
  players: ids.map(player),
});

/** 先寫入戰績，再啟動伺服器 */
async function boot(...rows: GameResultRow[]): Promise<void> {
  dir = mkdtempSync(join(tmpdir(), 'tavern-link-'));
  const db = new RecordsDb(dir);
  for (const r of rows) db.writeResult(r);
  db.close();
  server = await startGameServer({
    port: 0,
    host: '127.0.0.1',
    roomPin: '1234',
    dataDir: dir,
    now: () => clock,
  });
}

async function phone(profileId?: string): Promise<Client> {
  if (!server) throw new Error('伺服器未啟動');
  const c: Client = connect(`http://127.0.0.1:${server.port}`, {
    transports: ['websocket'],
    reconnection: false,
    auth: profileId ? { profileId } : {},
  });
  clients.push(c);
  await new Promise((r) => c.on('connect', () => r(null)));
  return c;
}

function send<E extends C2SEventName>(
  c: Client,
  event: E,
  payload: C2SPayload<E>,
): Promise<CommandResult> {
  expect(C2S_PAYLOADS[event].safeParse(payload).success).toBe(true);
  const msg = { clientMsgId: `link-${String(++seq).padStart(6, '0')}`, payload };
  return (c.emitWithAck as (e: string, m: unknown) => Promise<CommandResult>).call(c, event, msg);
}

const next = <E extends keyof ServerToClientEvents>(c: Client, event: E) =>
  new Promise<Parameters<ServerToClientEvents[E]>[0]>((r) => {
    (c.once as (e: string, f: (p: never) => void) => void).call(c, event, r);
  });

async function records(c: Client) {
  const got = next(c, 'S2C_MY_RECORDS');
  await send(c, 'C2S_GET_MY_RECORDS', {});
  return got;
}

async function transferCode(c: Client): Promise<string> {
  const got = next(c, 'S2C_PROFILE_TRANSFER_CODE');
  expect(await send(c, 'C2S_CREATE_PROFILE_TRANSFER', {})).toMatchObject({ ok: true });
  return (await got).code;
}

async function handles(c: Client) {
  const got = next(c, 'S2C_PROFILE_LIST');
  await send(c, 'C2S_LIST_PROFILES', {});
  return (await got).profiles;
}

async function handleOf(c: Client, nickname: string): Promise<string> {
  const p = (await handles(c)).find((x) => x.nickname === nickname);
  if (!p) throw new Error(`清單沒有 ${nickname}`);
  return p.profileId;
}

describe('P2-19 換手機接上戰績', () => {
  it('A1 轉移碼接上後新 profileId 看到舊戰績；碼只能用一次、10 分鐘有效', async () => {
    await boot(result('g1', 'old'));
    const oldPhone = await phone('old');
    const code = await transferCode(oldPhone);
    const fresh = await phone();
    const linked = next(fresh, 'S2C_PROFILE_LINKED');
    expect(await send(fresh, 'C2S_LINK_PROFILE', { transferCode: code })).toMatchObject({
      ok: true,
    });
    expect(await linked).toMatchObject({ profileId: 'old', mergedGames: 0 });
    expect(await records(fresh)).toMatchObject({ profileId: 'old', games: 1 });
    const other = await phone();
    expect(await send(other, 'C2S_LINK_PROFILE', { transferCode: code })).toMatchObject({
      ok: false,
    });
    const late = await transferCode(oldPhone);
    clock += 10 * 60_000 + 1;
    expect(await send(other, 'C2S_LINK_PROFILE', { transferCode: late })).toMatchObject({
      ok: false,
    });
  });

  it('A2 PIN 接上看到舊戰績；清單不露出 profileId；錯 5 次鎖定 10 分鐘', async () => {
    await boot(result('g1', 'old'));
    const oldPhone = await phone('old');
    await send(oldPhone, 'C2S_SET_PROFILE_PIN', { profilePin: '4321' });
    expect((await records(oldPhone)).hasPin).toBe(true);
    const first = await phone();
    const h = await handleOf(first, 'old');
    expect(h).not.toBe('old');
    // 換連線繼續猜也一樣鎖住（鎖在玩家資料上）
    for (let i = 0; i < 5; i++) {
      const c = await phone();
      await send(c, 'C2S_LINK_PROFILE', { profileId: h, profilePin: '0000' });
    }
    const right = { profileId: h, profilePin: '4321' };
    expect(await send(first, 'C2S_LINK_PROFILE', right)).toMatchObject({ ok: false });
    clock += 10 * 60_000 + 1;
    expect(await send(first, 'C2S_LINK_PROFILE', right)).toMatchObject({ ok: true });
    expect(await records(first)).toMatchObject({ profileId: 'old', games: 1 });
  });

  it('A3 合併：同一 gameId 的戰績只算一次，新手機那份刪除', async () => {
    await boot(result('g1', 'old', 'mine'), result('g2', 'mine'));
    const code = await transferCode(await phone('old'));
    const fresh = await phone('mine');
    const linked = next(fresh, 'S2C_PROFILE_LINKED');
    await send(fresh, 'C2S_LINK_PROFILE', { transferCode: code });
    expect(await linked).toMatchObject({ profileId: 'old', mergedGames: 1 });
    expect(await records(fresh)).toMatchObject({ games: 2, totalDrinks: 4 });
    expect((await records(await phone('mine'))).games).toBe(0);
  });

  it('A4 不接上：新手機戰績為空，舊資料不受影響', async () => {
    await boot(result('g1', 'old'));
    expect((await records(await phone('new'))).games).toBe(0);
    expect((await records(await phone('old'))).games).toBe(1);
  });

  it('A5 房主重設他人 PIN：僅房主、非遊戲中', async () => {
    await boot(result('g1', 'old'));
    await send(await phone('old'), 'C2S_SET_PROFILE_PIN', { profilePin: '4321' });
    const players: Client[] = [];
    for (const n of ['a', 'b', 'c']) {
      const c = await phone(n);
      await send(c, 'C2S_JOIN_ROOM', {
        roomPin: '1234',
        nickname: n,
        seatPin: '0000',
        profileId: n,
      });
      players.push(c);
    }
    const [host, guest] = players;
    if (!host || !guest) throw new Error('沒有玩家');
    const h = await handleOf(host, 'old');
    const reset = { profileId: h, newPin: '9999' };
    expect(await send(guest, 'C2S_HOST_RESET_PROFILE_PIN', reset)).toMatchObject({ ok: false });
    expect(await send(host, 'C2S_HOST_RESET_PROFILE_PIN', reset)).toMatchObject({ ok: true });
    expect(server?.room.notices.at(-1)).toMatchObject({
      kind: 'PIN_RESET',
      text: expect.stringContaining('戰績 PIN 已被房主重設') as string,
    });
    await send(host, 'C2S_HOST_START_GAME', {});
    expect(await send(host, 'C2S_HOST_RESET_PROFILE_PIN', reset)).toMatchObject({ ok: false });
    // 遊戲中也不能接上
    const late = await phone();
    expect(
      await send(late, 'C2S_LINK_PROFILE', { profileId: h, profilePin: '9999' }),
    ).toMatchObject({ ok: false });
  });

  it('A5 兩個座位不能是同一份玩家資料', async () => {
    await boot(result('g1', 'old'));
    const a = await phone('old');
    await send(a, 'C2S_JOIN_ROOM', {
      roomPin: '1234',
      nickname: 'a',
      seatPin: '0000',
      profileId: 'old',
    });
    const code = await transferCode(a);
    const b = await phone('b');
    await send(b, 'C2S_JOIN_ROOM', {
      roomPin: '1234',
      nickname: 'b',
      seatPin: '0000',
      profileId: 'b',
    });
    expect(await send(b, 'C2S_LINK_PROFILE', { transferCode: code })).toMatchObject({ ok: false });
  });
});
