/** 中央內庭（§11.3、docs/UI示意 Main）：上黑市 5 張、中星座與正負效果、下月相弧帶。 */
import type { PublicGameView } from '@tavern/protocol';
import {
  artPath,
  colors,
  CONSTELLATION_BACK,
  screenFontSize as F,
  screenStrings as S,
} from '@tavern/ui-tokens';
import {
  constellationCard,
  courtFrame,
  innerCourt,
  marketSlots,
  MOON,
  moonBox,
  moonDots,
  type Rect,
} from '../layout.ts';
import { constellationText, marketName } from '../present.ts';
import { icon } from './icons.ts';
import { panel, picture, text, type Layer } from './kit.ts';
import { baked, fade, frame, gold, trace, type Ctx } from './ornament.ts';

const cx = courtFrame.x + courtFrame.w / 2;

export function drawCenter(layer: Layer, g: PublicGameView): void {
  drawCourt(layer);
  drawMarket(layer, g);
  drawConstellation(layer, g);
  drawMoon(layer, g);
}

/** 內庭底色與外框，蓋掉底圖中央原本畫好的框 */
function drawCourt(layer: Layer): void {
  const { x, y, w, h } = innerCourt;
  baked(layer, 'hud-court', innerCourt, (c) => {
    const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.75);
    g.addColorStop(0, colors.parchment);
    g.addColorStop(1, colors.parchmentDeep);
    c.fillStyle = colors.parchment;
    c.fillRect(0, 0, w, h);
    c.globalAlpha = 0.15;
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.globalAlpha = 1;
    const back = colors.parchment;
    frame(
      c,
      { x: courtFrame.x - x, y: courtFrame.y - y, w: courtFrame.w, h: courtFrame.h },
      {
        scale: 1.2,
        line: colors.blessText,
        lit: colors.stainedGold,
        finials: { top: back, right: back, bottom: back, left: back },
      },
    );
  });
}

/** 燙金邊的牌框；m 是陰影的空間 */
function cardSlot(layer: Layer, r: Rect): void {
  const m = 14;
  const box = { x: r.x - m, y: r.y - m, w: r.w + m * 2, h: r.h + m * 2 };
  baked(layer, `hud-slot-${r.w}x${r.h}`, box, (c) => {
    c.save();
    c.shadowColor = fade(colors.ink, 0.4);
    c.shadowBlur = 10;
    [c.shadowOffsetX, c.shadowOffsetY] = [2, 5];
    c.beginPath();
    c.roundRect(m, m, r.w, r.h, 5);
    c.fillStyle = gold(c, m, m, r.w, r.h);
    c.fill();
    c.restore();
    c.beginPath();
    c.roundRect(m + 3, m + 3, r.w - 6, r.h - 6, 3);
    c.fillStyle = colors.parchment;
    c.fill();
  });
}

function drawMarket(layer: Layer, g: PublicGameView): void {
  const y = courtFrame.y + 49;
  const title = text(layer, cx + 5, y, S.blackMarket, {
    size: F.label,
    bold: true,
    color: colors.blessText,
    origin: [0.5, 0.5],
  }).setLetterSpacing(10);
  const half = title.width / 2 + 14;
  for (const [x, from, to] of [
    [cx - half - 154, 0, 1],
    [cx + half, 1, 0],
  ] as const)
    baked(layer, `hud-title-line-${from}`, { x, y, w: 154, h: 2 }, (c) => {
      const line = c.createLinearGradient(0, 0, 154, 0);
      line.addColorStop(from, fade(colors.blessText, 0));
      line.addColorStop(to, colors.blessText);
      c.fillStyle = line;
      c.fillRect(0, 0, 154, 1.4);
    });

  g.blackMarket.forEach((m, i) => {
    const slot = marketSlots[i];
    if (!slot) return;
    cardSlot(layer, slot);
    picture(layer, artPath(m.templateId), {
      x: slot.x + 3,
      y: slot.y + 3,
      w: slot.w - 6,
      h: slot.h - 6,
    });
    const mid = slot.x + slot.w / 2;
    text(layer, mid, slot.y + 159, marketName(m), {
      size: F.body,
      bold: true,
      color: colors.ink,
      origin: [0.5, 0.5],
    });
    const price = text(layer, mid + 12, slot.y + 185, String(m.price), {
      size: F.number,
      number: true,
      bold: true,
      color: colors.priceText,
      origin: [0.5, 0.5],
    });
    icon(layer, 'crystal', {
      x: mid - price.width / 2 - 14,
      y: slot.y + 175,
      size: 20,
      color: colors.priceText,
    });
  });
}

function drawConstellation(layer: Layer, g: PublicGameView): void {
  const now = constellationText(g);
  const r = constellationCard;
  cardSlot(layer, r);
  const inner = { x: r.x + 3, y: r.y + 3, w: r.w - 6, h: r.h - 6 };
  panel(layer, inner, colors.cardBottom);
  picture(layer, CONSTELLATION_BACK, inner);
  text(layer, r.x + r.w / 2, r.y + 116, now.name, {
    size: F.body,
    color: colors.focusGold,
    origin: [0.5, 0.5],
  });
  const right = r.x - 20;
  const mid = r.y + r.h / 2;
  text(layer, right, mid - 34, S.constellation, {
    size: F.body,
    color: colors.blessText,
    origin: [1, 0.5],
  });
  text(layer, right, mid + 2, now.cardName, {
    size: F.name,
    bold: true,
    color: colors.ink,
    origin: [1, 0.5],
  });
  text(layer, right, mid + 40, S.season(now.name, now.count), {
    size: F.body,
    color: colors.blessText,
    origin: [1, 0.5],
  });

  // 正負效果：兩段一起對著牌的中線置中
  const x = r.x + r.w + 20;
  const wrap = courtFrame.x + courtFrame.w - 20 - x - 34;
  const rows = [
    [S.upright, now.positive, colors.uprightText],
    [S.reversed, now.negative, colors.dangerText],
  ] as const;
  const bodies = rows.map(([, body]) =>
    // 不在半形空格處斷行，中文才會排滿
    text(layer, x + 34, 0, body.replaceAll(' ', '\u00a0'), {
      size: F.body,
      color: colors.ink,
      wrap,
    }),
  );
  const gap = 10;
  let y = mid - (bodies.reduce((sum, t) => sum + t.height, 0) + gap) / 2;
  rows.forEach(([label, , color], i) => {
    const body = bodies[i];
    if (!body) return;
    text(layer, x, y, label, { size: F.body, bold: true, color });
    body.setY(y);
    y += body.height + gap;
  });
}

/** 月面受光部分的輪廓。f＝朔望週期中的位置（0 朔、0.5 望） */
function litOutline(x: number, y: number, r: number, f: number): [number, number][] {
  const side = f <= 0.5 ? 1 : -1; // 上弦月亮右邊，下弦月亮左邊
  const curve = Math.cos(2 * Math.PI * f);
  const ys = Array.from({ length: 17 }, (_, i) => -1 + i / 8);
  const half = (t: number) => Math.sqrt(1 - t * t) * r;
  return [
    ...ys.map((t): [number, number] => [x + side * half(t), y + t * r]),
    ...[...ys].reverse().map((t): [number, number] => [x + side * curve * half(t), y + t * r]),
  ];
}

/** 月相弧帶 12 格：已過深色、當前燙金、未來淡（§11.3） */
function drawMoon(layer: Layer, g: PublicGameView): void {
  const { position, max } = g.moon;
  baked(layer, `hud-moon-${max}-${position}`, innerCourt, (c) => {
    c.translate(-innerCourt.x, -innerCourt.y);
    paintBand(c, position, max);
    moonDots(max).forEach((d, i) => paintPhase(c, d, i + 1, position, max));
  });

  const b = moonBox;
  baked(layer, 'hud-moon-box', { x: b.x - 8, y: b.y - 8, w: b.w + 16, h: b.h + 16 }, (c) => {
    c.shadowColor = fade(colors.ink, 0.25);
    c.shadowBlur = 6;
    c.shadowOffsetY = 2;
    c.beginPath();
    c.roundRect(9, 9, b.w - 2, b.h - 2, 10);
    c.fillStyle = colors.parchment;
    c.fill();
    c.shadowColor = 'transparent';
    c.strokeStyle = colors.blessText;
    c.lineWidth = 2;
    c.stroke();
  });
  text(layer, cx, b.y + 27, S.moon, {
    size: F.label,
    bold: true,
    color: colors.blessText,
    origin: [0.5, 0.5],
  });
  const now = text(layer, 0, b.y + 63, String(position), {
    size: F.stat,
    stat: true,
    bold: true,
    color: colors.ink,
    origin: [0, 0.5],
  });
  const total = text(layer, 0, b.y + 67, S.moonMax(max), {
    size: F.number,
    number: true,
    bold: true,
    color: colors.blessText,
    origin: [0, 0.5],
  });
  now.setX(cx - (now.width + total.width) / 2);
  total.setX(now.x + now.width);
}

function paintBand(c: Ctx, position: number, max: number): void {
  const { x, y, radius: r, span } = MOON;
  const top = 1.5 * Math.PI;
  const ring = (outer: number, inner: number, half: number) => {
    c.beginPath();
    c.arc(x, y, outer, top - half, top + half);
    c.arc(x, y, inner, top + half, top - half, true);
    c.closePath();
  };
  const edge = span / 2 + 0.087;
  c.strokeStyle = colors.blessText;
  c.lineWidth = 2;
  ring(r + 29, r - 29, edge - 0.066);
  c.fillStyle = colors.parchmentDeep;
  c.fill();
  c.stroke();
  ring(r + 23, r - 23, edge);
  c.fillStyle = colors.parchment;
  c.fill();
  c.lineWidth = 1.6;
  c.stroke();
  for (let i = 0; i < max; i++) {
    const from = top - span / 2 + (span * i) / max;
    c.beginPath();
    c.arc(x, y, r + 23, from, from + span / max);
    c.arc(x, y, r - 23, from + span / max, from, true);
    c.closePath();
    const now = i === position - 1;
    c.fillStyle = now ? fade(colors.focusGold, 0.55) : fade(colors.blessText, i % 2 ? 0.07 : 0);
    c.fill();
    if (i > 0) {
      c.beginPath();
      c.moveTo(x + Math.cos(from) * (r - 23), y + Math.sin(from) * (r - 23));
      c.lineTo(x + Math.cos(from) * (r + 23), y + Math.sin(from) * (r + 23));
      c.stroke();
    }
  }
  const gem = (gx: number, gy: number, rx: number, ry: number) => {
    trace(c, [
      [gx, gy - ry],
      [gx + rx, gy],
      [gx, gy + ry],
      [gx - rx, gy],
    ]);
    c.fillStyle = colors.dangerText;
    c.fill();
    c.strokeStyle = colors.stainedGold;
    c.stroke();
  };
  for (const side of [-1, 1]) {
    const a = top + side * (span / 2 + 0.036);
    gem(x + Math.cos(a) * r, y + Math.sin(a) * r, 8, 13);
  }
  gem(x, y - r - 29, 6, 10);
}

function paintPhase(c: Ctx, d: Rect, phase: number, position: number, max: number): void {
  const [x, y] = [d.x + d.w / 2, d.y + d.h / 2];
  const now = phase === position;
  const past = phase < position;
  const r = now ? 15 : 12;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = past || now ? colors.ink : fade(colors.ink, 0.12);
  c.fill();
  c.strokeStyle = past || now ? colors.blessText : fade(colors.blessText, 0.5);
  c.lineWidth = 1.6;
  c.stroke();
  trace(c, litOutline(x, y, r, phase / max));
  c.fillStyle = now ? colors.focusGold : past ? colors.goldDeep : fade(colors.goldDeep, 0.35);
  c.fill();
}
