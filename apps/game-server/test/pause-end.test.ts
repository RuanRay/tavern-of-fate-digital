import { afterEach, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import { finalScores, makeRand, randomAction, type GameState } from '@tavern/game-rules';
import type {
  ClientToServerEvents,
  CommandResult,
  GameResult,
  ServerToClientEvents,
} from '@tavern/protocol';
import { startGameServer, type GameServer, type GameServerOptions } from '../src/server.ts';
import type { ViewMsg } from '../src/session.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;
interface Conn {
  c: Client;
  pid: string;
  views: ViewMsg[];
  over: GameResult[];
}

let server: GameServer | null = null;
const clients: Client[] = [];
let seq = 0;
const mid = () => `paus-${String(++seq).padStart(6, '0')}`;

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
});

async function table(opts: Partial<GameServerOptions> = {}): Promise<Conn[]> {
  server = await startGameServer({ port: 0, host: '127.0.0.1', roomPin: '1234', ...opts });
  const out: Conn[] = [];
  for (let i = 0; i < 4; i++) {
    const c: Client = connect(`http://127.0.0.1:${server.port}`, {
      transports: ['websocket'],
      reconnection: false,
    });
    clients.push(c);
    const p: Conn = { c, pid: '', views: [], over: [] };
    c.on('S2C_VIEW', (v) => p.views.push(v));
    c.on('S2C_WELCOME', (w) => (p.pid = w.playerId));
    c.on('S2C_GAME_OVER', (r) => p.over.push(r));
    await new Promise((r) => c.on('connect', () => r(null)));
    await c.emitWithAck('C2S_JOIN_ROOM', {
      clientMsgId: mid(),
      payload: { roomPin: '1234', nickname: `玩家${i + 1}`, seatPin: '0000' },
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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const game = () => {
  const g = server?.room.game;
  if (!g) throw new Error('尚未開局');
  return g;
};

function advance(seed: number, ready: (s: GameState) => boolean): void {
  const rand = makeRand(seed);
  for (let i = 0; i < 3000 && !ready(game().state); i++) {
    const a = randomAction(game().state, rand);
    if (!a || game().state.phase === 'GAME_OVER') break;
    game().dispatch(a);
  }
  if (!ready(game().state)) throw new Error('3000 步內沒有出現需要的狀態');
}

const pause = (host: Conn, paused: boolean): Promise<CommandResult> =>
  host.c.emitWithAck('C2S_HOST_PAUSE', { clientMsgId: mid(), payload: { paused } });

const decisionId = (s: GameState) =>
  s.pending?.kind === 'DECISION' ? s.pending.request.decisionId : null;

describe('P2-20 房主暫停、提前結束倒數', () => {
  it('A1 暫停時決策計時停止；繼續後剩餘時間 ≥ 10 秒', async () => {
    const [host] = await table({ decisionTimeoutMs: 300 });
    if (!host) throw new Error('沒有房主');
    advance(11, (s) => decisionId(s) !== null);
    const id = decisionId(game().state);
    expect(await pause(host, true)).toMatchObject({ ok: true });
    expect(host.views.at(-1)?.publicView.paused ?? true).toBe(true);
    await sleep(600); // 超過決策時限兩倍
    expect(decisionId(game().state)).toBe(id);

    expect(await pause(host, false)).toMatchObject({ ok: true });
    const left = (game().decisionEndsAt ?? 0) - Date.now();
    expect(left).toBeGreaterThanOrEqual(9_900);
    expect(decisionId(game().state)).toBe(id);
  });

  it('A2 暫停中玩家動作 → PAUSED；房主可以繼續', async () => {
    const players = await table();
    const [host] = players;
    if (!host) throw new Error('沒有房主');
    await pause(host, true);
    const owner = players.find((p) => p.pid === game().state.turnOwnerId);
    if (!owner) throw new Error('找不到行動玩家');
    expect(
      await owner.c.emitWithAck('C2S_ACTION', {
        clientMsgId: mid(),
        payload: { type: 'ROLL' },
      }),
    ).toMatchObject({ ok: false, code: 'PAUSED' });
    expect(
      await host.c.emitWithAck('C2S_HOST_UNDO', { clientMsgId: mid(), payload: {} }),
    ).toMatchObject({ ok: false, code: 'PAUSED' });
    expect(
      await host.c.emitWithAck('C2S_HOST_END_GAME', {
        clientMsgId: mid(),
        payload: { confirm: 'END' },
      }),
    ).toMatchObject({ ok: false, code: 'PAUSED' });
    expect(await pause(host, false)).toMatchObject({ ok: true });
    expect(game().paused).toBe(false);
  });

  it('A3 提前結束倒數 10 秒內取消 → 遊戲繼續', async () => {
    const [host] = await table({ endCountdownMs: 300 });
    if (!host) throw new Error('沒有房主');
    expect(
      await host.c.emitWithAck('C2S_HOST_END_GAME', {
        clientMsgId: mid(),
        payload: { confirm: 'END' },
      }),
    ).toMatchObject({ ok: true });
    await until(() => host.views.at(-1)?.publicView.endCountdown != null);
    expect(
      await host.c.emitWithAck('C2S_HOST_END_GAME', {
        clientMsgId: mid(),
        payload: { cancel: true },
      }),
    ).toMatchObject({ ok: true });
    await sleep(500);
    expect(game().state.phase).not.toBe('GAME_OVER');
    expect(host.views.at(-1)?.publicView.endCountdown).toBeNull();
    expect(host.over).toEqual([]);
  });

  it('A4 倒數結束 → 送 S2C_GAME_OVER，排名與 finalScores 一致', async () => {
    const players = await table({ endCountdownMs: 200 });
    const [host] = players;
    if (!host) throw new Error('沒有房主');
    advance(5, (s) => s.stats.actionCount >= 8);
    await host.c.emitWithAck('C2S_HOST_END_GAME', {
      clientMsgId: mid(),
      payload: { confirm: 'END' },
    });
    await until(() => players.every((p) => p.over.length === 1), 3000);
    const s = game().state;
    expect(s.phase).toBe('GAME_OVER');
    for (const p of players) {
      expect(p.over[0]?.victoryType).toBe('EARLY_END');
      expect(p.over[0]?.scoreboard).toEqual(finalScores(s));
      expect(p.over[0]?.winnerIds).toEqual(s.result?.winnerIds);
    }
  });

  it('A5 本局時間不含暫停時段', async () => {
    let clock = 1_800_000_000_000;
    const players = await table({ now: () => clock, endCountdownMs: 100 });
    const [host] = players;
    if (!host) throw new Error('沒有房主');
    clock += 10 * 60_000;
    await pause(host, true);
    clock += 60 * 60_000; // 暫停 1 小時
    await pause(host, false);
    clock += 5 * 60_000;
    await host.c.emitWithAck('C2S_HOST_END_GAME', {
      clientMsgId: mid(),
      payload: { confirm: 'END' },
    });
    await until(() => host.over.length === 1, 3000);
    expect(host.over[0]?.stats.durationText).toBe('15 分');
    // 結束後時間不再增加
    clock += 30 * 60_000;
    expect(game().view(null).publicView.game?.result?.stats.durationText).toBe('15 分');
  });
});
