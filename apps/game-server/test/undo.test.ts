import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import {
  availableActions,
  createGame,
  makeRand,
  randomAction,
  type EngineAction,
  type GameState,
} from '@tavern/game-rules';
import {
  DEFAULT_HOUSE_RULES,
  type ClientToServerEvents,
  type CommandResult,
  type ServerToClientEvents,
} from '@tavern/protocol';
import { Room } from '../src/room.ts';
import { restoreGame } from '../src/saves.ts';
import { startGameServer, type GameServer } from '../src/server.ts';
import { GameSession, type ViewMsg } from '../src/session.ts';
import { Storage } from '../src/storage/index.ts';
import { requestUndo } from '../src/undo.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;
interface Conn {
  c: Client;
  pid: string;
  views: ViewMsg[];
}

let server: GameServer | null = null;
const clients: Client[] = [];
const dirs: string[] = [];
let seq = 0;
const mid = () => `undo-${String(++seq).padStart(6, '0')}`;
const hash = (s: GameState) => createHash('sha256').update(JSON.stringify(s)).digest('hex');

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function table(): Promise<{ players: Conn[]; dataDir: string }> {
  const dataDir = mkdtempSync(join(tmpdir(), 'tavern-undo-'));
  dirs.push(dataDir);
  server = await startGameServer({ port: 0, host: '127.0.0.1', roomPin: '1234', dataDir });
  const players: Conn[] = [];
  for (let i = 0; i < 4; i++) {
    const c: Client = connect(`http://127.0.0.1:${server.port}`, {
      transports: ['websocket'],
      reconnection: false,
    });
    clients.push(c);
    const p: Conn = { c, pid: '', views: [] };
    c.on('S2C_VIEW', (v) => p.views.push(v));
    c.on('S2C_WELCOME', (w) => (p.pid = w.playerId));
    await new Promise((r) => c.on('connect', () => r(null)));
    await c.emitWithAck('C2S_JOIN_ROOM', {
      clientMsgId: mid(),
      payload: { roomPin: '1234', nickname: `玩家${i + 1}`, seatPin: '0000' },
    });
    players.push(p);
  }
  await players[0]?.c.emitWithAck('C2S_HOST_START_GAME', { clientMsgId: mid(), payload: {} });
  await until(() => players.every((p) => p.views.at(-1)?.publicView.phase === 'IN_GAME'));
  return { players, dataDir };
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

/** 推進到「非房主玩家可以擲骰」為止 */
function toRollOf(hostId: string): string {
  const rand = makeRand(99);
  for (let i = 0; i < 3000; i++) {
    const s = game().state;
    const p = s.pending;
    if (
      p?.kind === 'FREE_ACTION' &&
      p.playerId !== hostId &&
      availableActions(s, p.playerId)?.canRoll
    )
      return p.playerId;
    if (s.phase === 'GAME_OVER') break;
    const a = randomAction(s, rand);
    if (!a) break;
    game().dispatch(a);
  }
  throw new Error('3000 步內沒有出現非房主擲骰');
}

const roll = (pid: string): EngineAction => ({
  type: 'PLAYER_ACTION',
  playerId: pid,
  action: { type: 'ROLL' },
});

const undo = (host: Conn): Promise<CommandResult> =>
  host.c.emitWithAck('C2S_HOST_UNDO', { clientMsgId: mid(), payload: {} });

/** 動作者收到撤銷請求後回覆 */
async function answer(actor: Conn, accept: boolean): Promise<CommandResult> {
  await until(() => Boolean(actor.views.at(-1)?.privateView?.undoRequest));
  const req = actor.views.at(-1)?.privateView?.undoRequest;
  if (!req) throw new Error('沒有收到撤銷請求');
  return actor.c.emitWithAck('C2S_UNDO_RESPONSE', {
    clientMsgId: mid(),
    payload: { requestId: req.requestId, accept },
  });
}

describe('P2-05 撤銷上一步', () => {
  it('A1 撤銷後狀態雜湊與該動作前相同（存檔紀錄也同步）', async () => {
    const { players, dataDir } = await table();
    const [host] = players;
    if (!host) throw new Error('沒有房主');
    const pid = toRollOf(host.pid);
    const actor = players.find((p) => p.pid === pid);
    if (!actor) throw new Error('找不到動作者');
    const before = hash(game().state);
    expect(game().dispatch(roll(pid))).toMatchObject({ ok: true });
    expect(hash(game().state)).not.toBe(before);

    expect(await undo(host)).toMatchObject({ ok: true });
    expect(actor.views.at(-1)?.privateView?.undoRequest ?? null).toBeNull();
    await until(() => Boolean(actor.views.at(-1)?.privateView?.undoRequest));
    expect(actor.views.at(-1)?.privateView?.undoRequest?.actionText).toBe('擲骰');
    // 其他人看不到撤銷請求
    for (const p of players.filter((x) => x !== actor))
      expect(p.views.at(-1)?.privateView?.undoRequest ?? null).toBeNull();
    expect(await answer(actor, true)).toMatchObject({ ok: true });
    expect(hash(game().state)).toBe(before);

    // 存檔：重啟還原也得到撤銷後的狀態
    const r = restoreGame(new Storage(dataDir), game().state.gameId);
    if (typeof r === 'string') throw new Error(r);
    expect(hash(r.state)).toBe(before);
  });

  it('P2-11 道具偏好隨時可設；不算上一步、不作廢撤銷請求、撤銷後仍保留', async () => {
    const { players, dataDir } = await table();
    const [host] = players;
    if (!host) throw new Error('沒有房主');
    const pid = toRollOf(host.pid);
    const actor = players.find((p) => p.pid === pid);
    const other = players.find((p) => p.pid !== pid);
    if (!actor || !other) throw new Error('找不到玩家');
    const setPrefs = (prefs: Record<string, 'NEVER' | 'ASK'>) =>
      other.c.emitWithAck('C2S_SET_REACTION_PREFS', { clientMsgId: mid(), payload: { prefs } });
    const before = game().state;
    expect(game().dispatch(roll(pid))).toMatchObject({ ok: true });

    // 不是他的回合也能設；回傳的投影帶得到
    expect(await setPrefs({ ITEM_15_HANGOVER_HERB: 'NEVER' })).toMatchObject({ ok: true });
    await until(
      () => other.views.at(-1)?.privateView?.reactionPrefs['ITEM_15_HANGOVER_HERB'] === 'NEVER',
    );
    expect(await undo(host)).toMatchObject({ ok: true });
    // 請求還在等回覆時又改了一次
    expect(await setPrefs({ ITEM_18_WOODEN_SHIELD: 'ASK' })).toMatchObject({ ok: true });
    expect(await answer(actor, true)).toMatchObject({ ok: true });

    const prefs = {
      ITEM_15_HANGOVER_HERB: 'NEVER' as const,
      ITEM_18_WOODEN_SHIELD: 'ASK' as const,
    };
    const expected = { ...before, reactionPrefs: { [other.pid]: prefs } };
    expect(hash(game().state)).toBe(hash(expected));
    const r = restoreGame(new Storage(dataDir), game().state.gameId);
    if (typeof r === 'string') throw new Error(r);
    expect(hash(r.state)).toBe(hash(expected));
  });

  it('A2 撤銷後重做同一選擇 → 與原本結果相同（亂數也回溯）', async () => {
    const { players } = await table();
    const [host] = players;
    if (!host) throw new Error('沒有房主');
    const pid = toRollOf(host.pid);
    const actor = players.find((p) => p.pid === pid);
    if (!actor) throw new Error('找不到動作者');
    game().dispatch(roll(pid));
    const after = hash(game().state);
    await undo(host);
    await answer(actor, true);
    expect(game().dispatch(roll(pid))).toMatchObject({ ok: true });
    expect(hash(game().state)).toBe(after);
  });

  it('A3 動作者拒絕 → 狀態不變', async () => {
    const { players } = await table();
    const [host] = players;
    if (!host) throw new Error('沒有房主');
    const pid = toRollOf(host.pid);
    const actor = players.find((p) => p.pid === pid);
    if (!actor) throw new Error('找不到動作者');
    game().dispatch(roll(pid));
    const after = hash(game().state);
    await undo(host);
    expect(await answer(actor, false)).toMatchObject({ ok: true });
    expect(hash(game().state)).toBe(after);
    expect(game().undoRequest).toBeNull();
    // 只有回覆者能回；過期的請求 → STALE
    expect(
      await host.c.emitWithAck('C2S_UNDO_RESPONSE', {
        clientMsgId: mid(),
        payload: { requestId: 'gone', accept: true },
      }),
    ).toMatchObject({ ok: false, code: 'STALE' });
  });

  it('A4 遷移後第一步、遊戲結束後 → 撤銷被拒並說明原因', async () => {
    // 遊戲結束後
    const { players } = await table();
    const [host] = players;
    if (!host) throw new Error('沒有房主');
    game().dispatch({ type: 'END_GAME_EARLY' });
    expect(game().state.phase).toBe('GAME_OVER');
    expect(await undo(host)).toMatchObject({
      ok: false,
      code: 'INVALID',
      message: '遊戲結束後不能撤銷',
    });

    // 遷移後的第一步（從舊版存檔遷移而來的局）
    const state = createGame({
      gameId: 'migrated',
      seed: [1, 2, 3, 4],
      players: [1, 2, 3].map((i) => ({ id: `p${i}`, nickname: `玩家${i}`, isHost: i === 1 })),
      houseRules: DEFAULT_HOUSE_RULES,
      startedAt: 0,
    });
    const room = new Room('1234');
    const online = { connected: true, bot: false };
    const session = new GameSession(state, {
      viewers: () => [],
      seats: () => ({ p1: online, p2: online, p3: online }),
      now: () => 0,
      strictLeaks: true,
      migrated: true,
    });
    room.game = session;
    const ctx = { room, conn: { playerId: 'p1' }, now: () => 0 };
    expect(requestUndo(ctx)).toMatchObject({ message: '沒有可撤銷的動作' });
    const rand = makeRand(5);
    const first = randomAction(session.state, rand);
    if (!first) throw new Error('沒有合法動作');
    session.dispatch(first);
    expect(requestUndo(ctx)).toMatchObject({
      ok: false,
      code: 'INVALID',
      message: '遷移後的第一步不能撤銷',
    });
    // 第二步起可以撤銷（或因不是玩家動作而被拒，但不再是遷移原因）
    const second = randomAction(session.state, rand);
    if (!second) throw new Error('沒有合法動作');
    session.dispatch(second);
    expect(requestUndo(ctx)).not.toMatchObject({ message: '遷移後的第一步不能撤銷' });
    session.stop();
  });

  it('A5 連續撤銷只允許一步；動作者離線時由房主直接決定', async () => {
    const { players } = await table();
    const [host] = players;
    if (!host) throw new Error('沒有房主');
    const pid = toRollOf(host.pid);
    const actor = players.find((p) => p.pid === pid);
    if (!actor) throw new Error('找不到動作者');
    const before = hash(game().state);
    game().dispatch(roll(pid));
    // 動作者離線 → 房主的撤銷直接生效
    actor.c.close();
    await until(() => !game().isOnline(pid));
    expect(await undo(host)).toMatchObject({ ok: true });
    expect(hash(game().state)).toBe(before);
    expect(await undo(host)).toMatchObject({
      ok: false,
      code: 'INVALID',
      message: '只能撤銷一步',
    });
  });
});
