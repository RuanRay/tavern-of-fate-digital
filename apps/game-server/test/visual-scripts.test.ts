import { afterEach, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import {
  createGame,
  findLeaks,
  makeRand,
  publicEvents,
  randomAction,
  type GameEvent,
  type GameState,
} from '@tavern/game-rules';
import {
  DEFAULT_HOUSE_RULES,
  type ClientToServerEvents,
  type ServerToClientEvents,
  type VisualAction,
} from '@tavern/protocol';
import { FATE_FLOWING_MS, buildScript } from '../src/scripts/build-script.ts';
import { startGameServer, type GameServer } from '../src/server.ts';
import { GameSession, type ViewMsg } from '../src/session.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;
type Script = { scriptId: string; actions: VisualAction[] };

let server: GameServer | null = null;
const clients: Client[] = [];
const sessions: GameSession[] = [];
let seq = 0;
const mid = () => `scrp-${String(++seq).padStart(6, '0')}`;

afterEach(async () => {
  for (const g of sessions.splice(0)) g.stop();
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
});

/** 每種 VisualAction 都要列在這裡；少一種編譯就會失敗 */
const ALL_KINDS: Record<VisualAction['kind'], true> = {
  TURN_START: true,
  MOON_ADVANCE: true,
  MOVE_TOKEN: true,
  PLACE_TOKEN: true,
  STAT_CHANGE: true,
  REVEAL_TAROT: true,
  DRAW_HIDDEN: true,
  DICE: true,
  FATE_FLOWING: true,
  CONSTELLATION_SWITCH: true,
  DUEL_BANNER: true,
  ITEM_USED: true,
  TAVERN_OWNER: true,
  MARKET_REFILL: true,
  RELIC: true,
  DRINK: true,
  TOAST: true,
  PLAYER_DIED: true,
  PLAYER_REVIVED: true,
  BLACKOUT: true,
  GAME_OVER: true,
};

/** 對照表：每種公開事件各一個樣本 */
const SAMPLES: GameEvent[] = [
  { seq: 1, t: 'TURN_START', playerId: 'p1' },
  { seq: 2, t: 'MOON', position: 3, max: 8 },
  { seq: 3, t: 'MOVE', playerId: 'p1', path: [1, 2, 3], kind: 'STEP' },
  { seq: 4, t: 'MOVE', playerId: 'p1', path: [14], kind: 'PLACE' },
  { seq: 5, t: 'STAT', playerId: 'p1', stat: 'HP', from: 5, to: 4 },
  { seq: 6, t: 'TAROT', drawerId: 'p1', templateId: 'M01', orientation: 'UPRIGHT', deck: 'MINOR' },
  { seq: 7, t: 'DRAW_HIDDEN', deck: 'ITEM', playerId: 'p1', remaining: 40 },
  { seq: 8, t: 'DICE', rollerId: 'p1', die: 'D8', raw: 3, final: 5, steps: ['+2'] },
  { seq: 9, t: 'FATE_FLOWING' },
  { seq: 10, t: 'CONSTELLATION', to: 'ARIES' },
  { seq: 11, t: 'DUEL_START', attackerId: 'p1', defenderId: 'p2', minigame: 3 },
  { seq: 12, t: 'ITEM_USED', playerId: 'p1', templateId: 'I01' },
  { seq: 13, t: 'TAVERN', tileId: 5, ownerId: 'p1' },
  { seq: 14, t: 'MARKET' },
  { seq: 15, t: 'RELIC', relicId: 'MORNINGSTAR_CHALICE', change: 'BOUGHT', playerId: 'p1' },
  { seq: 16, t: 'DRINK', playerId: 'p1', amount: 2 },
  { seq: 17, t: 'TEXT', text: '阿明喝了 2 杯', tone: 'BAD' },
  { seq: 18, t: 'DEATH', playerId: 'p1' },
  { seq: 19, t: 'REVIVE', playerId: 'p1' },
  { seq: 20, t: 'BLACKOUT', playerId: 'p1' },
  { seq: 21, t: 'GAME_OVER', victoryType: 'HIGHEST_SCORE', winnerIds: ['p1'] },
];

const IDS = ['p1', 'p2', 'p3', 'p4'];
const online = { connected: true, bot: false };

function newState(seed: number): GameState {
  return createGame({
    gameId: 'script-test',
    seed: [seed, seed, seed, seed],
    players: IDS.map((id, i) => ({ id, nickname: `玩家${i + 1}`, isHost: i === 0 })),
    houseRules: DEFAULT_HOUSE_RULES,
    startedAt: 0,
  });
}

/** 直接跑引擎：每一步記下事件與送出的腳本 */
function record(seed: number, steps: number): { events: GameEvent[]; script: Script }[] {
  const out: { events: GameEvent[]; script: Script }[] = [];
  const sent: Script[] = [];
  const commits: GameEvent[][] = [];
  const g = new GameSession(newState(seed), {
    viewers: () => [],
    seats: () => Object.fromEntries(IDS.map((id) => [id, online])),
    now: () => 0,
    strictLeaks: true,
    onCommit: (_p, _a, _n, _v, events) => commits.push(events),
    sendScript: (msg) => {
      sent.push(msg);
      return false;
    },
  });
  sessions.push(g);
  const rand = makeRand(seed);
  for (let i = 0; i < steps && g.state.phase !== 'GAME_OVER'; i++) {
    const a = randomAction(g.state, rand);
    if (!a) break;
    const before = sent.length;
    g.dispatch(a);
    const events = commits.at(-1) ?? [];
    const script: Script =
      sent.length > before
        ? (sent.at(-1) ?? { scriptId: '', actions: [] })
        : { scriptId: '', actions: [] };
    out.push({ events, script });
  }
  return out;
}

describe('P2-27 演出腳本', () => {
  it('A1 對照表：每個 VisualAction 類型至少一個事件能產生它', () => {
    const kinds = new Set(buildScript(SAMPLES).map((a) => a.kind));
    expect([...kinds].sort()).toEqual(Object.keys(ALL_KINDS).sort());
    // 私有事件不產生演出
    expect(
      buildScript([
        { seq: 1, t: 'PEEK', playerId: 'p1', title: '偷看', cards: [] },
        { seq: 2, t: 'SEE_HAND', playerId: 'p1', targetId: 'p2', templateIds: ['I01'] },
      ]),
    ).toEqual([]);
  });

  it('A2 私有道具抽牌 → 只有 DRAW_HIDDEN，沒有牌名', () => {
    let checked = 0;
    for (const { events, script } of record(21, 1500)) {
      for (const e of events) {
        if (e.t !== 'ITEM_GAIN') continue;
        const json = JSON.stringify(script);
        expect(json).not.toContain(`"${e.templateId}"`);
        if (events.some((x) => x.t === 'DRAW_HIDDEN' && x.deck === 'ITEM'))
          expect(
            script.actions.some(
              (a) => a.kind === 'DRAW_HIDDEN' && a.deck === 'ITEM' && a.playerId === e.playerId,
            ),
          ).toBe(true);
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('A3 每次詢問的反應窗 → 只有 FATE_FLOWING，無 playerId', () => {
    expect(buildScript([{ seq: 1, t: 'FATE_FLOWING' }])).toEqual([
      { kind: 'FATE_FLOWING', ms: FATE_FLOWING_MS },
    ]);
    let seen = 0;
    for (const { script } of record(5, 1500))
      for (const a of script.actions)
        if (a.kind === 'FATE_FLOWING') {
          expect(Object.keys(a).sort()).toEqual(['kind', 'ms']);
          seen += 1;
        }
    expect(seen).toBeGreaterThan(0);
  });

  it('A5 外洩掃描所有腳本', () => {
    for (const seed of [1, 2, 3]) {
      const g = newState(seed);
      for (const { events, script } of record(seed, 800)) {
        expect(findLeaks(g, script, null)).toEqual([]);
        // 腳本只由公開事件產生
        expect(script.actions).toEqual(buildScript(publicEvents(events)));
      }
    }
  });

  it('A4 大螢幕不回 ACK → 逾時後手機收到最新投影；回 ACK 立即送；大螢幕離線不等', async () => {
    server = await startGameServer({
      port: 0,
      host: '127.0.0.1',
      roomPin: '1234',
      scriptAckMs: 300,
    });
    const open = async (auth: Record<string, string> = {}) => {
      if (!server) throw new Error('伺服器未啟動');
      const c: Client = connect(`http://127.0.0.1:${server.port}`, {
        transports: ['websocket'],
        reconnection: false,
        auth,
      });
      clients.push(c);
      await new Promise((r) => c.on('connect', () => r(null)));
      return c;
    };
    const phones: { c: Client; views: ViewMsg[] }[] = [];
    for (let i = 0; i < 3; i++) {
      const c = await open();
      const p = { c, views: [] as ViewMsg[] };
      c.on('S2C_VIEW', (v) => p.views.push(v));
      await c.emitWithAck('C2S_JOIN_ROOM', {
        clientMsgId: mid(),
        payload: { roomPin: '1234', nickname: `玩家${i + 1}`, seatPin: '0000' },
      });
      phones.push(p);
    }
    const screen = await open({ screenKey: server.screenKey });
    const scripts: Script[] = [];
    screen.on('S2C_EXECUTE_SCRIPT', (s) => scripts.push(s));
    await phones[0]?.c.emitWithAck('C2S_HOST_START_GAME', { clientMsgId: mid(), payload: {} });
    const g = server.room.game;
    if (!g) throw new Error('尚未開局');
    const latest = () => phones.map((p) => p.views.at(-1)?.stateVersion ?? -1);
    const until = async (cond: () => boolean, ms = 3000) => {
      const end = Date.now() + ms;
      while (!cond()) {
        if (Date.now() > end) throw new Error('等待逾時');
        await new Promise((r) => setTimeout(r, 5));
      }
    };
    await until(() => latest().every((v) => v === g.stateVersion));

    // 推進到產生演出的一步
    const rand = makeRand(8);
    // 一次推進一步，等演出經 socket 送達（沒有演出的步驟繼續推進）
    const step = async () => {
      const before = scripts.length;
      for (let i = 0; i < 50; i++) {
        const a = randomAction(g.state, rand);
        if (!a) throw new Error('沒有合法動作');
        g.dispatch(a);
        await new Promise((r) => setTimeout(r, 20));
        if (scripts.length > before) return;
      }
      throw new Error('50 步內沒有產生演出');
    };
    // 不回 ACK：手機在逾時前停在舊版本
    await step();
    await until(() => scripts.length > 0);
    const t0 = Date.now();
    expect(latest().every((v) => v < g.stateVersion)).toBe(true);
    await until(() => latest().every((v) => v === g.stateVersion));
    expect(Date.now() - t0).toBeGreaterThanOrEqual(200);

    // 回 ACK：立即送
    const n = scripts.length;
    await step();
    await until(() => scripts.length > n);
    expect(latest().every((v) => v < g.stateVersion)).toBe(true);
    await screen.emitWithAck('C2S_SCRIPT_ACK', {
      clientMsgId: mid(),
      payload: { scriptId: scripts.at(-1)?.scriptId ?? '' },
    });
    await until(() => latest().every((v) => v === g.stateVersion), 150);

    // 大螢幕離線：不等待
    screen.close();
    await new Promise((r) => setTimeout(r, 50));
    const a = randomAction(g.state, rand);
    if (!a) throw new Error('沒有合法動作');
    g.dispatch(a);
    await until(() => latest().every((v) => v === g.stateVersion), 150);
  });
});
