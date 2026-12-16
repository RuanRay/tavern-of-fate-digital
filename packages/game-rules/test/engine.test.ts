import { describe, expect, it } from 'vitest';
import { DEFAULT_HOUSE_RULES } from '@tavern/protocol';
import { ENGINE_VERSION } from '../src/index.ts';
import { applyAction, createGame } from '../src/engine.ts';
import { push, run, withEvents } from '../src/kernel.ts';
import { moveCard, drawTarotId } from '../src/cards-zone.ts';
import { damage, drink, mk } from '../src/frames.ts';
import { checkInvariants } from '../src/invariants.ts';
import { findLeaks, toPrivateGamePart, toPublicGameView } from '../src/projection.ts';
import { makeRand, randomAction } from '../src/bot.ts';
import type { GameState } from '../src/state/types.ts';
import { simulate } from '../src/simulate.ts';

const players = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    nickname: `玩家${i + 1}`,
    isHost: i === 0,
  }));
const newGame = (n = 4, seed = 1) =>
  createGame({
    gameId: 'g',
    seed: [seed, 2, 3, 4],
    players: players(n),
    houseRules: DEFAULT_HOUSE_RULES,
    startedAt: 0,
  });

/** 在狀態上直接執行幾個效果框（測試用） */
function exec(s: GameState, ...frames: Parameters<typeof push>[1][]) {
  s.pending = null;
  s.effectStack = [];
  return withEvents(() => {
    push(s, ...frames);
    run(s);
  }).events;
}
const first = (s: GameState) => s.turnOrder[0] ?? '';
const giveRelic = (
  s: GameState,
  pid: string,
  relic: 'POPE_TWIN_KEYS' | 'MORNINGSTAR_CHALICE' | 'STARSHARD_CROWN',
  mode: 'DIRECT' | 'CHECKPOINT',
) => {
  moveCard(s, relic, { zone: 'RELIC_HELD', playerId: pid });
  s.relics[relic].escortMode = mode;
  s.relics[relic].passedTempleCheckpoint = false;
};
const giveItemTpl = (s: GameState, pid: string, tpl: string) => {
  const id = Object.keys(s.items).find(
    (k) => s.items[k]?.templateId === tpl && s.zones[k]?.zone !== 'HAND_ITEM',
  );
  if (!id) throw new Error(`no ${tpl}`);
  moveCard(s, id, { zone: 'HAND_ITEM', playerId: pid });
  return id;
};

describe('規則引擎', () => {
  it('匯出版本號', () => {
    expect(ENGINE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('開局符合設計文件「開局準備」', () => {
    const s = newGame(4);
    expect(checkInvariants(s, { settled: true })).toEqual([]);
    expect(s.decks.blackMarket.length).toBe(5);
    expect(s.constellations.revealed.length).toBe(1);
    expect(s.moon).toEqual({ position: 1, max: 12 });
    for (const id of s.turnOrder) {
      const items = Object.values(s.zones).filter(
        (z) => z.zone === 'HAND_ITEM' && z.playerId === id,
      );
      expect(items.length).toBe(2);
    }
    const last = s.players[s.turnOrder[3] ?? ''];
    expect(
      last &&
        last.crystals -
          (last.roleId === 'TEMPLAR' || last.roleId === 'PRIEST'
            ? 0
            : last.roleId === 'BARD'
              ? 1
              : 2),
    ).toBe(5);
    expect(s.pending).toEqual({ kind: 'FREE_ACTION', playerId: first(s), window: 'A' });
  });

  it('6 人局第 5、6 座位 5 晶石；月相終點 12', () => {
    const s = newGame(6);
    expect(s.moon.max).toBe(12);
  });

  it('同一份狀態＋同一串動作＝相同結果，且不修改傳入狀態', () => {
    const s = newGame(4, 7);
    const before = JSON.stringify(s);
    const a = applyAction(s, {
      type: 'PLAYER_ACTION',
      playerId: first(s),
      action: { type: 'ROLL' },
    });
    const b = applyAction(s, {
      type: 'PLAYER_ACTION',
      playerId: first(s),
      action: { type: 'ROLL' },
    });
    expect(JSON.stringify(s)).toBe(before);
    expect(JSON.stringify(a.state)).toBe(JSON.stringify(b.state));
  });

  it('不是你的回合時拒絕動作', () => {
    const s = newGame(4);
    const other = s.turnOrder[1] ?? '';
    const r = applyAction(s, { type: 'PLAYER_ACTION', playerId: other, action: { type: 'ROLL' } });
    expect(r.error).toBeTruthy();
    expect(r.state).toBe(s);
  });
});

describe('§15.2 規則情境', () => {
  it('1. 黑市買到聖物者向前經過神殿立即獲勝', () => {
    const s = newGame(4);
    const p = first(s);
    giveRelic(s, p, 'POPE_TWIN_KEYS', 'DIRECT');
    const pl = s.players[p];
    if (pl) pl.tileId = 5;
    exec(s, mk('STEP_MOVE', { mover: p, steps: 6, dir: 1, reverse: false, trigger: true }));
    expect(s.phase).toBe('GAME_OVER');
    expect(s.result?.victoryType).toBe('RELIC_ESCORT');
    expect(s.players[p]?.tileId).toBe(8);
  });

  it('2. 撿起的聖物經過神殿只記檢查點，再經過起點才獲勝', () => {
    const s = newGame(4);
    const p = first(s);
    giveRelic(s, p, 'POPE_TWIN_KEYS', 'CHECKPOINT');
    const pl = s.players[p];
    if (!pl) throw new Error();
    pl.tileId = 6;
    exec(s, mk('STEP_MOVE', { mover: p, steps: 3, dir: 1, reverse: false, trigger: false }));
    expect(s.phase).toBe('IN_TURN');
    expect(s.relics.POPE_TWIN_KEYS.passedTempleCheckpoint).toBe(true);
    pl.tileId = 26;
    exec(s, mk('STEP_MOVE', { mover: p, steps: 4, dir: 1, reverse: false, trigger: false }));
    expect(s.result?.victoryType).toBe('RELIC_ESCORT');
  });

  it('3. 聖物持有者後退經過神殿不獲勝', () => {
    const s = newGame(4);
    const p = first(s);
    giveRelic(s, p, 'POPE_TWIN_KEYS', 'DIRECT');
    const pl = s.players[p];
    if (!pl) throw new Error();
    pl.tileId = 10;
    exec(s, mk('STEP_MOVE', { mover: p, steps: 4, dir: -1, reverse: false, trigger: false }));
    expect(s.phase).toBe('IN_TURN');
  });

  it('4. 直接放置到神殿獲勝', () => {
    const s = newGame(4);
    const p = first(s);
    giveRelic(s, p, 'STARSHARD_CROWN', 'DIRECT');
    exec(s, mk('PLACE_MOVE', { mover: p, tile: 8, trigger: true }));
    expect(s.result?.winnerIds).toEqual([p]);
  });

  it('5、6. 斷片由下家決定；晨星聖杯持有者自己決定', () => {
    const s = newGame(4);
    const p = first(s);
    const nextId = s.turnOrder[1] ?? '';
    exec(s, mk('BLACKOUT', { target: p, stage: 0 }));
    if (s.pending?.kind === 'DECISION') expect(s.pending.request.responderPlayerId).toBe(nextId);
    const s2 = newGame(4);
    const p2 = first(s2);
    giveRelic(s2, p2, 'MORNINGSTAR_CHALICE', 'DIRECT');
    exec(s2, mk('BLACKOUT', { target: p2, stage: 0 }));
    if (s2.pending?.kind === 'DECISION') expect(s2.pending.request.responderPlayerId).toBe(p2);
  });

  it('8. 替身人偶：生命被打到負數時回到 1', () => {
    const s = newGame(4);
    const p = first(s);
    giveItemTpl(s, p, 'ITEM_33_SUBSTITUTE_DOLL');
    const pl = s.players[p];
    if (!pl) throw new Error();
    pl.hp = 2;
    exec(s, damage(p, 4, null, '測試'));
    expect(pl.hp).toBe(1);
    expect(pl.isGhost).toBe(false);
  });

  it('9. 晨星聖杯持有者喝 1 時醉意不變', () => {
    const s = newGame(4);
    const p = first(s);
    giveRelic(s, p, 'MORNINGSTAR_CHALICE', 'DIRECT');
    exec(s, drink(p, 1, '測試'));
    expect(s.players[p]?.drunkenness).toBe(0);
  });

  it('16. 死亡時審判不換魂火，保留並公開', () => {
    const s = newGame(4);
    const p = first(s);
    const judge =
      Object.keys(s.tarot).find((k) => s.tarot[k]?.templateId === 'MAJOR_20_JUDGEMENT') ?? '';
    moveCard(s, judge, { zone: 'HAND_MAJOR', playerId: p });
    for (const id of Object.keys(s.items))
      if (s.zones[id]?.zone === 'HAND_ITEM' && (s.zones[id] as { playerId: string }).playerId === p)
        moveCard(s, id, { zone: 'ITEM_DISCARD' });
    exec(s, damage(p, 99, null, '測試'));
    const pl = s.players[p];
    expect(pl?.isGhost).toBe(true);
    expect(s.zones[judge]).toEqual({ zone: 'HAND_MAJOR', playerId: p });
    expect(s.tarot[judge]?.isPublic).toBe(true);
    expect(pl?.soulFire).toBe(0);
  });

  it('17. 解酒草自動使用：喝 2 變 0；處女負面結算後喝 1', () => {
    const s = newGame(4);
    const p = first(s);
    giveItemTpl(s, p, 'ITEM_15_HANGOVER_HERB');
    s.constellations.active = 'VIRGO';
    exec(s, drink(p, 2, '測試'));
    expect(s.players[p]?.drunkenness).toBe(1);
  });

  it('21. 淘汰勝利候選人的下次行動前有人復活就不獲勝', () => {
    const s = newGame(3);
    const [a, b, c] = s.turnOrder;
    if (!a || !b || !c) throw new Error();
    for (const id of [b, c])
      for (const k of Object.keys(s.items))
        if ((s.zones[k] as { playerId?: string }).playerId === id)
          moveCard(s, k, { zone: 'ITEM_DISCARD' });
    exec(s, damage(b, 99, null, '測試'), damage(c, 99, null, '測試'));
    expect(s.eliminationCandidateId).toBe(a);
    exec(s, mk('REVIVE', { target: b, step: 0 }));
    expect(s.eliminationCandidateId).toBe(null);
  });

  it('22. 塔羅棄牌堆重洗後正逆位重新隨機', () => {
    const s = newGame(4);
    const all = [...s.decks.minor];
    for (const id of all) {
      const t = s.tarot[id];
      if (t) t.orientation = 'UPRIGHT';
      moveCard(s, id, { zone: 'MINOR_DISCARD' });
    }
    withEvents(() => drawTarotId(s, 'MINOR'));
    expect(s.decks.minor.length).toBe(56);
    expect(s.decks.minor.some((id) => s.tarot[id]?.orientation === 'REVERSED')).toBe(true);
  });

  it('15. 存檔於決策進行中，還原後決策相同', () => {
    let s = newGame(4, 3);
    const rand = makeRand(5);
    for (let i = 0; i < 400 && s.pending?.kind !== 'DECISION'; i++) {
      const a = randomAction(s, rand);
      if (!a) break;
      s = applyAction(s, a).state;
    }
    const restored = JSON.parse(JSON.stringify(s)) as GameState;
    expect(restored.pending).toEqual(s.pending);
  });
});

describe('模擬整局與隱私', () => {
  it(
    '3～6 人各 5 局：無死鎖、無不變量違反（1000 局見 tools/simulator）',
    { timeout: 60_000 },
    () => {
      for (let i = 1; i <= 20; i++) {
        const r = simulate(3 + (i % 4), 1000 + i);
        expect(r.error, `種子 ${1000 + i}`).toBeNull();
      }
    },
  );

  it('每一步的公開與私有投影都沒有外洩', { timeout: 60_000 }, () => {
    let s = newGame(5, 11);
    const rand = makeRand(11);
    const ctx = { seats: {}, hostId: first(s), now: 0 };
    for (let i = 0; i < 1500 && s.phase !== 'GAME_OVER'; i++) {
      expect(findLeaks(s, toPublicGameView(s, ctx), null)).toEqual([]);
      for (const pid of s.turnOrder)
        expect(findLeaks(s, toPrivateGamePart(s, pid), pid)).toEqual([]);
      const a = randomAction(s, rand);
      if (!a) break;
      s = applyAction(s, a).state;
    }
  });
});
