import { describe, expect, it } from 'vitest';
import { screenFontSize, screenLayout as L } from '@tavern/ui-tokens';
import type { PlayerPublic, PublicView } from '@tavern/protocol';
import { readFileSync } from 'node:fs';
import {
  cardRects,
  innerCourt,
  insideSafeArea,
  moonBox,
  moonDots,
  overlaps,
  constellationCard,
  marketSlots,
  tileCell,
  tileRect,
} from '../src/layout.ts';
import { cardModels, tagsFor } from '../src/present.ts';

const turnStart = JSON.parse(
  readFileSync(
    new URL('../../../packages/protocol/fixtures/view-turn-start.json', import.meta.url),
    'utf8',
  ),
) as PublicView;
const base = turnStart.game;
if (!base) throw new Error('fixture 沒有 game');
const player = (over: Partial<PlayerPublic> = {}): PlayerPublic => {
  const p = base.players[0];
  if (!p) throw new Error('fixture 沒有玩家');
  return { ...p, statuses: [], ...over };
};

describe('P2-14 大螢幕版面', () => {
  it('A2 字級權杖：三大數值 ≥ 36 px、其他數值 ≥ 28 px、內文 ≥ 22 px', () => {
    expect(screenFontSize.stat).toBeGreaterThanOrEqual(36);
    expect(screenFontSize.number).toBeGreaterThanOrEqual(28);
    expect(Math.min(...Object.values(screenFontSize))).toBeGreaterThanOrEqual(22);
  });

  it('A3 3～6 人時玩家卡不重疊、不出安全區、不壓到棋盤', () => {
    const board = { x: L.board.x, y: L.board.y, w: L.board.size, h: L.board.size };
    for (let n = 3; n <= 6; n++) {
      const rects = cardRects(n);
      expect(rects).toHaveLength(n);
      rects.forEach((r, i) => {
        expect(insideSafeArea(r), `${n} 人第 ${i + 1} 張`).toBe(true);
        expect(overlaps(r, board)).toBe(false);
        expect(r.y + r.h).toBeLessThanOrEqual(L.column.bottom);
        for (const o of rects.slice(i + 1)) expect(overlaps(r, o)).toBe(false);
      });
    }
    // 6 人：左欄 1～3、右欄 4～6，三張剛好排滿 48～872
    const six = cardRects(6);
    expect(six.map((r) => [r.x, r.y])).toEqual([
      [48, 48],
      [48, 328],
      [48, 608],
      [1488, 48],
      [1488, 328],
      [1488, 608],
    ]);
    // 5 人：左 3 右 2，右欄垂直置中
    expect(
      cardRects(5)
        .slice(3)
        .map((r) => r.y),
    ).toEqual([188, 468]);
  });

  it('A3 棋盤 28 格不重疊，起點在左上角並順時針排列', () => {
    expect(tileCell(0)).toEqual({ col: 0, row: 0 });
    expect(tileCell(7)).toEqual({ col: 7, row: 0 });
    expect(tileCell(14)).toEqual({ col: 7, row: 7 });
    expect(tileCell(21)).toEqual({ col: 0, row: 7 });
    expect(tileCell(27)).toEqual({ col: 0, row: 1 });
    const rects = Array.from({ length: 28 }, (_, i) => tileRect(i));
    rects.forEach((r, i) => {
      expect(insideSafeArea(r)).toBe(true);
      expect(overlaps(r, innerCourt)).toBe(false);
      for (const o of rects.slice(i + 1)) expect(overlaps(r, o)).toBe(false);
    });
  });

  it('A3 月相弧線與方框整個落在內庭內（不壓到底排格子）', () => {
    const inside = (r: { x: number; y: number; w: number; h: number }) =>
      r.x >= innerCourt.x &&
      r.y >= innerCourt.y &&
      r.x + r.w <= innerCourt.x + innerCourt.w &&
      r.y + r.h <= innerCourt.y + innerCourt.h;
    const dots = moonDots(12);
    expect(dots).toHaveLength(12);
    for (const r of [...dots, moonBox]) expect(inside(r), JSON.stringify(r)).toBe(true);
    for (const d of dots) expect(overlaps(d, moonBox)).toBe(false);
  });

  it('A4 狀態標籤最多 3 個，其餘以 +N 表示；行動中占第一格', () => {
    const statuses = ['謠言', '結盟', '神罰', '免喝'].map((label, i) => ({ id: `s${i}`, label }));
    expect(tagsFor(player({ statuses }), true)).toEqual(['行動中', '謠言', '結盟', '+2']);
    expect(tagsFor(player({ statuses: statuses.slice(0, 2) }), true)).toEqual([
      '行動中',
      '謠言',
      '結盟',
    ]);
    expect(tagsFor(player({ isGhost: true, statuses }), false)).toEqual([
      '亡魂',
      '謠言',
      '結盟',
      '+2',
    ]);
    expect(tagsFor(player({ hp: 2 }), false)).toEqual(['瀕死']);
    expect(tagsFor(player({ hp: 3 }), false)).toEqual([]);
  });

  it('結盟標籤寫出對象座號；魂火滿 7 寫即將復活', () => {
    const g = structuredClone(base);
    const [a, b] = g.players;
    if (!a || !b) throw new Error('fixture 玩家不足');
    a.statuses = [{ id: 'ALLY', label: '結盟', sourcePlayerId: b.id }];
    Object.assign(b, { isGhost: true, soulFire: 7 });
    const tags = (id: string) => cardModels(g).find((m) => m.id === id)?.tags;
    expect(tags(a.id)).toContain(`結盟 ${b.seatIndex + 1} 號`);
    expect(tags(b.id)).toEqual(expect.arrayContaining(['亡魂', '即將復活']));
  });

  it('玩家卡依座位順序，只有行動者標為行動中', () => {
    const models = cardModels(base);
    expect(models.map((m) => m.seatNo)).toEqual([...models.map((m) => m.seatNo)].sort());
    expect(models.filter((m) => m.active).map((m) => m.id)).toEqual([base.turnOwnerId]);
  });
});

describe('中央內庭', () => {
  it('黑市、星座牌、月相由上而下排列，互不重疊', () => {
    const dots = moonDots(12);
    const all = [...marketSlots, constellationCard, moonBox, ...dots];
    for (const r of all) {
      expect(r.x).toBeGreaterThanOrEqual(innerCourt.x);
      expect(r.x + r.w).toBeLessThanOrEqual(innerCourt.x + innerCourt.w);
      expect(r.y + r.h).toBeLessThanOrEqual(innerCourt.y + innerCourt.h);
    }
    for (const r of [...marketSlots, moonBox, ...dots])
      expect(overlaps(r, constellationCard)).toBe(false);
    for (const d of dots) expect(overlaps(d, moonBox)).toBe(false);
  });
});
