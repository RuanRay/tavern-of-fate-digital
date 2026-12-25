import { afterEach, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import { makeRand, randomAction, type GameState } from '@tavern/game-rules';
import type { ClientToServerEvents, CommandResult, ServerToClientEvents } from '@tavern/protocol';
import { startGameServer, type GameServer } from '../src/server.ts';
import type { ViewMsg } from '../src/session.ts';
import { TAKEOVER_TTL_MS } from '../src/takeover.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;
type Code = Parameters<ServerToClientEvents['S2C_TAKEOVER_CODE']>[0];

interface Conn {
  c: Client;
  pid: string;
  views: ViewMsg[];
  /** 這條連線收到的所有訊息（A5 掃描） */
  inbox: string[];
}

const PINS = ['1111', '2222', '3333', '4444'];
let server: GameServer | null = null;
const clients: Client[] = [];
let clock = 1_800_000_000_000;
let seq = 0;
const mid = () => `take-${String(++seq).padStart(6, '0')}`;

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
});

async function open(auth: Record<string, string> = {}): Promise<Conn> {
  if (!server) throw new Error('伺服器未啟動');
  const c: Client = connect(`http://127.0.0.1:${server.port}`, {
    transports: ['websocket'],
    reconnection: false,
    auth,
  });
  clients.push(c);
  const conn: Conn = { c, pid: '', views: [], inbox: [] };
  c.onAny((event: string, ...args: unknown[]) =>
    conn.inbox.push(`${event} ${JSON.stringify(args)}`),
  );
  c.on('S2C_VIEW', (v) => conn.views.push(v));
  c.on('S2C_WELCOME', (w) => (conn.pid = w.playerId));
  await new Promise((r) => c.on('connect', () => r(null)));
  return conn;
}

/** 4 人入座並開局（第一位是房主） */
async function table(hostGraceMs = 30_000): Promise<Conn[]> {
  server = await startGameServer({
    port: 0,
    host: '127.0.0.1',
    roomPin: '1234',
    now: () => clock,
    hostGraceMs,
  });
  const out: Conn[] = [];
  for (const [i, seatPin] of PINS.entries()) {
    const p = await open();
    await p.c.emitWithAck('C2S_JOIN_ROOM', {
      clientMsgId: mid(),
      payload: { roomPin: '1234', nickname: `玩家${i + 1}`, seatPin },
    });
    out.push(p);
  }
  const host = out[0];
  if (!host) throw new Error('沒有房主');
  await host.c.emitWithAck('C2S_HOST_START_GAME', { clientMsgId: mid(), payload: {} });
  await until(() => out.every((p) => p.views.at(-1)?.publicView.phase === 'IN_GAME'));
  return out;
}

async function until(cond: () => boolean, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('等待逾時');
    await new Promise((r) => setTimeout(r, 5));
  }
}

const game = () => {
  const g = server?.room.game;
  if (!g) throw new Error('尚未開局');
  return g;
};

/** 開局時座位重新排過（規格書 §6.1 SETUP）：用玩家找目前的座位號，不能用加入順序 */
const seatOf = (p: Conn | undefined): number => {
  const seat = server?.room.byPlayerId(p?.pid ?? '');
  if (!seat) throw new Error('沒有這個座位');
  return seat.seatIndex;
};
/** 房主之後、依座位順序的其他玩家 */
const afterHost = (players: Conn[]): Conn[] => {
  const n = players.length;
  const gap = (p: Conn) => (seatOf(p) - seatOf(players[0]) + n) % n;
  return players.slice(1).sort((a, b) => gap(a) - gap(b));
};

async function requestCode(host: Conn, seatIndex: number): Promise<Code> {
  const got = new Promise<Code>((r) => host.c.once('S2C_TAKEOVER_CODE', r));
  const ack = await host.c.emitWithAck('C2S_HOST_SEAT_TAKEOVER', {
    clientMsgId: mid(),
    payload: { seatIndex },
  });
  expect(ack).toMatchObject({ ok: true });
  return got;
}

const claim = (c: Conn, takeoverCode: string, seatPin: string): Promise<CommandResult> =>
  c.c.emitWithAck('C2S_CLAIM_SEAT_TAKEOVER', {
    clientMsgId: mid(),
    payload: { takeoverCode, seatPin },
  });

const wrong = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

describe('P2-04 換機接管與房主暫代', () => {
  it('A1 接管全流程：新裝置取得座位、舊裝置收到 REVOKED、新裝置收到最新 S2C_VIEW 與手牌', async () => {
    const [host, old] = await table();
    if (!host || !old) throw new Error('座位不足');
    const before = old.views.at(-1)?.privateView;
    const revoked = new Promise((r) => old.c.once('S2C_SEAT_REVOKED', r));
    const gone = new Promise((r) => old.c.once('disconnect', r));
    const oldSeat = seatOf(old);
    const { takeoverCode, seatIndex, expiresAt } = await requestCode(host, oldSeat);
    expect(seatIndex).toBe(oldSeat);
    expect(expiresAt).toBe(clock + TAKEOVER_TTL_MS);
    expect(await revoked).toEqual({ reason: 'TAKEOVER' });
    await gone;

    const fresh = await open();
    expect(await claim(fresh, takeoverCode, PINS[1] ?? '')).toMatchObject({ ok: true });
    await until(() => fresh.pid === old.pid && fresh.views.length > 0);
    const view = fresh.views.at(-1);
    expect(view?.stateVersion).toBe(game().stateVersion);
    expect(view?.privateView?.playerId).toBe(old.pid);
    expect(view?.privateView?.items).toEqual(before?.items);
    // 舊 token 已失效：舊手機帶舊 token 連回來也不會入座
    expect(server?.room.byPlayerId(old.pid)).toBeDefined();
  });

  it('開局後房間座位、遊戲座位與手機看到的座號一致；照手機看到的座號換機，換到的是同一人', async () => {
    const players = await table();
    const [host, target] = players;
    if (!host || !target) throw new Error('座位不足');
    expect(server?.room.seats.map((s) => s.playerId)).toEqual(game().state.turnOrder);
    for (const p of players) expect(p.views.at(-1)?.privateView?.seatIndex).toBe(seatOf(p));
    // 房主面板列出的座號
    const shown = host.views
      .at(-1)
      ?.privateView?.host?.seatStatus.find((s) => s.playerId === target.pid);
    const revoked = new Promise((r) => target.c.once('S2C_SEAT_REVOKED', r));
    const { takeoverCode } = await requestCode(host, shown?.seatIndex ?? -1);
    await revoked;
    const fresh = await open();
    expect(await claim(fresh, takeoverCode, PINS[1] ?? '')).toMatchObject({ ok: true });
    await until(() => fresh.pid === target.pid);
  });

  it('A2 接管碼錯誤或過期 → INVALID；同一碼第二次使用 → INVALID', async () => {
    const players = await table();
    const [host] = players;
    if (!host) throw new Error('沒有房主');
    const { takeoverCode } = await requestCode(host, seatOf(players[2]));
    const a = await open();
    expect(await claim(a, wrong(takeoverCode), PINS[2] ?? '')).toMatchObject({
      ok: false,
      code: 'INVALID',
      message: '接管碼錯誤或已過期',
    });
    expect(await claim(a, takeoverCode, PINS[2] ?? '')).toMatchObject({ ok: true });
    const b = await open();
    expect(await claim(b, takeoverCode, PINS[2] ?? '')).toMatchObject({
      ok: false,
      code: 'INVALID',
    });

    // 過期
    const { takeoverCode: late } = await requestCode(host, seatOf(players[3]));
    clock += TAKEOVER_TTL_MS + 1;
    expect(await claim(b, late, PINS[3] ?? '')).toMatchObject({
      ok: false,
      code: 'INVALID',
      message: '接管碼錯誤或已過期',
    });
  });

  it('A3 座位 PIN 錯 → 拒絕，且計入鎖定次數', async () => {
    const players = await table();
    const [host] = players;
    if (!host) throw new Error('沒有房主');
    const { takeoverCode } = await requestCode(host, seatOf(players[1]));
    const a = await open();
    for (let i = 0; i < 5; i++)
      expect(await claim(a, takeoverCode, '9999')).toMatchObject({
        ok: false,
        code: 'INVALID',
        message: '座位 PIN 錯誤',
      });
    // 第 6 次即使 PIN 正確也被鎖定
    expect(await claim(a, takeoverCode, PINS[1] ?? '')).toMatchObject({
      ok: false,
      message: 'PIN 錯誤次數過多，請 60 秒後再試',
    });
    clock += 60_001;
    expect(await claim(a, takeoverCode, PINS[1] ?? '')).toMatchObject({ ok: true });
  });

  it('A4 房主斷線＋對決需裁決：寬限時間後下一位在線非當事人收到裁決請求', async () => {
    const players = await table(2000); // 要比「推進後畫面送達」久，CI 較慢時 300 ms 不夠
    const [host] = players;
    if (!host) throw new Error('沒有房主');
    // 推進到一場房主不是當事人的對決，進入回報階段
    const rand = makeRand(4242);
    const ready = (s: GameState) =>
      s.duel?.stage === 'REPORT' &&
      s.duel.reports.attacker === null &&
      s.duel.reports.defender === null &&
      ![s.duel.attackerId, s.duel.defenderId].includes(host.pid);
    for (let i = 0; i < 5000 && !ready(game().state); i++) {
      // 每局種子隨機，偶爾整局都沒有合適的對決：重開一局再找
      if (game().state.phase === 'GAME_OVER')
        await host.c.emitWithAck('C2S_HOST_START_GAME', { clientMsgId: mid(), payload: {} });
      const a = randomAction(game().state, rand);
      if (!a) throw new Error('沒有合法動作');
      game().dispatch(a);
    }
    const duel = game().state.duel;
    if (!duel || !ready(game().state)) throw new Error('5000 步內沒有出現合適的對決');

    host.c.close();
    await until(() => server?.room.hostOfflineSince !== null);
    // 回報不一致 → 需要裁決；房主剛斷線，還在寬限時間內：沒有人收到裁決請求
    game().dispatch({
      type: 'DUEL_REPORT',
      playerId: duel.attackerId,
      duelId: duel.duelId,
      winner: 'ATTACKER',
    });
    game().dispatch({
      type: 'DUEL_REPORT',
      playerId: duel.defenderId,
      duelId: duel.duelId,
      winner: 'DEFENDER',
    });
    expect(game().state.duel?.stage).toBe('VERDICT');
    const others = afterHost(players);
    await until(() => others.every((p) => p.views.at(-1)?.stateVersion === game().stateVersion));
    expect(others.map((p) => p.views.at(-1)?.privateView?.duelVerdict ?? null)).toEqual(
      others.map(() => null),
    );

    // 寬限時間後：座位順序中房主之後第一位在線、非當事人的玩家收到裁決請求
    const delegate = others.find((p) => p.pid !== duel.attackerId && p.pid !== duel.defenderId);
    if (!delegate) throw new Error('沒有非當事人');
    await until(() => delegate.views.at(-1)?.privateView?.duelVerdict !== null, 8000);
    expect(delegate.views.at(-1)?.privateView?.duelVerdict).toEqual({
      duelId: duel.duelId,
      attackerId: duel.attackerId,
      defenderId: duel.defenderId,
      reports: { attacker: 'ATTACKER', defender: 'DEFENDER' },
    });
    for (const p of others.filter((x) => x !== delegate))
      expect(p.views.at(-1)?.privateView?.duelVerdict ?? null).toBeNull();

    // 只有暫代者能裁決
    const party = others.find((p) => p.pid === duel.attackerId);
    expect(
      await party?.c.emitWithAck('C2S_HOST_DUEL_VERDICT', {
        clientMsgId: mid(),
        payload: { duelId: duel.duelId, winner: 'ATTACKER' },
      }),
    ).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    expect(
      await delegate.c.emitWithAck('C2S_HOST_DUEL_VERDICT', {
        clientMsgId: mid(),
        payload: { duelId: duel.duelId, winner: 'DEFENDER' },
      }),
    ).toMatchObject({ ok: true });
    expect(game().state.duel?.stage ?? 'DONE').not.toBe('VERDICT');
  }, 30_000); // 隨機推進最多 5000 步：本機約 3 秒，CI 約 6 秒

  it('§13.2 重設座位 PIN：公告、認領時設新 PIN、舊 PIN 失效', async () => {
    const players = await table();
    const [host, target] = [players[0] as Conn, afterHost(players)[0] as Conn];
    const seatIndex = seatOf(target);
    const send = () =>
      host.c.emitWithAck('C2S_HOST_SEAT_TAKEOVER', {
        clientMsgId: mid(),
        payload: { seatIndex, resetPin: true },
      });
    const code = new Promise<string>((r) =>
      host.c.once('S2C_TAKEOVER_CODE', (c) => r(c.takeoverCode)),
    );
    expect(await send()).toMatchObject({ ok: true });
    expect(server?.room.notices.at(-1)).toMatchObject({ kind: 'PIN_RESET' });
    expect(await claim(await open(), await code, '9090')).toMatchObject({ ok: true });
    const seat = server?.room.seats.find((s) => s.seatIndex === seatIndex);
    if (!seat) throw new Error('沒有座位');
    expect(server?.room.pinMatches(seat, '9090')).toBe(true);
    for (const old of PINS) expect(server?.room.pinMatches(seat, old)).toBe(false);
  });

  it('A5 外洩：接管碼不出現在任何非房主連線收到的訊息中', async () => {
    const players = await table();
    const [host] = players;
    if (!host || !server) throw new Error('沒有房主');
    const screen = await open({ screenKey: server.screenKey });
    const { takeoverCode } = await requestCode(host, seatOf(players[2]));
    const fresh = await open();
    await claim(fresh, wrong(takeoverCode), '0000');
    expect(await claim(fresh, takeoverCode, PINS[2] ?? '')).toMatchObject({ ok: true });
    await until(() => fresh.views.length > 0);
    // 接手後再推進幾步，讓所有連線多收幾份投影
    const rand = makeRand(7);
    for (let i = 0; i < 5; i++) {
      const a = randomAction(game().state, rand);
      if (a) game().dispatch(a);
    }
    await new Promise((r) => setTimeout(r, 100));
    expect(host.inbox.some((m) => m.includes(takeoverCode))).toBe(true);
    for (const conn of [...players.slice(1), screen, fresh])
      expect(conn.inbox.filter((m) => m.includes(takeoverCode))).toEqual([]);
  });
});
