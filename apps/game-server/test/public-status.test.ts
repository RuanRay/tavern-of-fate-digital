/** 公開投影裡由伺服器填的狀態：輪數、賭場跟注、暫停者、斷線時間、加入申請、戰績已寫入 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import {
  applyAction,
  createGame,
  makeRand,
  randomAction,
  type GameState,
} from '@tavern/game-rules';
import {
  DEFAULT_HOUSE_RULES,
  type ClientToServerEvents,
  type PublicView,
  type ServerToClientEvents,
} from '@tavern/protocol';
import { casinoOf, roundOf } from '../src/public-status.ts';
import { startGameServer, type GameServer } from '../src/server.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;
let server: GameServer | null = null;
let dir = '';
let seq = 0;
const clients: Client[] = [];
const env = <P>(payload: P) => ({ clientMsgId: `stat-${String(++seq).padStart(6, '0')}`, payload });

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
  rmSync(dir, { recursive: true, force: true });
});

const game = () => {
  const g = server?.room.game;
  if (!g) throw new Error('尚未開局');
  return g;
};
const pub = (): PublicView => game().view(null).publicView;

async function phone(): Promise<Client> {
  const c: Client = connect(`http://127.0.0.1:${server?.port}`, {
    transports: ['websocket'],
    reconnection: false,
  });
  clients.push(c);
  await new Promise((r) => c.on('connect', () => r(null)));
  return c;
}

async function start(): Promise<Client[]> {
  dir = mkdtempSync(join(tmpdir(), 'tavern-status-'));
  server = await startGameServer({
    port: 0,
    host: '127.0.0.1',
    roomPin: '1234',
    dataDir: dir,
    endCountdownMs: 20,
  });
  const out: Client[] = [];
  for (const nickname of ['甲', '乙', '丙', '丁']) {
    const c = await phone();
    await c.emitWithAck('C2S_JOIN_ROOM', env({ roomPin: '1234', nickname, seatPin: '0000' }));
    out.push(c);
  }
  await out[0]?.emitWithAck('C2S_HOST_START_GAME', env({}));
  return out;
}

async function until(cond: () => boolean): Promise<void> {
  for (let i = 0; i < 400 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
  expect(cond()).toBe(true);
}

describe('公開狀態', () => {
  it('輪數：全桌都行動過才進下一輪', () => {
    const at = (actionCount: number) =>
      roundOf(
        Object.assign({} as GameState, { stats: { actionCount }, turnOrder: ['a', 'b', 'c', 'd'] }),
      );
    expect([0, 1, 4, 5, 8, 9].map(at)).toEqual([1, 1, 1, 2, 2, 3]);
  });

  it('賭場：列出每個人跟、不跟、考慮中、還沒輪到、晶石不夠與亡魂', () => {
    const p = (crystals: number, isGhost = false) => ({ crystals, isGhost });
    const frame = { op: 'CASINO', host: 'c', stage: 1, bet: 2, idx: 2, joiners: ['d'] };
    const s = {
      turnOrder: ['a', 'b', 'c', 'd', 'e', 'f'],
      players: { a: p(5), b: p(0), c: p(9), d: p(3), e: p(9, true), f: p(4) },
      pending: { kind: 'DECISION', frame },
    };
    expect(casinoOf(Object.assign({} as GameState, s))).toEqual({
      hostId: 'c',
      bet: 2,
      others: [
        { playerId: 'd', status: 'JOINED' },
        { playerId: 'f', status: 'DECLINED' },
        { playerId: 'a', status: 'ASKING' },
        { playerId: 'b', status: 'CANNOT' },
        { playerId: 'e', status: 'GHOST' },
      ],
    });
  });

  it('實際打到賭場時，考慮中的人就是正在被問的人', () => {
    let seen = 0;
    for (let seed = 1; seed <= 10 && seen < 5; seed++) {
      let s = createGame({
        gameId: 'g',
        seed: [seed, 2, 3, 4],
        startedAt: 0,
        houseRules: DEFAULT_HOUSE_RULES,
        players: ['a', 'b', 'c', 'd'].map((id, i) => ({ id, nickname: id, isHost: i === 0 })),
      });
      const rand = makeRand(seed);
      for (let i = 0; i < 1500 && seen < 5 && s.phase !== 'GAME_OVER'; i++) {
        const casino = casinoOf(s);
        if (casino && s.pending?.kind === 'DECISION') {
          seen += 1;
          const asking = casino.others.filter((o) => o.status === 'ASKING').map((o) => o.playerId);
          expect(asking).toEqual([s.pending.request.responderPlayerId]);
          expect(casino.others).toHaveLength(3);
        }
        const action = randomAction(s, rand);
        if (!action) break;
        s = applyAction(s, action).state;
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('暫停者、斷線時間、加入申請（不含申請編號）', async () => {
    const [host, guest] = await start();
    await host?.emitWithAck('C2S_HOST_PAUSE', env({ paused: true }));
    expect(pub().pausedBy).toBe(server?.room.host?.playerId);
    await host?.emitWithAck('C2S_HOST_PAUSE', env({ paused: false }));
    expect(pub()).not.toHaveProperty('pausedBy');

    const before = Date.now();
    guest?.close();
    await until(() => !!pub().game?.players.some((p) => !p.connected));
    const [off, ...rest] = pub().game?.players.filter((p) => p.offlineSince !== undefined) ?? [];
    expect(rest).toEqual([]);
    expect(off?.nickname).toBe('乙');
    expect(off?.offlineSince).toBeGreaterThanOrEqual(before);

    const fresh = await phone();
    await fresh.emitWithAck(
      'C2S_REQUEST_MIDGAME_JOIN',
      env({ roomPin: '1234', nickname: '新人', seatPin: '1111' }),
    );
    expect(pub().joinRequests).toEqual([{ nickname: '新人', expiresAt: expect.any(Number) }]);
  });

  it('結束並寫入戰績後標示已寫入', async () => {
    const [host] = await start();
    expect(pub()).not.toHaveProperty('recordsSaved');
    await host?.emitWithAck('C2S_HOST_END_GAME', env({ confirm: 'END' as const }));
    await until(() => game().state.phase === 'GAME_OVER');
    expect(pub().recordsSaved).toBe(true);
  });
});
