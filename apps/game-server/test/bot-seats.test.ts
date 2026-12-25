import { afterEach, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import { makeRand, randomAction, waitingOn, type GameState } from '@tavern/game-rules';
import type { ClientToServerEvents, ServerToClientEvents } from '@tavern/protocol';
import { startGameServer, type GameServer } from '../src/server.ts';
import { botAction } from '../src/bot-driver.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const clients: Client[] = [];
let server: GameServer | null = null;
let seq = 0;
const env = <P>(payload: P) => ({ clientMsgId: `bot-${String(++seq).padStart(6, '0')}`, payload });

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
});

async function phone(): Promise<Client> {
  if (!server) throw new Error('伺服器未啟動');
  const c: Client = connect(`http://127.0.0.1:${server.port}`, {
    transports: ['websocket'],
    reconnection: false,
  });
  clients.push(c);
  await new Promise((r) => c.on('connect', () => r(null)));
  return c;
}

/** 3 人開局 */
async function start() {
  server = await startGameServer({
    port: 0,
    host: '127.0.0.1',
    roomPin: '1234',
    botDelayMs: 1,
    decisionTimeoutMs: 600_000,
    seed: [1, 2, 3, 4],
  });
  const players: Client[] = [];
  for (const n of ['甲', '乙', '丙']) {
    const c = await phone();
    await c.emitWithAck('C2S_JOIN_ROOM', env({ roomPin: '1234', nickname: n, seatPin: '0000' }));
    players.push(c);
  }
  const [host, guest, third] = players;
  if (!host || !guest || !third) throw new Error('沒有玩家');
  await host.emitWithAck('C2S_HOST_START_GAME', env({}));
  return { host, guest, third };
}

const game = () => {
  const g = server?.room.game;
  if (!g) throw new Error('尚未開局');
  return g;
};
const seatOf = (i: number) => {
  const s = server?.room.seats.find((x) => x.seatIndex === i);
  if (!s) throw new Error('沒有座位');
  return s;
};
/** 房主以外的座號（開局時座位會隨機重排） */
const otherSeats = () =>
  (server?.room.seats ?? []).filter((s) => !s.isHost).map((s) => s.seatIndex);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const bot = (c: Client, seatIndex: number, on: boolean) =>
  c.emitWithAck('C2S_HOST_SET_BOT', env({ seatIndex, bot: on }));

describe('§13.5 全自動代行', () => {
  it('代行座位自己行動，不等超時；取消後停止', async () => {
    const { host } = await start();
    const seats = otherSeats();
    const others = seats.map((i) => seatOf(i).playerId);
    for (const i of seats) expect(await bot(host, i, true)).toMatchObject({ ok: true });
    const rand = makeRand(7);
    let botMoves = 0;
    for (let i = 0; i < 200 && botMoves < 5 && game().state.phase !== 'GAME_OVER'; i++) {
      const waiting = waitingOn(game().state);
      if (waiting.some((id) => others.includes(id))) {
        const before = game().stateVersion;
        for (let k = 0; k < 100 && game().stateVersion === before; k++) await sleep(5);
        expect(game().stateVersion).toBeGreaterThan(before);
        botMoves++;
      } else {
        const a = randomAction(game().state, rand);
        if (a) game().dispatch(a);
      }
    }
    expect(botMoves).toBe(5);
    for (const i of seats) await bot(host, i, false);
    // 停止代行後，輪到他們時不再自己動
    for (let i = 0; i < 100 && !waitingOn(game().state).every((id) => others.includes(id)); i++) {
      const a = randomAction(game().state, rand);
      if (a) game().dispatch(a);
    }
    const before = game().stateVersion;
    await sleep(50);
    expect(game().stateVersion).toBe(before);
  });

  it('只有房主能設定，不能設自己；接管成功後停止代行', async () => {
    const { host, guest } = await start();
    const [target] = otherSeats();
    const mine = server?.room.host?.seatIndex;
    if (target === undefined || mine === undefined) throw new Error('沒有座位');
    expect(await bot(guest, target, true)).toMatchObject({ ok: false });
    expect(await bot(host, mine, true)).toMatchObject({ ok: false });
    await bot(host, target, true);
    await bot(host, target, true);
    expect(seatOf(target)).toMatchObject({ bot: true, autoPiloted: true });
    // 重複標記不會重複公告
    expect(server?.room.notices.filter((n) => n.kind === 'BOT_SEAT')).toHaveLength(1);
    const code = new Promise<string>((r) =>
      host.once('S2C_TAKEOVER_CODE', (p) => r(p.takeoverCode)),
    );
    await host.emitWithAck('C2S_HOST_SEAT_TAKEOVER', env({ seatIndex: target }));
    const fresh = await phone();
    expect(
      await fresh.emitWithAck(
        'C2S_CLAIM_SEAT_TAKEOVER',
        env({ takeoverCode: await code, seatPin: '0000' }),
      ),
    ).toMatchObject({ ok: true });
    expect(seatOf(target)).toMatchObject({ bot: false, autoPiloted: true });
  });

  it('對決有代行座位時由伺服器擲骰', () => {
    const s = {
      pending: { kind: 'DUEL' },
      duel: { duelId: 'd1', attackerId: 'p1', defenderId: 'p2' },
    } as GameState;
    expect(botAction(s, (id) => id === 'p2')).toEqual({ type: 'DUEL_AUTO', duelId: 'd1' });
    expect(botAction(s, () => false)).toBeNull();
  });
});
