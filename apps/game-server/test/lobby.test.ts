import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import { createGame } from '@tavern/game-rules';
import {
  DEFAULT_HOUSE_RULES,
  type C2SEventName,
  type ClientToServerEvents,
  type CommandResult,
  type ServerToClientEvents,
} from '@tavern/protocol';
import { Recorder } from '../src/saves.ts';
import { startGameServer, type GameServer, type GameServerOptions } from '../src/server.ts';
import type { ViewMsg } from '../src/session.ts';
import { Storage } from '../src/storage/index.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;
interface Conn {
  c: Client;
  pid: string;
  token: string;
  views: ViewMsg[];
  /** 收到的全部訊息（外洩掃描用） */
  inbox: { event: string; args: unknown[] }[];
}

const ROOM_PIN = '7391';
const SEAT_PIN = '8264';
const PICK = { ...DEFAULT_HOUSE_RULES, roleMode: 'PICK' } as const;
const clients: Client[] = [];
const dirs: string[] = [];
let server: GameServer | null = null;
let seq = 0;
const mid = () => `lobb-${String(++seq).padStart(6, '0')}`;

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const srv = () => {
  if (!server) throw new Error('伺服器未啟動');
  return server;
};

async function boot(extra: Partial<GameServerOptions> = {}): Promise<void> {
  server = await startGameServer({
    port: 0,
    host: '127.0.0.1',
    roomPin: ROOM_PIN,
    lanCandidates: [
      { interfaceName: 'wifi', address: '192.168.1.10', recommended: true },
      { interfaceName: 'other', address: '100.64.0.2', recommended: false },
    ],
    mobilePort: 5174,
    ...extra,
  });
}

async function open(auth: Record<string, string> = {}): Promise<Conn> {
  const c: Client = connect(`http://127.0.0.1:${srv().port}`, {
    transports: ['websocket'],
    reconnection: false,
    auth,
  });
  clients.push(c);
  const conn: Conn = { c, pid: '', token: '', views: [], inbox: [] };
  c.onAny((event: string, ...args: unknown[]) => conn.inbox.push({ event, args }));
  c.on('S2C_VIEW', (v) => conn.views.push(v));
  c.on('S2C_WELCOME', (w) => {
    conn.pid = w.playerId;
    conn.token = w.sessionToken;
  });
  await new Promise((r) => c.on('connect', () => r(null)));
  return conn;
}

async function until(cond: () => boolean, what = '條件'): Promise<void> {
  const end = Date.now() + 4000;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`等待逾時：${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

const send = (p: Conn, event: C2SEventName, payload: unknown): Promise<CommandResult> =>
  (p.c as Socket).emitWithAck(event, { clientMsgId: mid(), payload });

async function sit(nickname: string): Promise<Conn> {
  const p = await open();
  expect(
    await send(p, 'C2S_JOIN_ROOM', { roomPin: ROOM_PIN, nickname, seatPin: SEAT_PIN }),
  ).toMatchObject({ ok: true });
  return p;
}

async function table(n: number): Promise<[Conn, Conn, ...Conn[]]> {
  const out: Conn[] = [];
  for (let i = 1; i <= n; i++) out.push(await sit(`玩家${i}`));
  const [a, b, ...rest] = out;
  if (!a || !b) throw new Error('至少 2 人');
  return [a, b, ...rest];
}

const last = (p: Conn) => p.views.at(-1);
const lobby = (p: Conn) => last(p)?.publicView.lobby;
/** 等這些連線都收到目前版本的大廳投影 */
const synced = (...ps: Conn[]) =>
  until(() => ps.every((p) => last(p)?.stateVersion === srv().room.viewVersion), '大廳投影');
const update = (p: Conn, payload: unknown) => send(p, 'C2S_HOST_UPDATE_LOBBY', payload);
const pick = (p: Conn, roleId: string | null) => send(p, 'C2S_PICK_ROLE', { roleId });

describe('P2-28 伺服器大廳', () => {
  it('A1 每次入座、斷線，所有連線都收到版本遞增的大廳投影', async () => {
    await boot();
    const screen = await open({ screenKey: srv().screenKey });
    await until(() => screen.views.length === 1, '大螢幕連上就收到');
    expect(last(screen)?.publicView).toMatchObject({ phase: 'LOBBY', game: null });
    expect(lobby(screen)?.seats).toEqual([]);
    const all: Conn[] = [screen];
    for (let n = 1; n <= 4; n++) {
      all.push(await sit(`玩家${n}`));
      await synced(...all);
      for (const p of all)
        expect(lobby(p)?.seats).toEqual(
          Array.from({ length: n }, (_, i) => ({
            playerId: `p${i + 1}`,
            nickname: `玩家${i + 1}`,
            seatIndex: i,
            isHost: i === 0,
            connected: true,
            pickedRole: null,
          })),
        );
    }
    const versions = screen.views.map((v) => v.stateVersion);
    expect(versions).toEqual([...new Set(versions)].sort((a, b) => a - b));
    expect(lobby(screen)?.joinUrls).toEqual([
      `http://192.168.1.10:5174/?pin=${ROOM_PIN}`,
      `http://100.64.0.2:5174/?pin=${ROOM_PIN}`,
    ]);
    const [, host, , third] = all;
    if (!host || !third) throw new Error('座位不足');
    expect(last(host)?.privateView).toMatchObject({ playerId: 'p1', isHost: true, items: [] });
    expect(last(host)?.privateView?.host?.seatStatus).toHaveLength(4);
    expect(last(third)?.privateView).toMatchObject({ playerId: 'p3', isHost: false, host: null });
    expect(last(screen)?.privateView).toBeUndefined();

    third.c.close();
    await until(() => lobby(screen)?.seats[2]?.connected === false, '離線燈號');
    const back = await open({ sessionToken: third.token });
    await until(() => lobby(screen)?.seats[2]?.connected === true, '重連燈號');
    expect(back.pid).toBe('p3');
  });

  it('A2 選角色：先選先得、可取消、隨機模式不能選、改回隨機清空', async () => {
    await boot();
    const [host, b] = await table(3);
    expect(await pick(b, 'BARD')).toMatchObject({ ok: false, code: 'INVALID' });
    expect(await update(host, { houseRules: PICK })).toMatchObject({ ok: true });
    expect(await pick(host, 'BARD')).toMatchObject({ ok: true });
    expect(await pick(b, 'BARD')).toMatchObject({ ok: false, code: 'INVALID' });
    expect(await pick(host, 'BARD')).toMatchObject({ ok: true }); // 重選自己的不算衝突
    expect(await pick(host, null)).toMatchObject({ ok: true });
    expect(await pick(b, 'BARD')).toMatchObject({ ok: true });
    expect(await pick(b, 'TEMPLAR')).toMatchObject({ ok: true }); // 換角色會放掉原本的
    expect(await pick(host, 'BARD')).toMatchObject({ ok: true });
    await synced(host, b);
    expect(lobby(b)?.seats.map((s) => s.pickedRole)).toEqual(['BARD', 'TEMPLAR', null]);
    await update(host, { houseRules: DEFAULT_HOUSE_RULES });
    await synced(host, b);
    expect(lobby(b)?.seats.map((s) => s.pickedRole)).toEqual([null, null, null]);
  });

  it('A3 房規：合法才更新，不合法說明原因，非房主 FORBIDDEN', async () => {
    await boot();
    const [host, b] = await table(2);
    const rules = { ...DEFAULT_HOUSE_RULES, decisionTimeoutSec: 45 } as const;
    expect(await update(host, { houseRules: rules })).toMatchObject({ ok: true });
    await synced(b);
    expect(last(b)?.publicView.houseRules).toEqual(rules);
    const tooFew = { ...rules, disabledMinigames: ['1', '2', '3', '4', '5', '6', '7'] };
    expect(await update(host, { houseRules: tooFew })).toEqual({
      ok: false,
      code: 'INVALID',
      message: '至少保留 2 種可用小遊戲',
    });
    expect(await update(b, { houseRules: DEFAULT_HOUSE_RULES })).toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(srv().room.houseRules).toEqual(rules);
  });

  it('A3 改過的房規，下次啟動伺服器仍帶入（不必先開局）', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'tavern-lobby-'));
    dirs.push(dataDir);
    await boot({ dataDir });
    const [host] = await table(2);
    await update(host, { houseRules: PICK });
    await server?.close();
    await boot({ dataDir });
    expect(srv().room.houseRules).toEqual(PICK);
  });

  it('A4 開局條件：不足時說明原因並拒絕；滿足後角色與房規照大廳設定', async () => {
    await boot();
    const [host, b] = await table(2);
    const start = () => send(host, 'C2S_HOST_START_GAME', {});
    const blocked = async (reason: string) => {
      await synced(host);
      expect(lobby(host)).toMatchObject({ canStart: false, startBlockReason: reason });
      expect(await start()).toEqual({ ok: false, code: 'INVALID', message: reason });
    };
    await blocked('至少 3 人才能開始');
    const c = await sit('玩家3');
    await synced(host);
    expect(lobby(host)).toMatchObject({ canStart: true, startBlockReason: null });
    await update(host, { houseRules: PICK });
    await pick(host, 'RANGER');
    await blocked('還沒選角色：玩家2、玩家3');
    await pick(b, 'MERCHANT');
    await pick(c, 'BARD');
    await synced(host);
    expect(lobby(host)?.canStart).toBe(true);
    expect(await start()).toMatchObject({ ok: true });
    const s = srv().room.game?.state;
    expect(['p1', 'p2', 'p3'].map((id) => s?.players[id]?.roleId)).toEqual([
      'RANGER',
      'MERCHANT',
      'BARD',
    ]);
    expect(s?.houseRules).toEqual(PICK);
    await until(() => last(b)?.publicView.phase === 'IN_GAME', '遊戲畫面');
    expect(lobby(b)).toBeNull();
  });

  it('A5 轉讓與請離；請離房主、對象不存在、開局後操作都拒絕', async () => {
    await boot();
    const [host, b, c, d] = await table(4);
    if (!c || !d) throw new Error('座位不足');
    expect(await update(host, { kickPlayerId: host.pid })).toMatchObject({ code: 'INVALID' });
    expect(await update(host, { kickPlayerId: 'p9' })).toMatchObject({ code: 'INVALID' });
    expect(await update(host, { transferHostTo: 'p9' })).toMatchObject({ code: 'INVALID' });
    // 一部分不合法時整筆不套用
    expect(
      await update(host, { houseRules: PICK, kickPlayerId: d.pid, transferHostTo: d.pid }),
    ).toMatchObject({ code: 'INVALID' });
    expect(srv().room.seats).toHaveLength(4);
    expect(srv().room.houseRules).toEqual(DEFAULT_HOUSE_RULES);

    const gone = new Promise((r) => d.c.once('disconnect', r));
    expect(await update(host, { kickPlayerId: d.pid })).toMatchObject({ ok: true });
    await gone;
    expect(d.inbox.find((m) => m.event === 'S2C_SEAT_REVOKED')?.args).toEqual([
      { reason: 'KICKED' },
    ]);
    await synced(host, b, c);
    expect(lobby(b)?.seats.map((s) => s.playerId)).toEqual(['p1', 'p2', 'p3']);
    const again = await open({ sessionToken: d.token }); // 舊 token 已作廢
    await until(() => again.views.length > 0, '未入座的投影');
    expect(again.pid).toBe('');

    expect(await update(host, { transferHostTo: b.pid })).toMatchObject({ ok: true });
    await synced(host, b);
    expect(lobby(b)?.seats.map((s) => s.isHost)).toEqual([false, true, false]);
    expect(last(b)?.privateView?.isHost).toBe(true);
    expect(last(host)?.privateView?.host).toBeNull();
    expect(await update(host, { houseRules: PICK })).toMatchObject({ code: 'FORBIDDEN' });
    expect(await send(b, 'C2S_HOST_START_GAME', {})).toMatchObject({ ok: true });
    for (const payload of [{ kickPlayerId: c.pid }, { transferHostTo: c.pid }])
      expect(await update(b, payload)).toMatchObject({ ok: false, code: 'INVALID' });
  });

  it('A5 房主離線時由暫代者操作：不能請離房主，可以把房主轉給自己', async () => {
    await boot({ hostGraceMs: 50 });
    const [host, b] = await table(3);
    host.c.close();
    await until(() => last(b)?.privateView?.isHost === true, '暫代房主');
    expect(await update(b, { kickPlayerId: host.pid })).toMatchObject({ code: 'INVALID' });
    expect(await update(b, { transferHostTo: b.pid })).toMatchObject({ ok: true });
    expect(srv().room.host?.playerId).toBe(b.pid);
    expect(srv().room.hostDelegating).toBe(false);
    expect(await update(b, { kickPlayerId: host.pid })).toMatchObject({ ok: true });
  });

  it('B1 結算後回到大廳：座位、房規、角色保留，可請離後再開局；戰績與存檔已結束', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'tavern-lobby-'));
    dirs.push(dataDir);
    await boot({ dataDir, endCountdownMs: 20 });
    const [host, b, c, d] = await table(4);
    if (!c || !d) throw new Error('座位不足');
    const back = (p: Conn) => send(p, 'C2S_HOST_RETURN_LOBBY', {});
    expect(await back(host)).toMatchObject({ code: 'INVALID', message: '已經在大廳' });
    await update(host, { houseRules: PICK });
    for (const [p, role] of [
      [host, 'RANGER'],
      [b, 'MERCHANT'],
      [c, 'BARD'],
      [d, 'PRIEST'],
    ] as const)
      await pick(p, role);
    expect(await send(host, 'C2S_HOST_START_GAME', {})).toMatchObject({ ok: true });
    expect(await back(host)).toMatchObject({ code: 'INVALID', message: '遊戲還沒結束' });
    const first = srv().room.game;
    await send(host, 'C2S_HOST_END_GAME', { confirm: 'END' });
    await until(() => last(b)?.publicView.phase === 'GAME_OVER', '結算');

    expect(await back(b)).toMatchObject({ code: 'FORBIDDEN' });
    expect(await back(host)).toMatchObject({ ok: true });
    await synced(host, b, c, d);
    expect(last(b)?.publicView).toMatchObject({ phase: 'LOBBY', game: null, houseRules: PICK });
    // 座位沿用上一局排定的順序，所以用玩家對照角色
    const roleOf = new Map(lobby(b)?.seats.map((s) => [s.playerId, s.pickedRole]));
    expect([host, b, c, d].map((p) => roleOf.get(p?.pid ?? ''))).toEqual([
      'RANGER',
      'MERCHANT',
      'BARD',
      'PRIEST',
    ]);
    expect(lobby(b)).toMatchObject({ canStart: true, resumable: [] });

    expect(await update(host, { kickPlayerId: d.pid })).toMatchObject({ ok: true });
    expect(await send(host, 'C2S_HOST_START_GAME', {})).toMatchObject({ ok: true });
    await until(() => last(b)?.publicView.phase === 'IN_GAME', '第二局');
    expect(srv().room.game?.state.gameId).not.toBe(first?.state.gameId);
    expect(srv().room.game?.state.playerCount).toBe(3);
  });

  it('B2 投影版本跨大廳與各局只增不減', async () => {
    await boot({ endCountdownMs: 20 });
    const [host, b] = await table(3);
    for (let n = 1; n <= 2; n++) {
      await send(host, 'C2S_HOST_START_GAME', {});
      await until(() => last(b)?.publicView.phase === 'IN_GAME', `第 ${n} 局`);
      await send(host, 'C2S_HOST_END_GAME', { confirm: 'END' });
      await until(() => last(b)?.publicView.phase === 'GAME_OVER', `第 ${n} 局結算`);
      if (n === 1) await send(host, 'C2S_HOST_RETURN_LOBBY', {});
    }
    // 沒回大廳、直接再來一局也一樣
    await send(host, 'C2S_HOST_START_GAME', {});
    await until(() => last(b)?.publicView.phase === 'IN_GAME', '第 3 局');
    const phases = b.views.map((v) => v.publicView.phase);
    expect(phases.filter((p, i) => p !== phases[i - 1])).toEqual([
      'LOBBY',
      'IN_GAME',
      'GAME_OVER',
      'LOBBY',
      'IN_GAME',
      'GAME_OVER',
      'IN_GAME',
    ]);
    for (const [i, v] of b.views.entries()) {
      const prev = b.views[i - 1];
      if (!prev) continue;
      expect(v.stateVersion).toBeGreaterThanOrEqual(prev.stateVersion);
      if (v.publicView.phase === 'LOBBY' || prev.publicView.phase === 'LOBBY')
        expect(v.stateVersion).toBeGreaterThan(prev.stateVersion);
    }
  });

  it('A6 resumable 只列未結束且讀得到的存檔', async () => {
    const dataDir = mkdtempSync(join(tmpdir(), 'tavern-lobby-'));
    dirs.push(dataDir);
    const storage = new Storage(dataDir);
    const save = (gameId: string, over: boolean) => {
      const s = createGame({
        gameId,
        seed: [1, 2, 3, 4],
        players: [1, 2, 3].map((i) => ({ id: `p${i}`, nickname: `舊${i}`, isHost: i === 1 })),
        houseRules: DEFAULT_HOUSE_RULES,
        startedAt: 0,
      });
      new Recorder(
        storage,
        () => [],
        () => Date.now(),
      ).snapshot(over ? { ...s, phase: 'GAME_OVER' } : s, 0);
    };
    await boot({ dataDir });
    save('unfinished', false);
    save('finished', true);
    mkdirSync(join(dataDir, 'saves', 'broken'), { recursive: true });
    writeFileSync(join(dataDir, 'saves', 'broken', 'meta.json'), '{壞掉');
    const host = await sit('玩家1');
    await synced(host);
    const list = lobby(host)?.resumable ?? [];
    expect(list.map((r) => r.saveId)).toEqual(['unfinished']);
    expect(list[0]?.nicknames.sort()).toEqual(['舊1', '舊2', '舊3']);
    expect(list[0]?.savedAt).toBeGreaterThan(0);
  });

  it('A7 投影不含座位 PIN、token 與雜湊；未入座的手機看不到房間 PIN', async () => {
    await boot();
    const stranger = await open();
    const screen = await open({ screenKey: srv().screenKey });
    const [host, b, c] = await table(3);
    await update(host, { houseRules: PICK });
    await pick(b, 'BARD');
    const seats = srv().room.seats.map((s) => ({ ...s }));
    const tokens = [host.token, b.token, c?.token ?? ''];
    expect(tokens.every((t) => t.length > 0)).toBe(true);
    await update(host, { kickPlayerId: c?.pid });
    await synced(stranger, screen, host, b);

    const secrets = [
      `"${SEAT_PIN}"`,
      ...tokens,
      ...seats.flatMap((s) => [s.tokenHash, s.pinSalt, s.pinHash]),
    ];
    for (const p of [stranger, screen, host, b]) {
      expect(p.views.length).toBeGreaterThan(3);
      // token 只會出現在本人的 S2C_WELCOME
      const text = JSON.stringify(p.inbox.filter((m) => m.event !== 'S2C_WELCOME'));
      for (const x of secrets) expect(text).not.toContain(x);
    }
    const heard = JSON.stringify(stranger.inbox);
    expect(heard).not.toContain(`"${ROOM_PIN}"`);
    expect(heard).not.toContain(`pin=${ROOM_PIN}`);
    expect(stranger.views.every((v) => v.publicView.lobby?.roomPin === null)).toBe(true);
    for (const p of [screen, host, b]) expect(lobby(p)?.roomPin).toBe(ROOM_PIN);
  });
});
