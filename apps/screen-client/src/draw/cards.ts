/** 玩家卡（384×264，§11.3）：身分帶 → 狀態標籤帶 → 數值帶 → 資產帶。 */
import {
  colors,
  screenFontSize as F,
  screenLayout as L,
  screenStrings as S,
} from '@tavern/ui-tokens';
import type { Rect } from '../layout.ts';
import { DRUNK_MAX, SOUL_REVIVE, type CardModel } from '../present.ts';
import { DISTRICT_COLOR } from './board.ts';
import { glow, graphics, hex, panel, picture, text, type Layer } from './kit.ts';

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
  text(card, r.x + PAD, r.y + 14, c.nickname, {
    size: F.name,
    bold: true,
    color: c.active ? colors.focusGold : colors.parchment,
  });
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

  // 頭像放在右側空位；狀態標籤疊在它上面
  if (c.avatar) picture(card, c.avatar, { x: r.x + r.w - PAD - 80, y: r.y + 56, w: 80, h: 80 });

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
    const soul = `${c.soulFire}${S.soulGate(SOUL_REVIVE)}`;
    stat(r.x + PAD, S.statSoul, soul, c.reviveSoon ? colors.reviving : colors.ghost);
    stat(r.x + PAD + 200, S.statCrystal, String(c.crystals), colors.crystal);
  } else {
    stat(r.x + PAD, S.statHp, String(c.hp), c.hpLow ? colors.dyingText : colors.parchment);
    stat(
      r.x + PAD + 116,
      S.statDrunk,
      String(c.drunk),
      c.drunkMax ? colors.blackout : colors.drunk,
    );
    if (c.drunk >= DRUNK_MAX) drunkAlarm(card, r.x + PAD + 108, y);
    stat(r.x + PAD + 232, S.statCrystal, String(c.crystals), colors.crystal);
  }

  // 資產帶
  graphics(card)
    .lineStyle(1, hex(colors.bronze), 1)
    .lineBetween(r.x + PAD, r.y + 206, r.x + r.w - PAD, r.y + 206);
  assets(card, c, r);
}

/** 醉意滿格：紫框。掛上名稱讓場景做脈衝 */
function drunkAlarm(layer: Layer, x: number, y: number) {
  const g = graphics(layer).lineStyle(3, hex(colors.blackout), 1).strokeRect(x, y, 108, 54);
  g.setName('pulse');
}

/** 資產帶。全佔標記或公開大牌出現時改用單字標籤，才放得下 */
function assets(card: Layer, c: CardModel, r: Rect) {
  const crowded = c.fullDistricts.length > 0 || c.publicMajors.length > 0;
  let ax = r.x + PAD;
  const mark = (label: string, fill: string) => {
    panel(card, { x: ax, y: r.y + 217, w: 28, h: 34 }, fill, colors.stainedGold, 1);
    text(card, ax + 14, r.y + 234, label, {
      size: F.body,
      color: colors.white,
      origin: [0.5, 0.5],
    });
    ax += 32;
  };
  const count = (label: string, n: number) => {
    const l = text(card, ax, r.y + 220, label, { size: F.body });
    const v = text(card, ax + l.width + 6, r.y + 214, String(n), { size: F.number, number: true });
    ax += l.width + v.width + (crowded ? 16 : 28);
  };
  count(crowded ? S.crowdedTavern : S.assetTavern, c.taverns);
  // ponytail: 最多畫 2 個街區標記，三區以上全佔幾乎不會發生；需要時再縮小
  for (const d of c.fullDistricts.slice(0, 2))
    mark(S.fullDistrict, DISTRICT_COLOR[d] ?? colors.panel);
  count(crowded ? S.crowdedItem : S.assetItem, c.items);
  count(crowded ? S.crowdedMajor : S.assetMajor, c.majors);
  for (const initial of c.publicMajors.slice(0, 2)) mark(initial, colors.stage);
  if (c.hasRelic)
    text(card, ax, r.y + 220, S.assetRelic, { size: F.body, color: colors.focusGold });
}

/** 公開決策倒數條（卡片最下緣）。回傳更新函式，由場景定時呼叫 */
export function drawCountdown(
  layer: Layer,
  r: Rect,
  deadline: { endsAt: number; totalMs: number },
  now: () => number,
): () => void {
  const full = r.w - PAD * 2 - 44;
  // 畫在數值與資產列的分隔線上：卡片底部的資產列擠滿時不會相黏
  const y = r.y + 203;
  const bar = graphics(layer);
  const secs = text(layer, r.x + r.w - PAD, y + 3, '0', { size: F.body, origin: [1, 0.5] });
  const update = () => {
    const left = Math.min(deadline.totalMs, Math.max(0, deadline.endsAt - now()));
    bar.clear();
    bar.fillStyle(hex(colors.stage), 1).fillRect(r.x + PAD, y, full, 6);
    bar.fillStyle(hex(colors.stainedGold), 1);
    bar.fillRect(r.x + PAD, y, (full * left) / deadline.totalMs, 6);
    const shown = String(Math.ceil(left / 1000));
    secs.setText(shown);
    document.body.dataset['countdown'] = shown;
  };
  update();
  return update;
}

/** 斷片代理：兩張玩家卡之間的連線（走卡片靠棋盤的那一側） */
export function drawProxyLine(layer: Layer, from: Rect, to: Rect): void {
  const side = (r: Rect) => ({
    x: r.x < L.board.x ? r.x + r.w : r.x,
    y: r.y + r.h / 2,
    out: r.x < L.board.x ? 24 : -24,
  });
  const [a, b] = [side(from), side(to)];
  const g = graphics(layer).lineStyle(4, hex(colors.blackout), 1);
  g.beginPath();
  g.moveTo(a.x, a.y);
  g.lineTo(a.x + a.out, a.y);
  g.lineTo(b.x + b.out, b.y);
  g.lineTo(b.x, b.y);
  g.strokePath();
  g.fillStyle(hex(colors.blackout), 1).fillCircle(b.x, b.y, 8);
  text(layer, (a.x + a.out + b.x + b.out) / 2, (a.y + b.y) / 2, S.proxy, {
    size: F.body,
    color: colors.ink,
    origin: [0.5, 0.5],
  }).setBackgroundColor(colors.blackout);
}
