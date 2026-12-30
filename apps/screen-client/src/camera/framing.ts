/** 每種鏡頭對準哪裡、放多大（任務 P3-09 §4.4）。純函式，不依賴 Phaser。 */
import { screenLayout as L } from '@tavern/ui-tokens';
import { tileRect } from '../layout.ts';
import type { CameraShot, Point } from './types.ts';

/** 棋盤相機的視區：兩側玩家卡之間 */
export const VIEWPORT = { x: 448, y: 0, w: 1024, h: 1080 };
export const ZOOM = { min: 1, focus: 1.25, court: 1.3, max: 1.4 };
/** 棋盤邊緣最多離開視區邊多遠（視區的比例） */
const BLANK = 0.25;
/** 目標格要落在視區中央多大的範圍 */
const CENTRAL = 0.8;

export interface Framing extends Point {
  zoom: number;
}
export const OVERVIEW: Framing = {
  x: VIEWPORT.x + VIEWPORT.w / 2,
  y: VIEWPORT.y + VIEWPORT.h / 2,
  zoom: ZOOM.min,
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 把中心拉回來，視區裡的棋盤外空白不超過四分之一 */
export function keepInside({ x, y, zoom }: Framing): Framing {
  const axis = (v: number, start: number, view: number) => {
    const inner = (0.5 - BLANK) * (view / zoom);
    return clamp(v, start + inner, start + L.board.size - inner);
  };
  return { x: axis(x, L.board.x, VIEWPORT.w), y: axis(y, L.board.y, VIEWPORT.h), zoom };
}

/** HOLD 與 FOLLOW_TOKEN 沒有固定位置，回 null */
export function framingOf(shot: CameraShot): Framing | null {
  if (shot.kind === 'OVERVIEW') return OVERVIEW;
  if (shot.kind === 'COURT') return { ...OVERVIEW, zoom: ZOOM.court };
  if (shot.kind === 'FOCUS_TILE') return around([shot.tileId], ZOOM.focus);
  if (shot.kind === 'FRAME_TILES') return around(shot.tileIds, ZOOM.max);
  return null;
}

function around(tileIds: number[], most: number): Framing {
  const rects = tileIds.map(tileRect);
  const left = Math.min(...rects.map((r) => r.x));
  const right = Math.max(...rects.map((r) => r.x + r.w));
  const top = Math.min(...rects.map((r) => r.y));
  const bottom = Math.max(...rects.map((r) => r.y + r.h));
  const fit = Math.min(
    (VIEWPORT.w * CENTRAL) / (right - left),
    (VIEWPORT.h * CENTRAL) / (bottom - top),
  );
  return keepInside({
    x: (left + right) / 2,
    y: (top + bottom) / 2,
    zoom: clamp(fit, ZOOM.min, most),
  });
}
