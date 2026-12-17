import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createGame,
  eventsToLog,
  makeRand,
  randomAction,
  type GameEvent,
  type GameState,
} from '@tavern/game-rules';
import { DEFAULT_HOUSE_RULES } from '@tavern/protocol';
import { Recorder, restoreGame } from '../src/saves.ts';
import { GameSession, type SessionOptions } from '../src/session.ts';
import { Storage } from '../src/storage/index.ts';

const dirs: string[] = [];
const sessions: GameSession[] = [];
afterEach(() => {
  for (const g of sessions.splice(0)) g.stop();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const IDS = ['p1', 'p2', 'p3', 'p4'];
const online = { connected: true, bot: false };

function newState(): GameState {
  return createGame({
    gameId: 'log-test',
    seed: [7, 7, 7, 7],
    players: IDS.map((id, i) => ({ id, nickname: `玩家${i + 1}`, isHost: i === 0 })),
    houseRules: DEFAULT_HOUSE_RULES,
    startedAt: 0,
  });
}

/** 所有座位與大螢幕都掛上連線：每次送投影都經過嚴格的外洩檢查 */
function session(state: GameState, extra: Partial<SessionOptions> = {}): GameSession {
  const g = new GameSession(state, {
    viewers: () => [null, ...IDS].map((viewer) => ({ viewer, send: () => undefined })),
    seats: () => Object.fromEntries(IDS.map((id) => [id, online])),
    now: () => 0,
    strictLeaks: true,
    ...extra,
  });
  sessions.push(g);
  return g;
}

function play(g: GameSession, steps: number, seed = 3): void {
  const rand = makeRand(seed);
  for (let i = 0; i < steps && g.state.phase !== 'GAME_OVER'; i++) {
    const a = randomAction(g.state, rand);
    if (!a) break;
    g.dispatch(a);
  }
}

const log = (g: GameSession, viewer: string | null) => {
  const v = g.view(viewer);
  return viewer ? (v.privateView?.log ?? []) : v.publicView.log;
};

describe('P2-21 遊戲事件紀錄', () => {
  it('A1 A 取得道具：A 的私有紀錄有牌名，其他人看不到（公開紀錄也沒有）', () => {
    const g = session(newState());
    const rand = makeRand(3);
    let found: { owner: string; seq: number; text: string } | null = null;
    for (let i = 0; i < 2000 && !found && g.state.phase !== 'GAME_OVER'; i++) {
      const a = randomAction(g.state, rand);
      if (!a) break;
      g.dispatch(a);
      for (const id of IDS) {
        const hit = log(g, id).find((e) => e.text.startsWith('你取得「'));
        if (hit) found = { owner: id, seq: hit.seq, text: hit.text };
      }
    }
    if (!found) throw new Error('2000 步內沒有人取得道具');
    const { owner, seq, text } = found;
    const name = text.slice('你取得「'.length, text.indexOf('」'));
    expect(name.length).toBeGreaterThan(0);
    expect(log(g, null).some((e) => e.seq === seq)).toBe(false);
    for (const id of IDS.filter((x) => x !== owner))
      expect(log(g, id).some((e) => e.seq === seq)).toBe(false);
    // 其他人從公開紀錄看到「X取得 1 張道具（原因）」，不含牌名
    const nick = g.state.players[owner]?.nickname ?? '';
    const shown = log(g, null).filter((e) => e.text.startsWith(`${nick}取得 1 張道具`));
    expect(shown.length).toBeGreaterThan(0);
    for (const e of shown) expect(e.text).not.toContain(name);
    // 私有紀錄只含本人的：不重複公開紀錄
    const pub = new Set(log(g, null).map((e) => e.seq));
    expect(log(g, owner).filter((e) => pub.has(e.seq))).toEqual([]);
  });

  it('A2 紀錄上限 50 筆，超出捨棄最舊', () => {
    const all: GameEvent[] = [];
    const g = session(newState(), {
      viewers: () => [],
      onCommit: (_p, _a, _n, _v, events) => all.push(...events),
    });
    play(g, 400);
    const full = eventsToLog(g.state, all, null);
    expect(full.length).toBeGreaterThan(50);
    expect(log(g, null)).toEqual(full.slice(-50));
    for (const id of IDS) {
      const pub = new Set(full.map((e) => e.seq));
      const mine = eventsToLog(g.state, all, id).filter((e) => !pub.has(e.seq));
      expect(log(g, id)).toEqual(mine.slice(-50));
      expect(log(g, id).length).toBeLessThanOrEqual(50);
    }
  });

  it('A3 存檔還原後紀錄完整（公開與每人私有都相同）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tavern-log-'));
    dirs.push(dir);
    const storage = new Storage(dir);
    const state = newState();
    const rec = new Recorder(
      storage,
      () => [],
      () => 0,
    );
    rec.snapshot(state, 0);
    const g = session(state, { viewers: () => [], onCommit: rec.record.bind(rec) });
    play(g, 300);

    const r = restoreGame(storage, state.gameId);
    if (typeof r === 'string') throw new Error(r);
    const back = session(r.state, { stateVersion: r.stateVersion, pastEvents: r.pastEvents });
    expect(back.stateVersion).toBe(g.stateVersion);
    expect(log(back, null)).toEqual(log(g, null));
    for (const id of IDS) expect(log(back, id)).toEqual(log(g, id));
  });

  it('A4 外洩掃描通過：每次送出的投影（含紀錄）都經過嚴格檢查', () => {
    // strictLeaks: true 時任何外洩會直接丟錯；跑多個種子的完整流程
    for (const seed of [1, 2]) {
      const g = session(newState());
      expect(() => {
        play(g, 300, seed);
      }).not.toThrow();
      expect(g.leaks).toBe(0);
    }
  }, 30_000); // 每步對 5 條連線做外洩檢查，較慢

  it('撤銷會一併移除被撤銷動作的紀錄', () => {
    const g = session(newState());
    play(g, 30);
    const pre = { pub: log(g, null), mine: IDS.map((id) => log(g, id)) };
    const a = randomAction(g.state, makeRand(9));
    if (!a) throw new Error('沒有合法動作');
    g.dispatch(a);
    g.undo();
    expect(log(g, null)).toEqual(pre.pub);
    expect(IDS.map((id) => log(g, id))).toEqual(pre.mine);
  });
});
