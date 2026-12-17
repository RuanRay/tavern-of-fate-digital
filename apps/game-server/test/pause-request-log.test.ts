import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import {
  createGame,
  eventsToLog,
  makeRand,
  randomAction,
  type GameEvent,
  type GameState,
} from '@tavern/game-rules';
import {
  DEFAULT_HOUSE_RULES,
  type ClientToServerEvents,
  type LogEntry,
  type ServerToClientEvents,
} from '@tavern/protocol';
import { Recorder, restoreGame } from '../src/saves.ts';
import { startGameServer, type GameServer } from '../src/server.ts';
import { GameSession, type SessionOptions } from '../src/session.ts';
import { Storage } from '../src/storage/index.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

const IDS = ['p1', 'p2', 'p3'];
const sessions: GameSession[] = [];
const clients: Client[] = [];
const dirs: string[] = [];
let server: GameServer | null = null;
let seq = 0;
const mid = () => `prql-${String(++seq).padStart(6, '0')}`;

afterEach(async () => {
  for (const g of sessions.splice(0)) g.stop();
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const newState = (): GameState =>
  createGame({
    gameId: 'full-log',
    seed: [7, 7, 7, 7],
    players: IDS.map((id, i) => ({ id, nickname: `玩家${i + 1}`, isHost: i === 0 })),
    houseRules: DEFAULT_HOUSE_RULES,
    startedAt: 0,
  });

function session(state: GameState, extra: Partial<SessionOptions> = {}): GameSession {
  const g = new GameSession(state, {
    viewers: () => [],
    seats: () => Object.fromEntries(IDS.map((id) => [id, { connected: true, bot: false }])),
    now: () => 0,
    strictLeaks: true,
    ...extra,
  });
  sessions.push(g);
  return g;
}

function play(g: GameSession, steps: number): void {
  const rand = makeRand(3);
  for (let i = 0; i < steps && g.state.phase !== 'GAME_OVER'; i++) {
    const a = randomAction(g.state, rand);
    if (!a) break;
    g.dispatch(a);
  }
}

const requests = (g: GameSession, id: string) => g.view(id).privateView?.host?.pauseRequests;

describe('請求暫停、暫停時長、整局紀錄（§12.6、§13.8）', () => {
  it('A1 暫停請求只有房主看得到，同一人只留最新一筆，房主暫停後清空', () => {
    let now = 1000;
    const g = session(newState(), { now: () => now });
    expect(g.requestPause('p2')).toMatchObject({ ok: true });
    now = 2000;
    g.requestPause('p3');
    now = 3000;
    g.requestPause('p2');
    expect(requests(g, 'p1')).toEqual([
      { playerId: 'p3', nickname: '玩家3', at: 2000 },
      { playerId: 'p2', nickname: '玩家2', at: 3000 },
    ]);
    expect(g.view('p2').privateView?.host).toBeNull();
    expect(JSON.stringify([g.view(null), g.view('p2')])).not.toContain('pauseRequests');
    g.setPaused(true);
    expect(requests(g, 'p1')).toEqual([]);
  });

  it('A1 暫代房主時，請求送給暫代者', () => {
    const g = session(newState(), { actingHostId: () => 'p2' });
    g.requestPause('p3');
    expect(requests(g, 'p2')).toHaveLength(1);
    expect(g.view('p1').privateView?.host).toBeNull();
  });

  it('A2 pausedSince 等於這次暫停開始的時間，繼續後為 null', () => {
    let now = 5000;
    const g = session(newState(), { now: () => now });
    const since = () => g.view(null).publicView.pausedSince;
    expect(since()).toBeNull();
    g.setPaused(true);
    now = 9000;
    expect(since()).toBe(5000);
    g.setPaused(false);
    expect(since()).toBeNull();
    g.setPaused(true);
    expect(since()).toBe(9000);
  });

  it('A3 整局紀錄完整（超過 50 筆）、只含公開與本人私有，存檔還原後相同', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tavern-full-'));
    dirs.push(dir);
    const storage = new Storage(dir);
    const state = newState();
    const rec = new Recorder(
      storage,
      () => [],
      () => 0,
    );
    rec.snapshot(state, 0);
    const all: GameEvent[] = [];
    const g = session(state, {
      onCommit: (p, a, n, v, events) => {
        all.push(...events);
        rec.record(p, a, n, v, events);
      },
    });
    play(g, 400);
    const pub = eventsToLog(g.state, all, null);
    expect(pub.length).toBeGreaterThan(100);
    expect(g.fullLog({ viewer: null })).toEqual(pub);
    const pubSeqs = new Set(pub.map((e) => e.seq));
    const privateSeqs: number[] = [];
    for (const id of IDS) {
      const full = g.fullLog({ viewer: id }) ?? [];
      // 公開紀錄全在、其餘都是引擎認定本人看得到的私有紀錄，且依序不重複
      expect(full.filter((e) => pubSeqs.has(e.seq))).toEqual(pub);
      const mine = full.filter((e) => !pubSeqs.has(e.seq));
      expect(mine).toEqual(eventsToLog(g.state, all, id).filter((e) => !pubSeqs.has(e.seq)));
      expect(full.map((e) => e.seq)).toEqual(full.map((e) => e.seq).sort((a, b) => a - b));
      privateSeqs.push(...mine.map((e) => e.seq));
    }
    expect(privateSeqs.length).toBeGreaterThan(0);

    const r = restoreGame(storage, state.gameId);
    if (typeof r === 'string') throw new Error(r);
    const back = session(r.state, { stateVersion: r.stateVersion, pastEvents: r.pastEvents });
    for (const viewer of [null, ...IDS])
      expect(back.fullLog({ viewer })).toEqual(g.fullLog({ viewer }));
  });

  it('A3 撤銷後，整局紀錄不含被撤銷的動作', () => {
    const g = session(newState());
    play(g, 30);
    const before = g.fullLog({ viewer: 'p1' });
    const a = randomAction(g.state, makeRand(9));
    if (!a) throw new Error('沒有合法動作');
    g.dispatch(a);
    g.undo();
    expect(g.fullLog({ viewer: 'p1' })).toEqual(before);
  });

  it('A3 演出播放中：手機查不到尚未揭曉的紀錄，大螢幕與播完後查得到', () => {
    const sent: { scriptId: string }[] = [];
    const g = session(newState(), {
      sendScript: (m) => {
        sent.push(m);
        return true;
      },
    });
    const rand = makeRand(3);
    const phone = () => g.fullLog({ viewer: null }) ?? [];
    const screen = () => g.fullLog({ viewer: null, screen: true }) ?? [];
    let shown: LogEntry[] = [];
    // 找到一個「有演出且有新公開紀錄」的動作
    for (let i = 0; i < 200 && screen().length === shown.length; i++) {
      const last = sent.at(-1);
      if (last) g.ackScript(last.scriptId);
      shown = phone();
      const a = randomAction(g.state, rand);
      if (!a) throw new Error('沒有合法動作');
      sent.length = 0;
      g.dispatch(a);
      if (sent.length === 0) shown = screen();
    }
    expect(screen().length).toBeGreaterThan(shown.length);
    expect(phone()).toEqual(shown);
    g.ackScript(sent.at(-1)?.scriptId ?? '');
    expect(phone()).toEqual(screen());
  });

  it('A4 連線與權限：未入座不能請求暫停；暫停中請求 → PAUSED；暫停中仍可查紀錄', async () => {
    server = await startGameServer({ port: 0, host: '127.0.0.1', roomPin: '1234' });
    const { port, screenKey } = server;
    const open = async (auth: Record<string, string> = {}) => {
      const c: Client = connect(`http://127.0.0.1:${port}`, {
        transports: ['websocket'],
        reconnection: false,
        auth,
      });
      clients.push(c);
      await new Promise((r) => c.on('connect', () => r(null)));
      return c;
    };
    const ask = (c: Client) =>
      c.emitWithAck('C2S_REQUEST_PAUSE', { clientMsgId: mid(), payload: {} });
    const full = async (c: Client) => {
      const got = new Promise<LogEntry[]>((r) => c.once('S2C_FULL_LOG', (p) => r(p.entries)));
      const ack = await c.emitWithAck('C2S_GET_FULL_LOG', { clientMsgId: mid(), payload: {} });
      expect(ack).toMatchObject({ ok: true });
      return got;
    };
    const seats: Client[] = [];
    for (const n of [1, 2, 3]) {
      const c = await open();
      await c.emitWithAck('C2S_JOIN_ROOM', {
        clientMsgId: mid(),
        payload: { roomPin: '1234', nickname: `玩家${n}`, seatPin: '0000' },
      });
      seats.push(c);
    }
    const [host, guest] = seats;
    if (!host || !guest) throw new Error('座位不足');
    expect(await ask(guest)).toMatchObject({ ok: false, code: 'INVALID' }); // 還沒開局
    await host.emitWithAck('C2S_HOST_START_GAME', { clientMsgId: mid(), payload: {} });
    const g = server.room.game;
    if (!g) throw new Error('尚未開局');
    play(g, 60);

    const stranger = await open();
    const screen = await open({ screenKey });
    expect(await ask(stranger)).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    expect(await ask(screen)).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    const seen = new Promise((r) =>
      host.on('S2C_VIEW', (m) => {
        const list = m.privateView?.host?.pauseRequests;
        if (list?.length) r(list.map((x) => x.nickname));
      }),
    );
    expect(await ask(guest)).toMatchObject({ ok: true });
    expect(await seen).toEqual(['玩家2']);

    await host.emitWithAck('C2S_HOST_PAUSE', { clientMsgId: mid(), payload: { paused: true } });
    expect(await ask(guest)).toMatchObject({ ok: false, code: 'PAUSED' });
    const pub = g.fullLog({ viewer: null });
    expect(pub?.length).toBeGreaterThan(0);
    expect(await full(stranger)).toEqual(pub);
    expect(await full(screen)).toEqual(pub);
    expect(await full(guest)).toEqual(g.fullLog({ viewer: 'p2' }));
  });
});
