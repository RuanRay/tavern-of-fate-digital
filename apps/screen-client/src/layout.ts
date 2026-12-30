/**
 * 大螢幕版面幾何（規格書 §11.3）：純函式，不依賴 Phaser，方便測試。
 * 棋盤起點（0 號格）在左上角，依順時針排列（2026-12-17 使用者決定，與 UI 示意圖不同）。
 */
import { screenLayout as L } from '@tavern/ui-tokens';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const SIDE = L.board.perSide - 1; // 每邊 7 段，四角共用

/** 第 id 格在棋盤上的位置（欄、列，0～7） */
export function tileCell(id: number): { col: number; row: number } {
  const i = ((id % (SIDE * 4)) + SIDE * 4) % (SIDE * 4);
  if (i <= SIDE) return { col: i, row: 0 }; // 上排：左 → 右
  if (i <= SIDE * 2) return { col: SIDE, row: i - SIDE }; // 右欄：上 → 下
  if (i <= SIDE * 3) return { col: SIDE * 3 - i, row: SIDE }; // 下排：右 → 左
  return { col: 0, row: SIDE * 4 - i }; // 左欄：下 → 上
}

export function tileRect(id: number): Rect {
  const { col, row } = tileCell(id);
  const t = L.board.tile;
  return { x: L.board.x + col * t, y: L.board.y + row * t, w: t, h: t };
}

export function tileCenter(id: number): { x: number; y: number } {
  const r = tileRect(id);
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

/** 中央內庭（棋盤內圍） */
export const innerCourt: Rect = {
  x: L.board.x + L.board.tile,
  y: L.board.y + L.board.tile,
  w: L.board.size - 2 * L.board.tile,
  h: L.board.size - 2 * L.board.tile,
};

/**
 * 玩家卡位置，依座位順序：前半在左欄、後半在右欄，各欄由上而下並垂直置中
 * （少於 6 人時兩欄平均分配，§11.3）。
 */
export function cardRects(count: number): Rect[] {
  const left = Math.ceil(count / 2);
  const column = (x: number, n: number): Rect[] => {
    const { width: w, height: h, gap } = L.card;
    const total = n * h + Math.max(0, n - 1) * gap;
    const top = L.column.top + (L.column.bottom - L.column.top - total) / 2;
    return Array.from({ length: n }, (_, i) => ({ x, y: top + i * (h + gap), w, h }));
  };
  return [...column(L.column.leftX, left), ...column(L.column.rightX, count - left)];
}

/** 月相弧線（內庭下方的上半圓，§11.3）：每格的圓與中央「月相 x／12」方框，全部落在內庭內 */
const MOON = { radius: 200, dot: 16, bottom: 50 };

/**
 * 棋盤底圖上畫好的框與弧線，內容要對準它們。座標是原圖的 700 單位，
 * 其中格圈佔 25～678（共 653），對齊棋盤的 8×8 格。
 */
const ART = L.board.size / 653;
const artX = (u: number) => L.board.x + (u - 25) * ART;
const artY = (u: number) => L.board.y + (u - 25) * ART;
const artRect = (x: number, y: number, w: number, h: number): Rect => ({
  x: artX(x),
  y: artY(y),
  w: w * ART,
  h: h * ART,
});
export const boardArtRect = artRect(0, 0, 700, 700);
/** 底圖的 5 個黑市牌框 */
export const paintedMarket: Rect[] = Array.from({ length: 5 }, (_, i) =>
  artRect(141 + 86 * i, 143, 83, 114),
);
/** 蓋住底圖中段 4 個空框的星座底板 */
export const constellationPlate: Rect = {
  x: innerCourt.x + 24,
  y: innerCourt.y + 262,
  w: innerCourt.w - 48,
  h: 216,
};
/** 底圖月相弧帶：圓心、半徑與弧帶的張角 */
const BAND = { x: 350, y: 662.7, radius: 210.7, span: (121.8 * Math.PI) / 180 };

export function moonDots(max: number, painted = false): Rect[] {
  const ox = painted ? artX(BAND.x) : innerCourt.x + innerCourt.w / 2;
  const oy = painted ? artY(BAND.y) : innerCourt.y + innerCourt.h - MOON.bottom;
  const radius = painted ? BAND.radius * ART : MOON.radius;
  const span = painted ? BAND.span : Math.PI;
  return Array.from({ length: max }, (_, i) => {
    const a = 1.5 * Math.PI + ((i + 0.5) / max - 0.5) * span;
    const x = ox + Math.cos(a) * radius;
    const y = oy + Math.sin(a) * radius;
    return { x: x - MOON.dot, y: y - MOON.dot, w: MOON.dot * 2, h: MOON.dot * 2 };
  });
}
export const moonBox: Rect = {
  x: innerCourt.x + innerCourt.w / 2 - 90,
  y: innerCourt.y + innerCourt.h - MOON.bottom - 130,
  w: 180,
  h: 84,
};
export const paintedMoonBox: Rect = artRect(291, 492, 118, 78);

export const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export const insideSafeArea = (r: Rect) =>
  r.x >= L.safe && r.y >= L.safe && r.x + r.w <= L.width - L.safe && r.y + r.h <= L.height - L.safe;
