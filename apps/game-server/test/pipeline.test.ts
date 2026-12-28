import { afterEach, describe, expect, it } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import { createGame } from '@tavern/game-rules';
import {
  DEFAULT_HOUSE_RULES,
  type ClientToServerEvents,
  type CommandResult,
  type ServerToClientEvents,
} from '@tavern/protocol';
import { startGameServer, type GameServer } from '../src/server.ts';
import { GameSession, type ViewMsg } from '../src/session.ts';

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;

let server: GameServer;
const clients: Client[] = [];
let seq = 0;
const mid = () => `pipe-${String(++seq).padStart(6, '0')}`;

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server.close();
});

interface Player {
  c: Client;
  pid: string;
  last: ViewMsg | null;
  views: ViewMsg[];
}

/** 開伺服器、4 人入座（第一位為房主）並開局 */
async function startTable(opts: { decisionTimeoutMs?: number } = {}): Promise<Player[]> {
  server = await startGameServer({ port: 0, host: '127.0.0.1', roomPin: '1234', ...opts });
  const players: Player[] = [];
  for (let i = 0; i < 4; i++) {
    const c: Client = connect(`http://127.0.0.1:${server.port}`, {
      transports: ['websocket'],
      reconnection: false,
    });
    clients.push(c);
    await new Promise((r) => c.on('connect', () => r(null)));
    const p: Player = { c, pid: '', last: null, views: [] };
    c.on('S2C_VIEW', (v) => {
      p.last = v;
      p.views.push(v);
    });
    const w = new Promise<string>((r) => c.once('S2C_WELCOME', (x) => r(x.playerId)));
    await c.emitWithAck('C2S_JOIN_ROOM', {
      clientMsgId: mid(),
      payload: { roomPin: '1234', nickname: `玩家${i + 1}`, seatPin: '0000' },
    });
    p.pid = await w;
    players.push(p);
  }
  const first = players[0];
  if (!first) throw new Error('沒有房主');
  expect(
    await first.c.emitWithAck('C2S_HOST_START_GAME', { clientMsgId: mid(), payload: {} }),
  ).toEqual({ ok: true, stateVersion: 0 });
  await until(() => players.every((p) => p.last?.publicView.phase === 'IN_GAME'));
  return players;
}

async function until(cond: () => boolean, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('等待逾時');
    await new Promise((r) => setTimeout(r, 5));
  }
}

const game = () => {
  const g = server.room.game;
  if (!g) throw new Error('尚未開局');
  return g;
};

/** 依最新投影替這位玩家做一個合理動作；沒有輪到他時回 null */
function botMove(p: Player): Promise<CommandResult> | null {
  const v = p.last;
  const d = v?.privateView?.decision;
  if (d && d.responderPlayerId === p.pid) {
    const ids = d.options.map((o) => o.id);
    const ordered = [d.defaultOptionId, ...ids.filter((x) => x !== d.defaultOptionId)];
    const optionIds =
      d.pick.min === 0 ? [] : ordered.filter((x) => ids.includes(x)).slice(0, d.pick.min);
    return p.c.emitWithAck('C2S_DECISION_RESPONSE', {
      clientMsgId: mid(),
      payload: { decisionId: d.decisionId, choice: { optionIds } },
    });
  }
  const av = v?.privateView?.available;
  if (av) {
    return p.c.emitWithAck('C2S_ACTION', {
      clientMsgId: mid(),
      payload: { type: av.canRoll ? 'ROLL' : 'END_TURN' },
    });
  }
  const duel = v?.publicView.game?.duel;
  if (duel?.stage === 'REPORT') {
    const side =
      duel.attackerId === p.pid ? 'attacker' : duel.defenderId === p.pid ? 'defender' : null;
    if (side && !duel.reported[side])
      return p.c.emitWithAck('C2S_DUEL_REPORT', {
        clientMsgId: mid(),
        payload: { duelId: duel.duelId, winner: 'ATTACKER' },
      });
  }
  return null;
}

/** 讓機器人一步一步推進，直到 stop() 成立；回傳所有非 ok 的回條 */
async function drive(players: Player[], stop: () => boolean, maxSteps = 5000) {
  const failures: CommandResult[] = [];
  for (let i = 0; i < maxSteps && !stop(); i++) {
    const version = game().stateVersion;
    const moves = players.map(botMove).filter((m): m is Promise<CommandResult> => m !== null);
    if (moves.length === 0) throw new Error(`沒有人能行動，卡住了（版本 ${version}）`);
    for (const r of await Promise.all(moves)) if (!r.ok) failures.push(r);
    await until(() => players.every((p) => p.last?.stateVersion === game().stateVersion));
  }
  return failures;
}

describe('P2-02 動作處理管線', () => {
  it('A1 4 人加入、房主開局 → 每人收到 S2C_VIEW，privateView 只有自己的手牌', async () => {
    const players = await startTable();
    const s = game().state;
    for (const p of players) {
      const v = p.last;
      expect(v?.stateVersion).toBe(game().stateVersion);
      expect(v?.privateView?.playerId).toBe(p.pid);
      const mine = Object.keys(s.items).filter((id) => {
        const z = s.zones[id];
        return z?.zone === 'HAND_ITEM' && z.playerId === p.pid;
      });
      expect(v?.privateView?.items.map((i) => i.instanceId).sort()).toEqual(mine.sort());
      const json = JSON.stringify(v);
      for (const [id, z] of Object.entries(s.zones))
        if (z.zone === 'HAND_ITEM' && z.playerId !== p.pid) expect(json).not.toContain(`"${id}"`);
    }
  });

  it('A2 非行動玩家送 ROLL → NOT_YOUR_TURN，狀態不變', async () => {
    const players = await startTable();
    const owner = game().state.turnOwnerId;
    const other = players.find((p) => p.pid !== owner);
    const before = JSON.stringify(game().state);
    const version = game().stateVersion;
    const r = await other?.c.emitWithAck('C2S_ACTION', {
      clientMsgId: mid(),
      payload: { type: 'ROLL' },
    });
    expect(r).toMatchObject({ ok: false, code: 'NOT_YOUR_TURN' });
    expect(JSON.stringify(game().state)).toBe(before);
    expect(game().stateVersion).toBe(version);
  });

  it('A3 過期 decisionId 的回應 → STALE', async () => {
    const players = await startTable();
    await drive(players, () => game().state.pending?.kind === 'DECISION');
    const r = await players[0]?.c.emitWithAck('C2S_DECISION_RESPONSE', {
      clientMsgId: mid(),
      payload: { decisionId: 'd-expired', choice: { optionIds: [] } },
    });
    expect(r).toMatchObject({ ok: false, code: 'STALE' });
  });

  it('決策投影帶到期時間；暫停後繼續會順延', async () => {
    const players = await startTable({ decisionTimeoutMs: 20_000 });
    const before = Date.now();
    await drive(players, () => game().state.pending?.kind === 'DECISION');
    const mine = () =>
      players.map((p) => p.last?.privateView?.decision).find((d) => d) ?? undefined;
    const endsAt = mine()?.endsAt ?? 0;
    expect(endsAt).toBe(game().decisionEndsAt);
    expect(endsAt).toBeGreaterThanOrEqual(before + 20_000);
    game().setPaused(true);
    await new Promise((r) => setTimeout(r, 50));
    game().setPaused(false);
    await until(() => (mine()?.endsAt ?? 0) > endsAt);
  });

  it('公開決策的投影帶倒數；私下決策不帶任何時間（§11.3）', async () => {
    const players = await startTable({ decisionTimeoutMs: 20_000 });
    await drive(players, () => game().state.pending?.kind === 'DECISION');
    const pending = game().state.pending;
    if (pending?.kind !== 'DECISION') throw new Error('沒有決策');
    const publicWaiting = () => game().view(null).publicView.game?.waiting;
    pending.request.secret = false;
    expect(publicWaiting()).toMatchObject({
      kind: 'DECISION',
      deadline: { endsAt: game().decisionEndsAt, totalMs: 20_000 },
    });
    pending.request.peek = true;
    expect(publicWaiting()).toMatchObject({ peek: true });
    pending.request.secret = true;
    expect(publicWaiting()).toEqual({ kind: 'FATE_FLOWING' });
  });

  it('A4 決策逾時（1 秒）後自動代行，遊戲繼續', async () => {
    const players = await startTable({ decisionTimeoutMs: 1000 });
    await drive(players, () => game().state.pending?.kind === 'DECISION');
    const p = game().state.pending;
    const id = p?.kind === 'DECISION' ? p.request.decisionId : '';
    const version = game().stateVersion;
    await new Promise((r) => setTimeout(r, 700));
    expect(game().stateVersion).toBe(version);
    await until(() => game().stateVersion > version, 2000);
    const now = game().state.pending;
    expect(now?.kind === 'DECISION' ? now.request.decisionId : null).not.toBe(id);
    // 投影經網路送達需要時間：等每位玩家都收到新版本
    await until(() => players.every((x) => x.last?.stateVersion === game().stateVersion));
  });

  it('A5 外洩測試：投影塞進他人手牌（測試替身）→ 開發模式丟錯', () => {
    const state = createGame({
      gameId: 'g-leak',
      seed: [1, 2, 3, 4],
      players: [1, 2, 3].map((i) => ({ id: `p${i}`, nickname: `玩家${i}`, isHost: i === 1 })),
      houseRules: DEFAULT_HOUSE_RULES,
      startedAt: 0,
    });
    const real = new GameSession(state, {
      viewers: () => [],
      seats: () => ({}),
      now: () => 0,
      strictLeaks: true,
    });
    const othersItem = Object.keys(state.items).find((id) => {
      const z = state.zones[id];
      return z?.zone === 'HAND_ITEM' && z.playerId === 'p2';
    });
    expect(othersItem).toBeDefined();
    const sent: ViewMsg[] = [];
    const leaky = new GameSession(state, {
      viewers: () => [{ viewer: 'p1', send: (m) => sent.push(m) }],
      seats: () => ({}),
      now: () => 0,
      strictLeaks: true,
      project: (_g, viewer) => {
        const v = real.view(viewer);
        if (!v.privateView) return v;
        const items = [...v.privateView.items, { instanceId: othersItem ?? '', templateId: 'X' }];
        return { ...v, privateView: { ...v.privateView, items } };
      },
    });
    expect(() => leaky.start()).toThrow(/外洩/);
    expect(sent).toHaveLength(0);
    leaky.stop();
  });

  it('A6 機器人透過真 socket 跑完 3 局到結算，全程無外洩、無卡住', async () => {
    const players = await startTable({ decisionTimeoutMs: 5000 });
    const host = players[0];
    for (let n = 1; n <= 3; n++) {
      if (n > 1) {
        expect(
          await host?.c.emitWithAck('C2S_HOST_START_GAME', { clientMsgId: mid(), payload: {} }),
        ).toMatchObject({ ok: true });
        await until(() => players.every((p) => p.last?.stateVersion === game().stateVersion));
      }
      const failures = await drive(players, () => game().state.phase === 'GAME_OVER');
      expect(game().state.phase, `第 ${n} 局`).toBe('GAME_OVER');
      expect(failures.filter((f) => !f.ok && f.code === 'INVALID')).toEqual([]);
      expect(players.every((p) => p.last?.publicView.phase === 'GAME_OVER')).toBe(true);
      expect(game().leaks).toBe(0);
    }
  }, 120_000);

  it('A7 暫停中所有動作回 PAUSED', async () => {
    const players = await startTable();
    game().paused = true;
    const version = game().stateVersion;
    const owner = players.find((p) => p.pid === game().state.turnOwnerId);
    const r = await owner?.c.emitWithAck('C2S_ACTION', {
      clientMsgId: mid(),
      payload: { type: 'ROLL' },
    });
    expect(r).toMatchObject({ ok: false, code: 'PAUSED' });
    const d = await owner?.c.emitWithAck('C2S_DECISION_RESPONSE', {
      clientMsgId: mid(),
      payload: { decisionId: 'd1', choice: { optionIds: [] } },
    });
    expect(d).toMatchObject({ ok: false, code: 'PAUSED' });
    expect(game().stateVersion).toBe(version);
  });
});
