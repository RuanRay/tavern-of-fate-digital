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

export const overlaps = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export const insideSafeArea = (r: Rect) =>
  r.x >= L.safe && r.y >= L.safe && r.x + r.w <= L.width - L.safe && r.y + r.h <= L.height - L.safe;
