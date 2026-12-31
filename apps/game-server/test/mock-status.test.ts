/** 示意圖需要、由伺服器補的資料：下一位、對決獎懲、黑市價格、開局設定、改暱稱、不喝酒、戰績名單 */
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
  toDecisionRequest,
  toPrivateGamePart,
  toPublicGameView,
  type EngineAction,
  type GameEvent,
  type GameState,
} from '@tavern/game-rules';
import {
  DEFAULT_HOUSE_RULES,
  type ClientToServerEvents,
  type PrivateView,
  type PublicView,
  type ServerToClientEvents,
} from '@tavern/protocol';
import { duelLoss, duelStakes, nextPlayerOf, setupOf, withPrices } from '../src/public-status.ts';
import { startGameServer, type GameServer } from '../src/server.ts';

/** 隨機打幾局，每一步交給 look 檢查 */
function play(
  seeds: number,
  look: (prev: GameState, action: EngineAction, next: GameState, events: GameEvent[]) => void,
) {
  for (let seed = 1; seed <= seeds; seed++) {
    let s = createGame({
      gameId: 'g',
      seed: [seed, 2, 3, 4],
      startedAt: 0,
      houseRules: DEFAULT_HOUSE_RULES,
      players: ['a', 'b', 'c', 'd'].map((id, i) => ({ id, nickname: id, isHost: i === 0 })),
    });
    const rand = makeRand(seed);
    for (let i = 0; i < 1200 && s.phase !== 'GAME_OVER'; i++) {
      const action = randomAction(s, rand);
      if (!action) break;
      const r = applyAction(s, action);
      look(s, action, r.state, r.events);
      s = r.state;
    }
  }
}

describe('與引擎一致', () => {
  it('對決：說明的失去生命就是實際失去的，沒有對決時不說明', () => {
    let seen = 0;
    play(6, (prev, _a, _n, events) => {
      const d = prev.duel;
      if (!d) return expect(duelStakes(prev)).toBeNull();
      expect(duelStakes(prev)).toBeTruthy();
      const end = events.find((e) => e.t === 'DUEL_END');
      if (end?.t !== 'DUEL_END' || (d.mode !== 'NORMAL' && d.mode !== 'POWER')) return;
      if (d.mode === 'POWER' && end.winnerId === d.attackerId) return;
      if (events.some((e) => e.t === 'ITEM_USED')) return; // 木盾是私有資料，不在說明裡
      const lost = events
        .map((e) => (e.t === 'TEXT' ? /失去 (\d+) 生命（對決落敗）/.exec(e.text)?.[1] : null))
        .find((x) => x);
      if (!lost) return;
      const hp = prev.players[end.loserId]?.hp ?? 0;
      expect(Number(lost)).toBe(Math.min(hp, duelLoss(prev, d, end.winnerId)));
      seen += 1;
    });
    expect(seen).toBeGreaterThan(5);
  });

  it('下一位：回合換人時就是先前說的那一位', () => {
    let seen = 0;
    play(3, (prev, _a, next, events) => {
      const acted = events.filter((e) => e.t === 'TURN_START').map((e) => e.playerId);
      if (acted.length === 0) return;
      // 結束回合的這一步可能又讓人暫停，只看狀態沒變的
      const paused = (s: GameState) =>
        s.turnOrder.filter((id) => s.players[id]?.statuses.some((x) => x.statusId === 'PAUSED'));
      if (acted.some((id) => !paused(prev).includes(id) && id !== next.turnOwnerId)) return;
      if (next.phase === 'GAME_OVER' || next.turnOwnerId === prev.turnOwnerId) return;
      expect(nextPlayerOf(prev)).toBe(next.turnOwnerId);
      seen += 1;
    });
    expect(seen).toBeGreaterThan(20);
  });

  it('黑市：買下後真的剩這麼多晶石、棄這麼多張', () => {
    let seen = 0;
    play(8, (prev, action, next, events) => {
      if (action.type !== 'DECIDE' || prev.pending?.kind !== 'DECISION') return;
      const pid = action.playerId;
      const req = toDecisionRequest(prev, pid);
      if (req?.kind !== 'BLACK_MARKET_BUY') return;
      const { blackMarket } = toPublicGameView(prev, { seats: {}, hostId: 'a', now: 0 });
      const hand = toPrivateGamePart(prev, pid).items.length;
      const shown = withPrices(prev, req, blackMarket, hand);
      for (const x of shown.excluded ?? []) {
        expect(blackMarket.map((m) => m.id)).toContain(x.id);
        expect(req.options.map((o) => o.id)).not.toContain(x.id);
      }
      const buy = shown.options.find((o) => o.id === action.optionIds[0])?.buy;
      if (!buy) return expect(action.optionIds[0]).toBe('NONE');
      expect(buy.price + buy.crystalsLeft).toBe(prev.players[pid]?.crystals);
      if (buy.basePrice !== undefined) expect(buy.basePrice).toBeGreaterThan(buy.price);
      if (buy.price > 0)
        expect(events).toContainEqual(
          expect.objectContaining({ t: 'STAT', stat: 'CRYSTALS', to: buy.crystalsLeft }),
        );
      if (buy.discard > 0)
        expect(next.pending).toMatchObject({
          request: { kind: 'DISCARD_TO_LIMIT', pick: { min: buy.discard } },
        });
      seen += 1;
    });
    expect(seen).toBeGreaterThan(3);
  });

  it('開局設定：月相上限與起始晶石', () => {
    expect([2, 3, 4, 5, 6].map((n) => setupOf(n).moonMax)).toEqual([9, 9, 12, 10, 12]);
    expect(setupOf(4)).toEqual({ moonMax: 12, crystals: 4, lastSeatCrystals: 5 });
  });

  it('最後一輪輪完就沒有下一位；要暫停的人跳過', () => {
    const p = (paused = false) => ({ statuses: paused ? [{ statusId: 'PAUSED' }] : [] });
    const s = Object.assign({} as GameState, {
      phase: 'IN_TURN',
      turnOrder: ['a', 'b', 'c', 'd'],
      startingPlayerId: 'a',
      turnOwnerId: 'b',
      isFinalRound: true,
      players: { a: p(), b: p(), c: p(true), d: p() },
    });
    expect(nextPlayerOf(s)).toBe('d');
    expect(nextPlayerOf({ ...s, turnOwnerId: 'd' })).toBeNull();
    expect(nextPlayerOf({ ...s, turnOwnerId: 'd', isFinalRound: false })).toBe('a');
  });
});

type Client = Socket<ServerToClientEvents, ClientToServerEvents>;
interface View {
  publicView: PublicView;
  privateView?: PrivateView;
}

describe('大廳與大螢幕', () => {
  let server: GameServer | null = null;
  let dir = '';
  let seq = 0;
  const clients: Client[] = [];
  const env = <P>(payload: P) => ({
    clientMsgId: `mock-${String(++seq).padStart(6, '0')}`,
    payload,
  });

  afterEach(async () => {
    for (const c of clients.splice(0)) c.close();
    await server?.close();
    server = null;
    rmSync(dir, { recursive: true, force: true });
  });

  const open = async (auth: Record<string, string> = {}) => {
    const c: Client = connect(`http://127.0.0.1:${server?.port}`, {
      transports: ['websocket'],
      reconnection: false,
      auth,
    });
    clients.push(c);
    const box: { view: View | null } = { view: null };
    c.on('S2C_VIEW', (v) => (box.view = v));
    await new Promise((r) => c.on('connect', () => r(null)));
    return { c, box };
  };

  it('改暱稱、不喝酒只給房主、戰績名單不帶 profileId', async () => {
    dir = mkdtempSync(join(tmpdir(), 'tavern-mock-'));
    server = await startGameServer({
      port: 0,
      host: '127.0.0.1',
      roomPin: '1234',
      dataDir: dir,
      screenKey: 'k',
    });
    const host = await open();
    const guest = await open();
    const screen = await open({ screenKey: 'k' });
    expect(await guest.c.emitWithAck('C2S_RENAME', env({ nickname: '沒入座' }))).toMatchObject({
      code: 'FORBIDDEN',
    });
    for (const [x, nickname] of [
      [host, '甲'],
      [guest, '乙'],
    ] as const)
      await x.c.emitWithAck('C2S_JOIN_ROOM', env({ roomPin: '1234', nickname, seatPin: '0000' }));

    expect(await guest.c.emitWithAck('C2S_RENAME', env({ nickname: ' 小乙 ' }))).toMatchObject({
      ok: true,
    });
    expect(await guest.c.emitWithAck('C2S_NO_ALCOHOL', env({}))).toMatchObject({ ok: true });
    await host.c.emitWithAck('C2S_HELLO', env({}));
    await screen.c.emitWithAck('C2S_HELLO', env({}));
    expect(host.box.view?.publicView.lobby?.seats.map((s) => s.nickname)).toEqual(['甲', '小乙']);
    expect(host.box.view?.privateView?.host?.noAlcohol).toEqual(['小乙']);
    expect(JSON.stringify([guest.box.view, screen.box.view])).not.toContain('noAlcohol');

    const board = new Promise((r) => screen.c.once('S2C_RECORD_BOARD', r));
    expect(await guest.c.emitWithAck('C2S_LIST_RECORDS', env({}))).toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(await screen.c.emitWithAck('C2S_LIST_RECORDS', env({}))).toMatchObject({ ok: true });
    const { players } = (await board) as { players: Record<string, unknown>[] };
    expect(players.map((p) => p['nickname']).sort()).toEqual(['小乙', '甲'].sort());
    expect(Object.keys(players[0] ?? {}).sort()).toEqual([
      'games',
      'lastSeenAt',
      'nickname',
      'wins',
    ]);

    const houseRules = { ...DEFAULT_HOUSE_RULES, penaltyTheme: 'NON_ALCOHOL_PARTY' as const };
    await host.c.emitWithAck('C2S_HOST_UPDATE_LOBBY', env({ houseRules }));
    expect(host.box.view?.privateView?.host).not.toHaveProperty('noAlcohol');
  });

  it('可接續的存檔帶輪數、已玩時間與月相', async () => {
    dir = mkdtempSync(join(tmpdir(), 'tavern-mock-'));
    const boot = () =>
      startGameServer({ port: 0, host: '127.0.0.1', roomPin: '1234', dataDir: dir });
    server = await boot();
    const phones = [];
    for (const nickname of ['甲', '乙', '丙']) {
      const p = await open();
      await p.c.emitWithAck('C2S_JOIN_ROOM', env({ roomPin: '1234', nickname, seatPin: '0000' }));
      phones.push(p);
    }
    await phones[0]?.c.emitWithAck('C2S_HOST_START_GAME', env({}));
    for (const c of clients.splice(0)) c.close();
    await server.close();
    server = await boot();
    const { c, box } = await open();
    await c.emitWithAck('C2S_HELLO', env({}));
    const [save] = box.view?.publicView.lobby?.resumable ?? [];
    expect(save).toMatchObject({ round: 1, moon: { max: 9 } });
    expect(save?.playedMs).toBeGreaterThanOrEqual(0);
    expect(save?.playedMs).toBeLessThan(60_000);
  });
});
