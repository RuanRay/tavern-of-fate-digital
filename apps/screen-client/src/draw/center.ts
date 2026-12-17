/** 中央內庭（§11.3）：上黑市 5 張、中星座與正負效果、下月相弧線與「月相 x／12」。 */
import type { PublicGameView } from '@tavern/protocol';
import { colors, screenFontSize as F, screenStrings as S } from '@tavern/ui-tokens';
import { innerCourt as C } from '../layout.ts';
import { constellationText, marketName } from '../present.ts';
import { graphics, hex, panel, text, type Layer } from './kit.ts';

const cx = C.x + C.w / 2;

export function drawCenter(layer: Layer, g: PublicGameView): void {
  drawMarket(layer, g);
  drawConstellation(layer, g);
  drawMoon(layer, g);
}

function drawMarket(layer: Layer, g: PublicGameView): void {
  text(layer, cx, C.y + 16, S.blackMarket, {
    size: F.label,
    color: colors.ink,
    origin: [0.5, 0],
  });
  const w = 112;
  const gap = 20;
  const left = cx - (5 * w + 4 * gap) / 2;
  g.blackMarket.forEach((m, i) => {
    const x = left + i * (w + gap);
    // 卡面素材未到：佔位色塊
    panel(
      layer,
      { x, y: C.y + 60, w, h: 140 },
      m.kind === 'RELIC' ? colors.bronze : colors.panel,
      colors.stainedGold,
    );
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

function drawConstellation(layer: Layer, g: PublicGameView): void {
  const c = constellationText(g);
  const y = C.y + 320;
  text(layer, C.x + 40, y, S.constellation, { size: F.body, color: colors.blessText });
  text(layer, C.x + 40, y + 30, c.name, { size: F.title, bold: true, color: colors.ink });
  text(layer, C.x + 40, y + 84, c.count, { size: F.number, number: true, color: colors.blessText });
  const tx = C.x + 260;
  text(layer, tx, y, S.upright, { size: F.body, color: colors.blessText });
  text(layer, tx + 36, y, c.positive, { size: F.body, color: colors.ink, wrap: C.w - 340 });
  text(layer, tx, y + 72, S.reversed, { size: F.body, color: colors.dangerText });
  text(layer, tx + 36, y + 72, c.negative, { size: F.body, color: colors.ink, wrap: C.w - 340 });
}

/** 月相弧線 12 格：已走過的格子填滿 */
function drawMoon(layer: Layer, g: PublicGameView): void {
  const { position, max } = g.moon;
  const gr = graphics(layer);
  const ox = cx;
  const oy = C.y + C.h + 60;
  const radius = 230;
  for (let i = 0; i < max; i++) {
    const a = Math.PI + ((i + 0.5) / max) * Math.PI;
    const x = ox + Math.cos(a) * radius;
    const y = oy + Math.sin(a) * radius;
    const done = i < position;
    gr.fillStyle(hex(done ? colors.stainedGold : colors.parchment), 1).fillCircle(x, y, 16);
    gr.lineStyle(2, hex(i === position - 1 ? colors.ink : colors.bronze), 1).strokeCircle(x, y, 16);
  }
  const box = { x: cx - 90, y: oy - 130, w: 180, h: 84 };
  panel(layer, box, colors.parchment, colors.bronze);
  text(layer, cx, box.y + 6, S.moon, { size: F.body, color: colors.ink, origin: [0.5, 0] });
  text(layer, cx, box.y + 36, S.moonValue(position, max), {
    size: F.number,
    number: true,
    bold: true,
    color: colors.ink,
    origin: [0.5, 0],
  });
}
