/** 主視覺「命運之輪」：彩繪玻璃＋燙金鉛條（UI 規範第 8 節、docs/UI示意 Title）。 */
import { colors, glassColors } from '@tavern/ui-tokens';
import { baked, fade, gold, trace, type Ctx } from './ornament.ts';
import type { Layer } from './kit.ts';

type Point = readonly [number, number];
/** 極座標：0 度朝上，順時針 */
const at = (radius: number, deg: number): Point => {
  const a = (deg * Math.PI) / 180;
  return [Math.sin(a) * radius, -Math.cos(a) * radius];
};
const glass = (i: number) => glassColors[i % glassColors.length] ?? colors.panel;

/** 一片玻璃：底色、由上往下的光澤、燙金鉛條 */
function pane(c: Ctx, points: Point[], fill: string): void {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x, Math.max(...ys) - y];
  trace(c, points);
  c.fillStyle = fill;
  c.fill();
  const shine = c.createLinearGradient(0, y, 0, y + h);
  shine.addColorStop(0, fade(colors.white, 0.22));
  shine.addColorStop(0.55, fade(colors.white, 0));
  shine.addColorStop(1, fade(colors.stage, 0.25));
  c.fillStyle = shine;
  c.fill();
  c.strokeStyle = gold(c, x, y, w, h);
  c.stroke();
}

function disc(c: Ctx, r: number, fill?: string): void {
  c.beginPath();
  c.arc(0, 0, r, 0, Math.PI * 2);
  if (fill) {
    c.fillStyle = fill;
    c.fill();
  }
  c.strokeStyle = gold(c, -r, -r, r * 2, r * 2);
  c.stroke();
}

/** 以 250 單位為直徑繪製，原點在圓心 */
export function paintWheel(c: Ctx): void {
  c.lineWidth = 2.2;
  c.lineJoin = 'round';
  const halo = c.createRadialGradient(0, 0, 0, 0, 0, 125);
  halo.addColorStop(0, fade(colors.focusGold, 0.35));
  halo.addColorStop(1, fade(colors.focusGold, 0));
  c.fillStyle = halo;
  c.fillRect(-125, -125, 250, 250);
  for (const a of [0, 90, 180, 270])
    pane(c, [at(100, a - 4), at(116, a), at(100, a + 4)], colors.panelDeep);
  // 外圈 12 格＝月相
  for (let i = 0; i < 12; i++) {
    const a = i * 30;
    const outer = [1, 15, 29].map((d) => at(98, a + d));
    const inner = [29, 15, 1].map((d) => at(84, a + d));
    pane(c, [...outer, ...inner], glass(i));
  }
  for (let k = 0; k < 8; k++) {
    const a = k * 45;
    const [near, far, mid] = [at(36, a), at(80, a), at(62, a + 22.5)];
    const [nextNear, nextFar] = [at(36, a + 45), at(80, a + 45)];
    pane(c, [near, far, mid], glass(k));
    pane(c, [far, nextFar, mid], glass(k + 3));
    pane(c, [near, mid, nextFar, nextNear], glass(k + 5));
  }
  disc(c, 82);
  disc(c, 34, colors.panelDeep);
  // 中央四芒星
  trace(
    c,
    [0, 1, 2, 3].flatMap((q) => [at(27, q * 90), at(8, q * 90 + 45)]),
  );
  c.fillStyle = gold(c, -27, -27, 54, 54);
  c.fill();
  c.beginPath();
  c.arc(0, 0, 4.5, 0, Math.PI * 2);
  c.fillStyle = colors.panelDeep;
  c.fill();
}

export function wheel(layer: Layer, cx: number, cy: number, size: number) {
  const r = { x: cx - size / 2, y: cy - size / 2, w: size, h: size };
  return baked(layer, `ui-wheel-${size}`, r, (c) => {
    c.translate(size / 2, size / 2);
    c.scale(size / 250, size / 250);
    paintWheel(c);
  });
}

/** 標題畫面輪子外圍的軌道弧線與上下垂線 */
export function orbits(layer: Layer, cx: number, cy: number): void {
  const size = 924;
  const mid = size / 2;
  const box = { x: cx - mid, y: cy - mid, w: size, h: size };
  baked(layer, 'ui-orbits', box, (c) => {
    const arc = (r: number, from: number, to: number, a: number) => {
      c.beginPath();
      c.arc(mid, mid, r, from, to);
      c.strokeStyle = fade(colors.stainedGold, a);
      c.stroke();
    };
    arc(380, 1.37, 4.91, 0.4);
    arc(420, -1.77, 1.77, 0.22);
    arc(460, 0, Math.PI * 2, 0.12);
    for (const [y0, y1] of [
      [12, 132],
      [size - 12, size - 132],
    ] as const) {
      const g = c.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, fade(colors.stainedGold, 0));
      g.addColorStop(1, colors.stainedGold);
      c.strokeStyle = g;
      c.beginPath();
      c.moveTo(mid, y0);
      c.lineTo(mid, y1);
      c.stroke();
    }
  });
}
