import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import type { PublicGameView, PublicView, VisualAction } from '@tavern/protocol';
import { cueMs, direct, hurry, MAX_MOVES, MIN_GAP_MS } from '../src/camera/director.ts';
import { framingOf, OVERVIEW, VIEWPORT, ZOOM } from '../src/camera/framing.ts';
import type { CameraShot } from '../src/camera/types.ts';
import { tileRect } from '../src/layout.ts';

const view = JSON.parse(
  readFileSync(
    new URL('../../../packages/protocol/fixtures/view-turn-start.json', import.meta.url),
    'utf8',
  ),
) as PublicView;
if (!view.game) throw new Error('fixture 沒有 game');
const base = view.game;
const [a = '', b = '', c = ''] = base.players.map((p) => p.id);
const [tavern = 0] = base.taverns.map((t) => t.tileId);

/** a 在 tavern、b 在 10、c 在 20；酒館屬於 b */
const game: PublicGameView = {
  ...base,
  players: base.players.map((p) => ({
    ...p,
    tileId: p.id === a ? tavern : p.id === b ? 10 : 20,
  })),
  taverns: base.taverns.map((t) => (t.tileId === tavern ? { ...t, ownerId: b } : t)),
};
const FOCUSED = { shot: { kind: 'FOCUS_TILE', tileId: 99 } as const, moves: 0 };
const run = (script: VisualAction[], from: typeof FOCUSED = FOCUSED) =>
  direct(script, game, from).shots;
const kinds = (script: VisualAction[]) =>
  run(script).map((s) => [...s.before, ...s.after].map((x) => x.shot.kind));
const crystals = (playerId: string, from: number, to: number): VisualAction => ({
  kind: 'STAT_CHANGE',
  playerId,
  stat: 'CRYSTALS',
  from,
  to,
});

describe('P3-09 鏡頭導演', () => {
  it('C2 TURN_START：先全景再聚焦行動者', () => {
    const [s] = run([{ kind: 'TURN_START', playerId: b }]);
    expect(s?.before.map((x) => x.shot)).toEqual([
      { kind: 'OVERVIEW' },
      { kind: 'FOCUS_TILE', tileId: 10 },
    ]);
    expect(s?.before[1]).toMatchObject({ durationMs: 700, holdMs: 600 });
  });

  it('C2 TURN_START：已在全景就不再拉遠', () => {
    const { shots } = direct([{ kind: 'TURN_START', playerId: b }], game);
    expect(shots[0]?.before.map((x) => x.shot.kind)).toEqual(['HOLD', 'FOCUS_TILE']);
  });

  it('C2 MOVE_TOKEN：短距離直接跟，停下後聚焦終點', () => {
    const [s] = run([{ kind: 'MOVE_TOKEN', playerId: b, path: [11, 12, 13] }]);
    expect(s?.before.map((x) => x.shot)).toEqual([{ kind: 'FOLLOW_TOKEN', playerId: b }]);
    expect(s?.after.map((x) => x.shot)).toEqual([{ kind: 'FOCUS_TILE', tileId: 13 }]);
  });

  it.each([
    ['5 步以上', [15, 16, 17, 18, 19]],
    ['過角落', [13, 14, 15]],
  ])('C2 MOVE_TOKEN：%s 先框住起點與終點', (_, path) => {
    const [s] = run([{ kind: 'MOVE_TOKEN', playerId: b, path }]);
    expect(s?.before.map((x) => x.shot)).toEqual([
      { kind: 'FRAME_TILES', tileIds: [10, path.at(-1)] },
      { kind: 'FOLLOW_TOKEN', playerId: b },
    ]);
  });

  it('C2 PLACE_TOKEN：直接切到新舊兩格', () => {
    const [s] = run([{ kind: 'PLACE_TOKEN', playerId: b, tileId: 22 }]);
    expect(s?.before).toEqual([
      { shot: { kind: 'FRAME_TILES', tileIds: [10, 22] }, durationMs: 0, holdMs: 800 },
    ]);
  });

  it('C2 TAVERN_OWNER：酒館與擁有者', () => {
    const [s] = run([{ kind: 'TAVERN_OWNER', tileId: tavern, ownerId: c }]);
    expect(s?.before[0]?.shot).toEqual({ kind: 'FRAME_TILES', tileIds: [tavern, 20] });
  });

  it('C2 付租金：框住酒館與擁有者；一般晶石增減不動', () => {
    const [rent] = run([crystals(a, 5, 3), crystals(b, 5, 7)]);
    expect(rent?.before[0]?.shot).toEqual({ kind: 'FRAME_TILES', tileIds: [tavern, 10] });
    expect(kinds([crystals(c, 5, 3), crystals(b, 5, 7)])).toEqual([['HOLD'], ['HOLD']]);
  });

  it('C2 同一步驟影響 3 人以上：全景', () => {
    const script = [crystals(a, 1, 2), crystals(b, 1, 2), crystals(c, 1, 2)];
    expect(kinds(script)).toEqual([['OVERVIEW'], ['HOLD'], ['HOLD']]);
  });

  it.each<VisualAction>([
    { kind: 'RELIC', relicId: 'MORNINGSTAR_CHALICE', change: 'DROPPED', tileId: 9 },
    { kind: 'RELIC', relicId: 'MORNINGSTAR_CHALICE', change: 'PICKED_UP', tileId: 9 },
    { kind: 'PLAYER_DIED', playerId: b },
    { kind: 'PLAYER_REVIVED', playerId: b },
    { kind: 'BLACKOUT', playerId: b },
  ])('C2 $kind：聚焦所在格', (action) => {
    expect(kinds([action])).toEqual([['FOCUS_TILE']]);
  });

  it.each<VisualAction>([
    { kind: 'REVEAL_TAROT', templateId: 'MAJOR_00_FOOL', orientation: 'UPRIGHT', drawerId: b },
    { kind: 'DRAW_HIDDEN', deck: 'ITEM', playerId: b, remaining: 40 },
    { kind: 'MARKET_REFILL' },
    { kind: 'CONSTELLATION_SWITCH', to: 'LIBRA' },
    { kind: 'MOON_ADVANCE', position: 2, max: 12 },
  ])('C2 $kind：只看內庭', (action) => {
    expect(kinds([action])).toEqual([['COURT']]);
  });

  it.each<VisualAction>([
    { kind: 'DICE', rollerId: b, die: 'D8', raw: 3, final: 3, steps: [] },
    { kind: 'FATE_FLOWING', ms: 1000 },
    { kind: 'DUEL_BANNER', attackerId: a, defenderId: b, minigame: null },
    { kind: 'ITEM_USED', playerId: b, templateId: 'X' },
    { kind: 'DRINK', playerId: b, amount: 1 },
    { kind: 'TOAST', text: '', tone: 'INFO' },
  ])('C2 C3 $kind：鏡頭不動', (action) => {
    expect(kinds([action])).toEqual([['HOLD']]);
  });

  it('C2 GAME_OVER：全景，不受次數上限影響', () => {
    const { shots } = direct([{ kind: 'GAME_OVER' }], game, { ...FOCUSED, moves: MAX_MOVES });
    expect(shots[0]?.before[0]?.shot.kind).toBe('OVERVIEW');
  });

  it('連續的格子事件合併成一個鏡頭', () => {
    const script: VisualAction[] = [
      { kind: 'PLAYER_DIED', playerId: b },
      { kind: 'PLAYER_DIED', playerId: c },
    ];
    const [first, second] = run(script);
    expect(first?.before[0]?.shot).toEqual({ kind: 'FRAME_TILES', tileIds: [10, 20] });
    expect(second?.before[0]?.shot.kind).toBe('HOLD');
  });

  it('每回合最多移動 6 次，下一回合重新計算', () => {
    const hop = (tileId: number): VisualAction => ({ kind: 'PLACE_TOKEN', playerId: b, tileId });
    const { shots, state } = direct([3, 4, 5, 6, 8, 9, 11, 12].map(hop), game, FOCUSED);
    expect(shots.filter((s) => s.before[0]?.shot.kind !== 'HOLD')).toHaveLength(MAX_MOVES);
    const next = direct([{ kind: 'TURN_START', playerId: b }], game, state);
    expect(next.shots[0]?.before.map((x) => x.shot.kind)).toEqual(['OVERVIEW', 'FOCUS_TILE']);
  });

  it('兩次移動之間至少 400 ms；追趕時減半且不停留', () => {
    const [s] = run([{ kind: 'TURN_START', playerId: b }]);
    if (!s) throw new Error('沒有鏡頭');
    expect(s.before[0]?.holdMs).toBeGreaterThanOrEqual(MIN_GAP_MS);
    expect(cueMs({ before: s.before.map(hurry), after: [] })).toBe((800 + 700) / 2);
  });
});

it('C3 鏡頭程式不得引用私有資料', () => {
  const dir = new URL('../src/camera/', import.meta.url);
  const files = readdirSync(dir);
  expect(files.length).toBeGreaterThan(0);
  for (const f of files)
    expect(readFileSync(new URL(f, dir), 'utf8'), f).not.toMatch(/private(View|Event)/i);
});

describe('P3-09 構圖', () => {
  const visible = (shot: CameraShot) => {
    const f = framingOf(shot);
    if (!f) throw new Error('沒有構圖');
    const [w, h] = [VIEWPORT.w / f.zoom, VIEWPORT.h / f.zoom];
    return { ...f, left: f.x - w / 2, right: f.x + w / 2, top: f.y - h / 2, bottom: f.y + h / 2 };
  };

  it('全景與原本的平面畫面一致', () => {
    expect(OVERVIEW).toEqual({ x: 960, y: 540, zoom: 1 });
  });

  it('每一格聚焦時整格都在畫面內，棋盤外空白不超過四分之一', () => {
    for (let id = 0; id < 28; id++) {
      const v = visible({ kind: 'FOCUS_TILE', tileId: id });
      const r = tileRect(id);
      expect(v.zoom).toBe(ZOOM.focus);
      expect(v.left).toBeLessThanOrEqual(r.x);
      expect(v.right).toBeGreaterThanOrEqual(r.x + r.w);
      expect(v.top).toBeLessThanOrEqual(r.y);
      expect(v.bottom).toBeGreaterThanOrEqual(r.y + r.h);
      expect(480 - v.left).toBeLessThanOrEqual((v.right - v.left) * 0.25 + 0.01);
    }
  });

  it('任兩格都能同時框進畫面，縮放在 1～1.4', () => {
    for (let i = 0; i < 28; i++)
      for (let j = 0; j < 28; j++) {
        const v = visible({ kind: 'FRAME_TILES', tileIds: [i, j] });
        expect(v.zoom).toBeGreaterThanOrEqual(ZOOM.min);
        expect(v.zoom).toBeLessThanOrEqual(ZOOM.max);
        for (const r of [tileRect(i), tileRect(j)]) {
          expect(v.left).toBeLessThanOrEqual(r.x);
          expect(v.right).toBeGreaterThanOrEqual(r.x + r.w);
          expect(v.top).toBeLessThanOrEqual(r.y);
          expect(v.bottom).toBeGreaterThanOrEqual(r.y + r.h);
        }
      }
  });
});
