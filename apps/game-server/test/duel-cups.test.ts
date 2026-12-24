/** 騙子骰開杯指令（P2-12 前置，規格書 §10.2） */
import { afterEach, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import { makeRand, randomAction, type GameState } from '@tavern/game-rules';
import type { ClientToServerEvents, ServerToClientEvents } from '@tavern/protocol';
import { startGameServer, type GameServer } from '../src/server.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

let server: GameServer;
const clients: Client[] = [];
let seq = 0;
const mid = () => `cups-${String(++seq).padStart(6, '0')}`;

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server.close();
});

const game = () => {
  const g = server.room.game;
  if (!g) throw new Error('尚未開局');
  return g;
};
const liar = (s: GameState) => s.duel?.minigame === 7 && s.duel.stage === 'REPORT';

describe('騙子骰開杯', { timeout: 60_000 }, () => {
  it('當事人開杯後公開兩顆點數；其他人不能開、不能重複開', async () => {
    server = await startGameServer({
      port: 0,
      host: '127.0.0.1',
      roomPin: '1234',
      seed: [5, 6, 7, 8], // 固定牌局：打到騙子骰的步數才不會每次不同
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
    const rand = makeRand(7);
    for (let i = 0; i < 20_000 && !liar(game().state); i++) {
      if (game().state.phase === 'GAME_OVER') await start();
      const a = randomAction(game().state, rand);
      if (!a) throw new Error('沒有合法動作');
      game().dispatch(a);
    }
    const duel = game().state.duel;
    if (!duel || !liar(game().state)) throw new Error('沒有出現騙子骰');
    const party = players.find((p) => p.pid === duel.attackerId);
    const other = players.find((p) => p.pid !== duel.attackerId && p.pid !== duel.defenderId);
    const open = (p: typeof party) =>
      p?.c.emitWithAck('C2S_DUEL_OPEN_CUPS', {
        clientMsgId: mid(),
        payload: { duelId: duel.duelId },
      });

    expect(await open(other)).toMatchObject({ ok: false });
    expect(await open(party)).toMatchObject({ ok: true });
    expect(game().view(null).publicView.game?.duel?.dice).toEqual(duel.dice);
    expect(await open(party)).toMatchObject({ ok: false });
  });
});
