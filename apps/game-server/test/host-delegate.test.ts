import { afterEach, describe, expect, it, vi } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import { availableActions, makeRand, randomAction, type GameState } from '@tavern/game-rules';
import type { ClientToServerEvents, CommandResult, ServerToClientEvents } from '@tavern/protocol';
import { startGameServer, type GameServer, type GameServerOptions } from '../src/server.ts';
import type { ViewMsg } from '../src/session.ts';

// 隨機推進最多 5000 步找對局狀態：CI 較慢，會超過預設的 5 秒
vi.setConfig({ testTimeout: 30_000 });

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;
interface Conn {
  c: Client;
  pid: string;
  views: ViewMsg[];
}

const PINS = ['1111', '2222', '3333', '4444'];
let server: GameServer | null = null;
const clients: Client[] = [];
let seq = 0;
const mid = () => `dele-${String(++seq).padStart(6, '0')}`;

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
});

async function open(): Promise<Conn> {
  if (!server) throw new Error('伺服器未啟動');
  const c: Client = connect(`http://127.0.0.1:${server.port}`, {
    transports: ['websocket'],
    reconnection: false,
  });
  clients.push(c);
  const conn: Conn = { c, pid: '', views: [] };
  c.on('S2C_VIEW', (v) => conn.views.push(v));
  c.on('S2C_WELCOME', (w) => (conn.pid = w.playerId));
  await new Promise((r) => c.on('connect', () => r(null)));
  return conn;
}

/** 4 人入座並開局（第一位是房主） */
async function table(opts: Partial<GameServerOptions> = {}): Promise<Conn[]> {
  server = await startGameServer({ port: 0, host: '127.0.0.1', roomPin: '1234', ...opts });
  const out: Conn[] = [];
  for (const [i, seatPin] of PINS.entries()) {
    const p = await open();
    await p.c.emitWithAck('C2S_JOIN_ROOM', {
      clientMsgId: mid(),
      payload: { roomPin: '1234', nickname: `玩家${i + 1}`, seatPin },
    });
    out.push(p);
  }
  await out[0]?.c.emitWithAck('C2S_HOST_START_GAME', { clientMsgId: mid(), payload: {} });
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

const last = (c: Conn) => c.views.at(-1);
const noticeTexts = (c: Conn) => (last(c)?.publicView.notices ?? []).map((n) => n.text);

/** 隨機推進到符合條件的狀態 */
function advance(seed: number, ready: (s: GameState) => boolean): void {
  const rand = makeRand(seed);
  for (let i = 0; i < 5000 && !ready(game().state); i++) {
    const a = randomAction(game().state, rand);
    if (!a || game().state.phase === 'GAME_OVER') break;
    game().dispatch(a);
  }
  if (!ready(game().state)) throw new Error('5000 步內沒有出現需要的狀態');
}

const roll = (pid: string) =>
  game().dispatch({ type: 'PLAYER_ACTION', playerId: pid, action: { type: 'ROLL' } });

/** 推進到「非房主玩家可以擲骰」，回傳該玩家 */
function toRollOf(players: Conn[]): Conn {
  const hostId = players[0]?.pid;
  advance(99, (s) => {
    const p = s.pending;
    return (
      p?.kind === 'FREE_ACTION' &&
      p.playerId !== hostId &&
      Boolean(availableActions(s, p.playerId)?.canRoll)
    );
  });
  const p = game().state.pending;
  const actor = players.find((c) => p?.kind === 'FREE_ACTION' && c.pid === p.playerId);
  if (!actor) throw new Error('找不到動作者');
  return actor;
}

const undo = (host: Conn): Promise<CommandResult> =>
  host.c.emitWithAck('C2S_HOST_UNDO', { clientMsgId: mid(), payload: {} });

describe('房主暫代、伺服器擲骰裁決、撤銷逾時、公開公告', () => {
  it('§10.4 沒有在線的非當事人可裁決 → 等待後伺服器擲 D8，並公告', async () => {
    const players = await table({ verdictWaitMs: 200 });
    advance(
      4242,
      (s) =>
        s.duel?.stage === 'REPORT' &&
        s.duel.reports.attacker === null &&
        s.duel.reports.defender === null,
    );
    const duel = game().state.duel;
    if (!duel) throw new Error('沒有對決');
    const party = players.filter((p) => p.pid === duel.attackerId || p.pid === duel.defenderId);
    const others = players.filter((p) => !party.includes(p));
    for (const p of others) p.c.close();
    await until(() => others.every((p) => !game().isOnline(p.pid)));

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
    // 裁決者是 null（房主是當事人）或離線的房主：兩者都沒有在線的人能裁決
    const judge = game().adjudicator();
    expect(judge === null || !game().isOnline(judge)).toBe(true);
    await until(() => game().state.duel?.stage !== 'VERDICT', 3000);
    const [first] = party;
    if (!first) throw new Error('沒有當事人');
    await until(() => noticeTexts(first).length > 0);
    expect(noticeTexts(first)).toContain('沒有可裁決的在線玩家，由伺服器擲 D8 決定');
  });

  it('§10.4 有在線的非當事人時不會自動擲骰', async () => {
    await table({ verdictWaitMs: 100 });
    advance(
      4242,
      (s) =>
        s.duel?.stage === 'REPORT' &&
        s.duel.reports.attacker === null &&
        s.duel.reports.defender === null,
    );
    const duel = game().state.duel;
    if (!duel) throw new Error('沒有對決');
    for (const [playerId, winner] of [
      [duel.attackerId, 'ATTACKER'],
      [duel.defenderId, 'DEFENDER'],
    ] as const)
      game().dispatch({ type: 'DUEL_REPORT', playerId, duelId: duel.duelId, winner });
    await new Promise((r) => setTimeout(r, 300));
    expect(game().state.duel?.stage).toBe('VERDICT');
  });

  it('§13.3 房主離線超過寬限時間：暫代者拿到房主身分與操作，大螢幕公告；寬限內不行', async () => {
    const players = await table({ hostGraceMs: 300 });
    const [host] = players;
    const [next, target, other] = afterHost(players);
    if (!host || !next) throw new Error('座位不足');
    const seatIndex = seatOf(target);
    host.c.close();
    await until(() => !game().isOnline(host.pid));
    // 寬限時間內：還不是房主
    expect(
      await next.c.emitWithAck('C2S_HOST_SEAT_TAKEOVER', {
        clientMsgId: mid(),
        payload: { seatIndex },
      }),
    ).toMatchObject({ ok: false, code: 'FORBIDDEN' });

    await until(() => last(next)?.privateView?.isHost === true, 3000);
    expect(last(next)?.privateView?.host).not.toBeNull();
    expect(noticeTexts(next)).toContain(
      `由 ${server?.room.byPlayerId(next.pid)?.nickname ?? ''} 暫代房主`,
    );
    const code = new Promise((r) => next.c.once('S2C_TAKEOVER_CODE', r));
    expect(
      await next.c.emitWithAck('C2S_HOST_SEAT_TAKEOVER', {
        clientMsgId: mid(),
        payload: { seatIndex },
      }),
    ).toMatchObject({ ok: true });
    await code;
    // 其他人不是房主
    for (const p of [target, other]) expect(p && last(p)?.privateView?.isHost).toBe(false);
  });

  it('撤銷請求逾時未回覆 → 視為拒絕，狀態不變', async () => {
    const players = await table({ undoTimeoutMs: 200 });
    const [host] = players;
    if (!host) throw new Error('沒有房主');
    const actor = toRollOf(players);
    roll(actor.pid);
    const after = JSON.stringify(game().state);
    expect(await undo(host)).toMatchObject({ ok: true });
    await until(() => Boolean(last(actor)?.privateView?.undoRequest));
    await until(() => last(actor)?.privateView?.undoRequest === null, 3000);
    expect(game().undoRequest).toBeNull();
    expect(JSON.stringify(game().state)).toBe(after);
  });

  it('公告：換機與撤銷都會出現在公開投影', async () => {
    const players = await table();
    const [host] = players;
    if (!host) throw new Error('沒有房主');
    // 撤銷（動作者同意）
    const actor = toRollOf(players);
    roll(actor.pid);
    await undo(host);
    await until(() => Boolean(last(actor)?.privateView?.undoRequest));
    const req = last(actor)?.privateView?.undoRequest;
    await actor.c.emitWithAck('C2S_UNDO_RESPONSE', {
      clientMsgId: mid(),
      payload: { requestId: req?.requestId ?? '', accept: true },
    });
    const nick = server?.room.byPlayerId(actor.pid)?.nickname ?? '';
    await until(() => noticeTexts(host).includes(`房主撤銷了：${nick} 的擲骰`));

    // 換機
    const got = new Promise<{ takeoverCode: string }>((r) => host.c.once('S2C_TAKEOVER_CODE', r));
    await host.c.emitWithAck('C2S_HOST_SEAT_TAKEOVER', {
      clientMsgId: mid(),
      payload: { seatIndex: seatOf(players[3]) },
    });
    const { takeoverCode } = await got;
    const fresh = await open();
    expect(
      await fresh.c.emitWithAck('C2S_CLAIM_SEAT_TAKEOVER', {
        clientMsgId: mid(),
        payload: { takeoverCode, seatPin: PINS[3] ?? '' },
      }),
    ).toMatchObject({ ok: true });
    await until(() => noticeTexts(fresh).includes(`座位 ${seatOf(players[3]) + 1} 玩家4 已換機`));
    const seqs = (last(fresh)?.publicView.notices ?? []).map((n) => n.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
  });
});
