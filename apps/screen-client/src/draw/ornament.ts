/**
 * 標題、大廳與選單共用的裝飾（docs/UI示意 Title、Lobby、Kit、States）：燙金細框、標題花飾、
 * 深色底、寶石形。全部以 canvas 畫一次存成貼圖，重畫時直接沿用，也不需要圖檔。
 */
import { colors, glassColors, screenFontSize as F, screenLayout as L } from '@tavern/ui-tokens';
import type { Rect } from '../layout.ts';
import { graphics, hex, text, type Layer } from './kit.ts';

export type Ctx = CanvasRenderingContext2D;

/** 色票加透明度（0～1） */
export const fade = (color: string, a: number) =>
  color +
  Math.round(a * 255)
    .toString(16)
    .padStart(2, '0');

/** 同一個 key 只畫一次；之後每次重畫都用同一張貼圖 */
export function baked(layer: Layer, key: string, r: Rect, paint: (c: Ctx) => void) {
  const { textures } = layer.scene;
  if (!textures.exists(key)) {
    // 畫好才交給 Phaser：createCanvas 會先上傳一次空白的，大張貼圖等於多花一倍時間
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [Math.ceil(r.w), Math.ceil(r.h)];
    const context = canvas.getContext('2d');
    if (context) paint(context);
    textures.addCanvas(key, canvas);
  }
  const img = layer.scene.add.image(r.x, r.y, key).setOrigin(0, 0);
  layer.add(img);
  return img;
}

/** 燙金：左上深、中段亮、右下深（光源在左上，UI 規範第 6 節） */
export function gold(c: Ctx, x: number, y: number, w: number, h: number): CanvasGradient {
  const g = c.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, colors.goldDeep);
  g.addColorStop(0.28, colors.goldWarm);
  g.addColorStop(0.46, colors.goldLight);
  g.addColorStop(0.64, colors.stainedGold);
  g.addColorStop(0.8, colors.focusGold);
  g.addColorStop(1, colors.bronze);
  return g;
}

export function trace(c: Ctx, points: readonly (readonly [number, number])[], close = true): void {
  c.beginPath();
  points.forEach(([x, y], i) => (i === 0 ? c.moveTo(x, y) : c.lineTo(x, y)));
  if (close) c.closePath();
}

function stroke(c: Ctx, points: [number, number][], color: string, width: number, close = false) {
  trace(c, points, close);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
}

const diamond = (x: number, y: number, rx: number, ry = rx): [number, number][] => [
  [x, y - ry],
  [x + rx, y],
  [x, y + ry],
  [x - rx, y],
];

/** 框線的比例與顏色；scale 1 是整頁外框 */
export interface FrameStyle {
  scale: number;
  line: string;
  lit: string;
  /** 哪幾邊正中有菱形花飾，以及花飾底下蓋掉框線的顏色 */
  finials: Partial<Record<'top' | 'bottom' | 'left' | 'right', string>>;
}

/** 以外框左上角為原點的角花；其他三角用鏡射 */
function corner(c: Ctx, { scale: k, line, lit }: FrameStyle): void {
  const path = (points: [number, number][], color: string, width: number) =>
    stroke(
      c,
      points.map(([x, y]) => [x * k, y * k]),
      color,
      width,
    );
  // prettier-ignore
  path([[4, 28.8], [8.8, 28.8], [8.8, 8.8], [28.8, 8.8], [28.8, 4]], lit, 1);
  // prettier-ignore
  path([[19.2, 70.4], [19.2, 19.2], [70.4, 19.2]], line, 1.4);
  // prettier-ignore
  path([[24, 59.2], [24, 24], [59.2, 24]], fade(lit, 0.75), 1);
  // prettier-ignore
  path([[28.8, 49.6], [28.8, 28.8], [49.6, 28.8]], fade(line, 0.6), 1);
  // prettier-ignore
  path([[0, 0], [33.6, 33.6]], lit, 1);
  stroke(c, diamond(40 * k, 40 * k, 5.6 * k), line, 1.2, true);
}

/** 框線正中的菱形與箭羽；原點在框線上 */
function finial(c: Ctx, back: string, { scale: k, line, lit }: FrameStyle): void {
  c.scale(k, k);
  c.fillStyle = back;
  c.fillRect(-29, -2, 58, 18);
  stroke(c, diamond(0, 7.2, 7.2, 12), line, 1.4 / k, true);
  stroke(c, diamond(0, 7.2, 3.6, 7), lit, 1 / k, true);
  for (const side of [-1, 1])
    for (const [i, x] of [11, 17, 23].entries())
      stroke(
        c,
        [
          [side * x, 2.4],
          [side * (x + 5), 7.2],
          [side * x, 12],
        ],
        i === 1 ? lit : line,
        1.2 / k,
      );
}

/** 雙線燙金框：四角角花、框線正中菱形 */
export function frame(c: Ctx, r: Rect, style: FrameStyle): void {
  const { scale: k, line, lit, finials } = style;
  const inset = (d: number) => c.strokeRect(r.x + d, r.y + d, r.w - d * 2, r.h - d * 2);
  c.strokeStyle = line;
  c.lineWidth = 1.2 + k;
  inset(0);
  c.strokeStyle = lit;
  c.lineWidth = 1;
  inset(4 * k);
  c.strokeStyle = fade(line, 0.5);
  inset(14.4 * k);
  const at = (x: number, y: number, set: () => void, draw: () => void) => {
    c.save();
    c.translate(x, y);
    set();
    draw();
    c.restore();
  };
  for (const sx of [1, -1])
    for (const sy of [1, -1])
      at(
        sx > 0 ? r.x : r.x + r.w,
        sy > 0 ? r.y : r.y + r.h,
        () => c.scale(sx, sy),
        () => corner(c, style),
      );
  for (const [side, x, y, turn] of [
    ['top', r.x + r.w / 2, r.y, 0],
    ['right', r.x + r.w, r.y + r.h / 2, 0.5],
    ['bottom', r.x + r.w / 2, r.y + r.h, 1],
    ['left', r.x, r.y + r.h / 2, 1.5],
  ] as const) {
    const back = finials[side];
    if (back)
      at(
        x,
        y,
        () => c.rotate(turn * Math.PI),
        () => finial(c, back, style),
      );
  }
}

const pageFrame = (top: string, bottom = top): FrameStyle => ({
  scale: 1,
  line: colors.goldLine,
  lit: colors.stainedGold,
  finials: { top, bottom },
});

/** 各頁放文字的範圍：左邊的座位圈與名單、右欄 */
const crowded = (x: number, y: number) =>
  Math.hypot(x - 590, y - L.height / 2) < 440 || (x > 1090 && x < 1870 && y > 90 && y < 930);

/** 漂浮的玻璃碎片：位置固定，重畫不會跳動；避開文字 */
export function shards(c: Ctx, skip = crowded): void {
  const tints = [colors.stainedGold, colors.focusGold, colors.bronze, ...glassColors.slice(0, 2)];
  const spread = (i: number, step: number) => (i * step) % 1;
  for (let i = 1; i <= 120; i++) {
    const [x, y] = [40 + spread(i, 0.754878) * 1840, 40 + spread(i, 0.569841) * 1000];
    if (skip(x, y)) continue;
    c.save();
    c.translate(x, y);
    c.rotate(i);
    c.transform(1, 0, 0.21, 1, 0, 0);
    const size = 4 + spread(i, 0.37) * 7;
    c.fillStyle = fade(tints[i % tints.length] ?? colors.stainedGold, 0.25 + spread(i, 0.53) * 0.4);
    c.fillRect(-size / 2, -size / 2, size, size);
    c.restore();
  }
}

/** 整頁底圖：中央微亮的夜色、碎片與外框 */
export function backdrop(layer: Layer): void {
  baked(layer, 'ui-backdrop', { x: 0, y: 0, w: L.width, h: L.height }, (c) => {
    c.save();
    c.translate(L.width * 0.42, L.height / 2);
    c.scale(1.6, 1);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, 760);
    g.addColorStop(0, colors.stageLift);
    g.addColorStop(0.55, colors.stageMid);
    g.addColorStop(1, colors.stage);
    c.fillStyle = g;
    c.fillRect(-L.width, -L.height, L.width * 2, L.height * 2);
    c.restore();
    shards(c);
    const edge = 18.4;
    const box = { x: edge, y: edge, w: L.width - edge * 2, h: L.height - edge * 2 };
    frame(c, box, pageFrame(colors.stage));
  });
}

/** 蓋住底下畫面的暗幕 */
export function scrim(layer: Layer, alpha: number): void {
  graphics(layer).fillStyle(hex(colors.stage), alpha).fillRect(0, 0, L.width, L.height);
}

/** 浮在畫面上的面板：深色漸層、燙金框、右下陰影 */
export function plaque(layer: Layer, r: Rect): void {
  const m = 48;
  const box = { x: r.x - m, y: r.y - m, w: r.w + m * 2, h: r.h + m * 2 };
  baked(layer, `ui-plaque-${r.w}x${r.h}`, box, (c) => {
    const g = c.createLinearGradient(0, m, 0, m + r.h);
    g.addColorStop(0, colors.stageLift);
    g.addColorStop(1, colors.panelDeep);
    c.fillStyle = g;
    c.save();
    c.shadowColor = fade(colors.stage, 0.9);
    c.shadowBlur = 36;
    c.shadowOffsetX = 6;
    c.shadowOffsetY = 12;
    c.fillRect(m, m, r.w, r.h);
    c.restore();
    frame(
      c,
      { x: m + 6, y: m + 6, w: r.w - 12, h: r.h - 12 },
      pageFrame(colors.stageLift, colors.panelDeep),
    );
  });
}

/** 標題兩側的花飾：漸淡細線、箭羽、菱形。half 是標題寬度的一半 */
export function flourish(layer: Layer, cx: number, cy: number, half: number): void {
  const [w, h] = [150, 30];
  const paint = (c: Ctx) => {
    const g = c.createLinearGradient(0, 0, 92, 0);
    g.addColorStop(0, fade(colors.stainedGold, 0));
    g.addColorStop(1, colors.stainedGold);
    c.fillStyle = g;
    c.fillRect(0, h / 2 - 0.5, 92, 1.4);
    for (const x of [104, 112])
      stroke(
        c,
        [
          [x, 7],
          [x + 8, 15],
          [x, 23],
        ],
        colors.stainedGold,
        2,
      );
    stroke(c, diamond(134, 15, 8, 11), colors.stainedGold, 2, true);
  };
  const y = cy - h / 2;
  baked(layer, 'ui-flourish', { x: cx - half - 14 - w, y, w, h }, paint);
  baked(layer, 'ui-flourish', { x: cx + half + 14, y, w, h }, paint).setFlipX(true);
}

/** 置中的標題與兩側花飾 */
export function heading(
  layer: Layer,
  cx: number,
  cy: number,
  label: string,
  size: number = F.title,
  color: string = colors.stainedGold,
): void {
  const t = text(layer, cx, cy, label, {
    size,
    bold: true,
    color,
    origin: [0.5, 0.5],
  });
  flourish(layer, cx, cy, t.width / 2);
}

/** 圓點或菱形，(x, y) 是中心。畫布沒有多重取樣，曲線與斜線都要走貼圖才不會有鋸齒 */
export function dot(
  layer: Layer,
  x: number,
  y: number,
  r: number,
  o: { fill?: string; line?: string; width?: number; diamond?: boolean },
) {
  const { fill = '', line = '', width = 1, diamond: square = false } = o;
  const m = Math.ceil(r + width);
  const box = { x: x - m, y: y - m, w: m * 2, h: m * 2 };
  return baked(layer, `dot-${r}-${fill}-${line}-${width}-${square}`, box, (c) => {
    if (square) trace(c, diamond(m, m, r));
    else {
      c.beginPath();
      c.arc(m, m, r, 0, Math.PI * 2);
    }
    c.fillStyle = fill;
    if (fill) c.fill();
    c.strokeStyle = line;
    c.lineWidth = width;
    if (line) c.stroke();
  });
}

/** 一排小菱形，lit 決定哪幾顆亮（音量格、目前選項的位置） */
export function pips(
  layer: Layer,
  p: { x: number; y: number; gap: number; size: number; count: number },
  lit: (i: number) => boolean,
): void {
  for (let i = 0; i < p.count; i++)
    dot(layer, p.x + i * p.gap, p.y, p.size, {
      fill: lit(i) ? colors.focusGold : fade(colors.goldLine, 0.4),
      diamond: true,
    });
}

/** 由左往右淡出的細線 */
export function rule(layer: Layer, x: number, y: number, w: number): void {
  baked(layer, `ui-rule-${w}`, { x, y, w, h: 2 }, (c) => {
    const g = c.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, colors.stainedGold);
    g.addColorStop(1, fade(colors.stainedGold, 0));
    c.fillStyle = g;
    c.fillRect(0, 0, w, 1.4);
  });
}

/** QR Code 外側的細框與四角括號 */
export function bracket(layer: Layer, r: Rect): void {
  const m = 20;
  const box = { x: r.x - m, y: r.y - m, w: r.w + m * 2, h: r.h + m * 2 };
  baked(layer, `ui-bracket-${r.w}x${r.h}`, box, (c) => {
    c.strokeStyle = colors.goldLine;
    c.lineWidth = 1;
    c.strokeRect(10.5, 10.5, box.w - 21, box.h - 21);
    for (const [x, sx] of [
      [3, 1],
      [box.w - 3, -1],
    ] as const)
      for (const [y, sy] of [
        [3, 1],
        [box.h - 3, -1],
      ] as const)
        stroke(
          c,
          [
            [x + sx * 34, y],
            [x, y],
            [x, y + sy * 34],
          ],
          colors.stainedGold,
          2.4,
        );
  });
}
