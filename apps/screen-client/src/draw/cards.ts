/** 玩家卡（384×264，§11.3）：身分帶 → 狀態標籤帶 → 數值帶 → 資產帶。 */
import {
  colors,
  screenFontSize as F,
  screenLayout as L,
  screenStrings as S,
} from '@tavern/ui-tokens';
import type { Rect } from '../layout.ts';
import type { CardModel } from '../present.ts';
import { glow, graphics, hex, panel, text, type Layer } from './kit.ts';

const PAD = L.card.padding;

export function drawCard(layer: Layer, c: CardModel, r: Rect): void {
  if (c.active) {
    glow(layer, r);
    graphics(layer)
      .fillGradientStyle(
        hex(colors.activeCardTop),
        hex(colors.activeCardTop),
        hex(colors.activeCardBottom),
        hex(colors.activeCardBottom),
        1,
      )
      .fillRect(r.x, r.y, r.w, r.h);
  } else {
    panel(layer, r, colors.panel);
    graphics(layer).lineStyle(1, hex(colors.bronze), 1).strokeRect(r.x, r.y, r.w, r.h);
  }
  const card = layer.scene.add.container(0, 0);
  layer.add(card);
  // 離線＝去飽和（以半透明代替）＋離線標記
  if (c.offline) card.setAlpha(0.5);

  // 身分帶
  text(card, r.x + PAD, r.y + 14, c.nickname, { size: F.name, bold: true });
  text(card, r.x + PAD, r.y + 58, c.roleName, { size: F.body, color: colors.stainedGold });
  const flag = { x: r.x + r.w - PAD - 40, y: r.y, w: 40, h: 52 };
  panel(card, flag, colors.bronze);
  text(card, flag.x + 20, flag.y + 26, String(c.seatNo), {
    size: F.number,
    number: true,
    bold: true,
    color: colors.white,
    origin: [0.5, 0.5],
  });
  const mark = c.offline ? S.offline : c.bot ? S.bot : '';
  if (mark)
    text(layer, flag.x - 12, r.y + 18, mark, {
      size: F.body,
      color: colors.offline,
      origin: [1, 0],
    });

  // 狀態標籤帶（最多 3 個＋N）
  let tx = r.x + PAD;
  for (const tag of c.tags) {
    const t = text(card, tx + 10, r.y + 100, tag, {
      size: F.body,
      color: tag === S.active ? colors.ink : colors.parchment,
    });
    const chip = { x: tx, y: r.y + 96, w: t.width + 20, h: 34 };
    const bg = panel(card, chip, tag === S.active ? colors.focusGold : colors.stage);
    card.sendToBack(bg); // 標籤底色放在文字後面
    tx += chip.w + 8;
  }

  // 數值帶
  const y = r.y + 142;
  const stat = (x: number, label: string, value: string, color: string) => {
    const l = text(card, x, y + 16, label, { size: F.body, color: colors.parchment });
    text(card, x + l.width + 8, y, value, { size: F.stat, stat: true, bold: true, color });
  };
  if (c.ghost) {
    stat(r.x + PAD, S.statSoul, String(c.soulFire), c.reviveSoon ? colors.reviving : colors.ghost);
    stat(r.x + PAD + 200, S.statCrystal, String(c.crystals), colors.crystal);
  } else {
    stat(r.x + PAD, S.statHp, String(c.hp), c.hpLow ? colors.dyingText : colors.parchment);
    stat(
      r.x + PAD + 116,
      S.statDrunk,
      String(c.drunk),
      c.drunkMax ? colors.blackout : colors.drunk,
    );
    stat(r.x + PAD + 232, S.statCrystal, String(c.crystals), colors.crystal);
  }

  // 資產帶
  graphics(card)
    .lineStyle(1, hex(colors.bronze), 1)
    .lineBetween(r.x + PAD, r.y + 206, r.x + r.w - PAD, r.y + 206);
  let ax = r.x + PAD;
  for (const [label, n] of [
    [S.assetTavern, c.taverns],
    [S.assetItem, c.items],
    [S.assetMajor, c.majors],
  ] as const) {
    const l = text(card, ax, r.y + 220, label, { size: F.body });
    const v = text(card, ax + l.width + 6, r.y + 214, String(n), { size: F.number, number: true });
    ax += l.width + v.width + 28;
  }
  if (c.hasRelic)
    text(card, ax, r.y + 220, S.assetRelic, { size: F.body, color: colors.focusGold });
}
