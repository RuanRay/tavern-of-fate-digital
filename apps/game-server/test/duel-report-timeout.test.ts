/** 只有一方回報時交給裁決者（規格書 §10.4） */
import { afterEach, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import { makeRand, randomAction, type GameState } from '@tavern/game-rules';
import type { ClientToServerEvents, ServerToClientEvents } from '@tavern/protocol';
import { startGameServer, type GameServer } from '../src/server.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

let server: GameServer;
const clients: Client[] = [];
let seq = 0;
const mid = () => `rep-${String(++seq).padStart(6, '0')}`;
const WAIT = 300;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server.close();
});

const game = () => {
  const g = server.room.game;
  if (!g) throw new Error('尚未開局');
  return g;
};
const fresh = (s: GameState) =>
  s.duel?.stage === 'REPORT' &&
  s.duel.reports.attacker === null &&
  s.duel.reports.defender === null;

/** 開一桌並推進到雙方都還沒回報的對決 */
async function duelTable() {
  server = await startGameServer({
    port: 0,
    host: '127.0.0.1',
    roomPin: '1234',
    reportWaitMs: WAIT,
  });
  const players: { c: Client; pid: string }[] = [];
  for (let i = 0; i < 4; i++) {
    const c: Client = connect(`http://127.0.0.1:${server.port}`, {
      transports: ['websocket'],
      reconnection: false,
    });
    clients.push(c);
    const p = { c, pid: '' };
    c.on('S2C_WELCOME', (w) => (p.pid = w.playerId));
    await new Promise((r) => c.on('connect', () => r(null)));
    await c.emitWithAck('C2S_JOIN_ROOM', {
      clientMsgId: mid(),
      payload: { roomPin: '1234', nickname: `玩家${i + 1}`, seatPin: '0000' },
    });
    players.push(p);
  }
  const start = () =>
    players[0]?.c.emitWithAck('C2S_HOST_START_GAME', { clientMsgId: mid(), payload: {} });
  await start();
  const rand = makeRand(4242);
  for (let i = 0; i < 20_000 && !fresh(game().state); i++) {
    if (game().state.phase === 'GAME_OVER') await start();
    const a = randomAction(game().state, rand);
    if (!a) throw new Error('沒有合法動作');
    game().dispatch(a);
  }
  const duel = game().state.duel;
  if (!duel || !fresh(game().state)) throw new Error('沒有出現對決');
  const report = (pid: string) =>
    players
      .find((p) => p.pid === pid)
      ?.c.emitWithAck('C2S_DUEL_REPORT', {
        clientMsgId: mid(),
        payload: { duelId: duel.duelId, winner: 'ATTACKER' },
      });
  return { duel, report };
}

/** 要推進到對決，暫停那項還得等滿 10 秒的最短補回時間 */
describe('對決單方回報逾時', { timeout: 60_000 }, () => {
  it('沒人回報不計時；只有一方回報，時間到轉為待裁決；暫停中不走', async () => {
    const { duel, report } = await duelTable();
    await sleep(WAIT * 2);
    expect(game().state.duel?.stage).toBe('REPORT');

    expect(await report(duel.attackerId)).toMatchObject({ ok: true });
    game().setPaused(true);
    await sleep(WAIT * 2);
    expect(game().state.duel?.stage).toBe('REPORT');
    game().setPaused(false);
    // 繼續時至少補回 10 秒（§13.8）
    await sleep(10_500);
    expect(game().state.duel?.stage).toBe('VERDICT');
    expect(await report(duel.defenderId)).toMatchObject({ ok: false });
  });

  it('雙方都回報後不再轉為待裁決', async () => {
    const { duel, report } = await duelTable();
    await report(duel.attackerId);
    await report(duel.defenderId);
    const version = game().stateVersion;
    await sleep(WAIT * 2);
    expect(game().stateVersion).toBe(version);
  });
});
