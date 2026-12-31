/** 中央內庭（§11.3）：上黑市 5 張、中星座與正負效果、下月相弧線與「月相 x／12」。 */
import type { PublicGameView } from '@tavern/protocol';
import {
  artPath,
  BOARD_ART,
  colors,
  screenFontSize as F,
  screenStrings as S,
} from '@tavern/ui-tokens';
import {
  constellationPlate,
  innerCourt as C,
  moonBox,
  moonDots,
  paintedMarket,
  paintedMoonBox,
} from '../layout.ts';
import { constellationText, marketName } from '../present.ts';
import { graphics, hex, panel, picture, text, type Layer } from './kit.ts';

const cx = C.x + C.w / 2;

export function drawCenter(layer: Layer, g: PublicGameView): void {
  // 有棋盤底圖時，內容要排進圖上畫好的框
  const painted = layer.scene.textures.exists(BOARD_ART);
  if (painted) drawPaintedMarket(layer, g);
  else drawMarket(layer, g);
  if (painted) panel(layer, constellationPlate, colors.parchment, colors.bronze);
  drawConstellation(layer, g, painted ? C.y + 306 : C.y + 320);
  drawMoon(layer, g, painted);
}

function marketTitle(layer: Layer): void {
  text(layer, cx, C.y + 16, S.blackMarket, {
    size: F.label,
    color: colors.ink,
    origin: [0.5, 0],
  });
}

/** 牌面、牌名、價格都收在底圖的牌框內；大牌殘卷加粗框 */
function drawPaintedMarket(layer: Layer, g: PublicGameView): void {
  marketTitle(layer);
  g.blackMarket.forEach((m, i) => {
    const slot = paintedMarket[i];
    if (!slot) return;
    if (m.kind === 'RELIC')
      graphics(layer)
        .lineStyle(4, hex(colors.bronze), 1)
        .strokeRect(slot.x, slot.y, slot.w, slot.h);
    picture(layer, artPath(m.templateId), { ...slot, y: slot.y + 6, h: 104 });
    text(layer, slot.x + slot.w / 2, slot.y + 110, marketName(m), {
      size: F.body,
      color: colors.ink,
      origin: [0.5, 0],
    });
    text(layer, slot.x + slot.w / 2, slot.y + 134, String(m.price), {
      size: F.number,
      number: true,
      color: colors.blessText,
      origin: [0.5, 0],
    });
  });
}

function drawMarket(layer: Layer, g: PublicGameView): void {
  marketTitle(layer);
  const w = 112;
  const gap = 20;
  const left = cx - (5 * w + 4 * gap) / 2;
  g.blackMarket.forEach((m, i) => {
    const x = left + i * (w + gap);
    const slot = { x, y: C.y + 60, w, h: 140 };
    panel(layer, slot, m.kind === 'RELIC' ? colors.bronze : colors.panel, colors.stainedGold);
    picture(layer, artPath(m.templateId), slot);
    text(layer, x + w / 2, C.y + 208, marketName(m), {
      size: F.body,
      color: colors.ink,
      origin: [0.5, 0],
      align: 'center',
      wrap: w + gap - 4,
    });
    text(layer, x + w / 2, C.y + 262, String(m.price), {
      size: F.number,
      number: true,
      color: colors.blessText,
      origin: [0.5, 0],
    });
  });
}

function drawConstellation(layer: Layer, g: PublicGameView, y: number): void {
  const c = constellationText(g);
  text(layer, C.x + 40, y, S.constellation, { size: F.body, color: colors.blessText });
  text(layer, C.x + 40, y + 30, c.name, { size: F.title, bold: true, color: colors.ink });
  text(layer, C.x + 40, y + 84, c.count, { size: F.number, number: true, color: colors.blessText });
  const tx = C.x + 260;
  text(layer, tx, y, S.upright, { size: F.body, color: colors.blessText });
  text(layer, tx + 36, y, c.positive, { size: F.body, color: colors.ink, wrap: C.w - 340 });
  text(layer, tx, y + 72, S.reversed, { size: F.body, color: colors.dangerText });
  text(layer, tx + 36, y + 72, c.negative, { size: F.body, color: colors.ink, wrap: C.w - 340 });
}

/** 月面受光部分的輪廓。f＝朔望週期中的位置（0 朔、0.5 望） */
function litOutline(x: number, y: number, r: number, f: number): { x: number; y: number }[] {
  const side = f <= 0.5 ? 1 : -1; // 上弦月亮右邊，下弦月亮左邊
  const curve = Math.cos(2 * Math.PI * f);
  const ys = Array.from({ length: 17 }, (_, i) => -1 + i / 8);
  const half = (t: number) => Math.sqrt(1 - t * t) * r;
  return [
    ...ys.map((t) => ({ x: x + side * half(t), y: y + t * r })),
    ...ys.reverse().map((t) => ({ x: x + side * curve * half(t), y: y + t * r })),
  ];
}

/** 月相弧線 12 格：已過深色、當前燙金、未來淡（§11.3；不加光暈） */
function drawMoon(layer: Layer, g: PublicGameView, painted: boolean): void {
  const { position, max } = g.moon;
  const gr = graphics(layer);
  moonDots(max, painted).forEach((d, i) => {
    const [x, y, r] = [d.x + d.w / 2, d.y + d.h / 2, d.w / 2];
    const now = i === position - 1;
    const past = i < position - 1;
    const disc = now ? colors.focusGold : past ? colors.ink : colors.parchment;
    gr.fillStyle(hex(disc), 1).fillCircle(x, y, r);
    if (!now) {
      gr.fillStyle(hex(past ? colors.stainedGold : colors.bronze), past ? 1 : 0.3);
      gr.beginPath();
      for (const p of litOutline(x, y, r, (i + 1) / (max + 1))) gr.lineTo(p.x, p.y);
      gr.closePath().fillPath();
    }
    gr.lineStyle(now ? 4 : 2, hex(now ? colors.ink : colors.bronze), past || now ? 1 : 0.5);
    gr.strokeCircle(x, y, r);
  });
  const box = painted ? paintedMoonBox : moonBox;
  // 底圖已畫好月相框
  if (!painted) panel(layer, box, colors.parchment, colors.bronze);
  const top = box.y + (box.h - moonBox.h) / 2;
  text(layer, cx, top + 6, S.moon, { size: F.body, color: colors.ink, origin: [0.5, 0] });
  text(layer, cx, top + 36, S.moonValue(position, max), {
    size: F.number,
    number: true,
    bold: true,
    color: colors.ink,
    origin: [0.5, 0],
  });
}
