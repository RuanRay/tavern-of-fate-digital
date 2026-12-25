import { afterEach, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import { checkInvariants, makeRand, randomAction } from '@tavern/game-rules';
import {
  RoleIdSchema,
  type ClientToServerEvents,
  type RoleId,
  type ServerToClientEvents,
} from '@tavern/protocol';
import { startGameServer, type GameServer } from '../src/server.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const clients: Client[] = [];
let server: GameServer | null = null;
let seq = 0;
const env = <P>(payload: P) => ({ clientMsgId: `mid-${String(++seq).padStart(6, '0')}`, payload });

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

async function start(players: number, joinTtlMs?: number): Promise<Client[]> {
  server = await startGameServer({
    port: 0,
    host: '127.0.0.1',
    roomPin: '1234',
    decisionTimeoutMs: 600_000,
    seed: [5, 6, 7, 8],
    ...(joinTtlMs ? { joinTtlMs } : {}),
  });
  const out: Client[] = [];
  for (let i = 0; i < players; i++) {
    const c = await phone();
    await c.emitWithAck(
      'C2S_JOIN_ROOM',
      env({ roomPin: '1234', nickname: `玩家${i + 1}`, seatPin: '0000' }),
    );
    out.push(c);
  }
  await out[0]?.emitWithAck('C2S_HOST_START_GAME', env({}));
  return out;
}

const game = () => {
  const g = server?.room.game;
  if (!g) throw new Error('尚未開局');
  return g;
};
const rand = makeRand(3);
function step(): void {
  const a = randomAction(game().state, rand);
  if (a) game().dispatch(a);
}
const statuses = (c: Client) => {
  const seen: string[] = [];
  c.on('S2C_JOIN_PENDING', (p) => seen.push(p.status));
  return seen;
};
const apply = (c: Client, nickname = '新人', roomPin = '1234') =>
  c.emitWithAck('C2S_REQUEST_MIDGAME_JOIN', env({ roomPin, nickname, seatPin: '1111' }));
const nextRequest = (host: Client) =>
  new Promise<string>((r) => host.once('S2C_JOIN_REQUEST', (p) => r(p.requestId)));
const answer = (c: Client, requestId: string, approve: boolean) =>
  c.emitWithAck('C2S_HOST_ANSWER_JOIN', env({ requestId, approve }));
const settle = () => new Promise((r) => setTimeout(r, 30));

async function approved(host: Client) {
  const fresh = await phone();
  const seen = statuses(fresh);
  const req = nextRequest(host);
  expect(await apply(fresh)).toMatchObject({ ok: true });
  expect(await answer(host, await req, true)).toMatchObject({ ok: true });
  return { fresh, seen };
}

describe('P2-25 中途加入', () => {
  it('A1 核准後等目前回合結束，新玩家出現在座位上並拿到憑證', async () => {
    const [host] = await start(3);
    if (!host) throw new Error('沒有房主');
    const { fresh, seen } = await approved(host);
    const welcome = new Promise<{ playerId: string; seatIndex: number }>((r) =>
      fresh.once('S2C_WELCOME', r),
    );
    const owner = game().state.turnOwnerId;
    expect(game().state.turnOrder).toHaveLength(3);
    for (let i = 0; i < 200 && game().state.turnOwnerId === owner; i++) step();
    const me = await welcome;
    await settle();
    expect(seen).toEqual(['WAITING_HOST', 'WAITING_TURN_END', 'JOINED']);
    expect(game().state.players[me.playerId]).toMatchObject({ nickname: '新人' });
    for (const s of server?.room.seats ?? [])
      expect(game().state.players[s.playerId]?.seatIndex).toBe(s.seatIndex);
  });

  it('A2 房間 PIN 錯、已 6 人、最後一輪、非房主回覆都被拒', async () => {
    const [host, guest] = await start(6);
    if (!host || !guest) throw new Error('沒有玩家');
    expect(await apply(await phone(), '新人', '0000')).toMatchObject({ ok: false });
    expect(await apply(await phone())).toMatchObject({ ok: false, message: '已滿 6 人' });
    expect(await answer(guest, 'nope', true)).toMatchObject({ ok: false, code: 'FORBIDDEN' });
  });

  it('A2 最後一輪不能加入', async () => {
    await start(3);
    game().state.isFinalRound = true;
    expect(await apply(await phone())).toMatchObject({
      ok: false,
      message: '已進入最後一輪，不能加入',
    });
  });

  it('A3 房主拒絕或逾時，申請者收到結果', async () => {
    // 有效時間要夠房主回覆第一筆；第二筆等它自己過期
    const [host] = await start(3, 2000);
    if (!host) throw new Error('沒有房主');
    const a = await phone();
    const seenA = statuses(a);
    const req = nextRequest(host);
    await apply(a);
    await answer(host, await req, false);
    const b = await phone();
    const seenB = statuses(b);
    await apply(b, '第二人');
    while (seenB.length < 2) await settle();
    expect(seenA).toEqual(['WAITING_HOST', 'REJECTED']);
    expect(seenB).toEqual(['WAITING_HOST', 'EXPIRED']);
  });

  it('A5 申請者取消後不會入座，別人不能代為取消', async () => {
    const [host] = await start(3);
    if (!host) throw new Error('沒有房主');
    const fresh = await phone();
    const req = nextRequest(host);
    await apply(fresh);
    const requestId = await req;
    const cancel = (c: Client) => c.emitWithAck('C2S_CANCEL_MIDGAME_JOIN', env({ requestId }));
    expect(await cancel(await phone())).toMatchObject({ ok: false, code: 'STALE' });
    expect(await answer(host, requestId, true)).toMatchObject({ ok: true });
    expect(await cancel(fresh)).toMatchObject({ ok: true });
    const owner = game().state.turnOwnerId;
    for (let i = 0; i < 200 && game().state.turnOwnerId === owner; i++) step();
    await settle();
    expect(game().state.turnOrder).toHaveLength(3);
  });

  it('A6 自選模式可指定沒被選走的角色', async () => {
    const [host] = await start(3);
    if (!host) throw new Error('沒有房主');
    // 換一份物件：原本那個是全域預設房規，直接改會影響其他測試
    game().state.houseRules = { ...game().state.houseRules, roleMode: 'PICK' };
    const used = Object.values(game().state.players).map((p) => p.roleId);
    const free = RoleIdSchema.options.filter((r) => !used.includes(r));
    const [wanted] = free;
    const fresh = await phone();
    const ask = (roleId: string | null | undefined, nickname = '新人') =>
      fresh.emitWithAck(
        'C2S_REQUEST_MIDGAME_JOIN',
        env({ roomPin: '1234', nickname, seatPin: '1111', roleId: roleId as RoleId }),
      );
    expect(await ask(used[0])).toMatchObject({ ok: false, message: '這個角色已被選' });
    const req = nextRequest(host);
    expect(await ask(wanted)).toMatchObject({ ok: true });
    await answer(host, await req, true);
    const owner = game().state.turnOwnerId;
    for (let i = 0; i < 200 && game().state.turnOwnerId === owner; i++) step();
    await settle();
    const me = Object.values(game().state.players).find((p) => p.nickname === '新人');
    expect(me?.roleId).toBe(wanted);
  });

  it('A4 加入後機器人跑完全局無違反', async () => {
    const [host] = await start(3);
    if (!host) throw new Error('沒有房主');
    await approved(host);
    for (let i = 0; i < 20000 && game().state.phase !== 'GAME_OVER'; i++) {
      step();
      expect(checkInvariants(game().state)).toEqual([]);
    }
    expect(game().state.turnOrder).toHaveLength(4);
    expect(game().state.phase).toBe('GAME_OVER');
  }, 60_000);
});
