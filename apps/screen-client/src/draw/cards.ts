/** 玩家卡（384×264，§11.3、docs/UI示意 Main 與 Cards）：頭像與名字 → 狀態標籤 → 三大數值 → 資產。 */
import {
  artPath,
  colors,
  screenFontSize as F,
  screenLayout as L,
  screenStrings as S,
} from '@tavern/ui-tokens';
import type { Rect } from '../layout.ts';
import { DRUNK_MAX, SOUL_REVIVE, type CardModel } from '../present.ts';
import { DISTRICT_COLOR } from './board.ts';
import { avatar, icon, roleColor, type IconName } from './icons.ts';
import { drawnTexts, glow, graphics, hex, panel, picture, text, type Layer } from './kit.ts';
import { baked, fade, frame, trace } from './ornament.ts';

const PAD = 42;
/** 標籤列最右可以排到哪裡 */
const TAG_END = 372;

export function drawCard(layer: Layer, c: CardModel, r: Rect): void {
  if (c.active) glow(layer, r);
  const card = layer.scene.add.container(0, 0);
  layer.add(card);
  // 離線＝去飽和（以半透明代替）＋離線標記
  if (c.offline) card.setAlpha(0.5);
  cardBack(card, r, c.active);

  const role = roleColor(c.roleId);
  ribbon(card, { x: r.x + 284, y: r.y, w: 34, h: 52 }, c.seatNo, role);
  avatar(card, c.avatar, {
    x: r.x + 72,
    y: r.y + 60,
    size: 60,
    ring: c.ghost ? colors.ghost : role.fill,
    fill: role.fill,
  });
  text(card, r.x + 116, r.y + 45, c.nickname, {
    size: F.name,
    bold: true,
    color: c.active ? colors.focusGold : colors.parchment,
    origin: [0, 0.5],
  });
  const roleName = text(card, r.x + 116, r.y + 79, c.roleName, {
    size: F.body,
    color: colors.goldMuted,
    origin: [0, 0.5],
  });
  if (c.offline)
    chip(
      layer,
      roleName.x + roleName.width + 12,
      r.y + 63,
      S.offline,
      colors.parchment,
      colors.panel,
    );

  let tx = r.x + PAD;
  for (const label of c.tags) {
    const w = tag(card, tx, r.y + 101, label, r.x + TAG_END, label === c.asking);
    tx += w + 8;
  }
  stats(card, c, r);

  baked(card, 'hud-rule', { x: r.x + 38, y: r.y + 181, w: 308, h: 2 }, (g) => {
    const line = g.createLinearGradient(0, 0, 308, 0);
    line.addColorStop(0, fade(colors.stainedGold, 0));
    line.addColorStop(0.15, fade(colors.stainedGold, 0.55));
    line.addColorStop(0.85, fade(colors.stainedGold, 0.55));
    line.addColorStop(1, fade(colors.stainedGold, 0));
    g.fillStyle = line;
    g.fillRect(0, 0, 308, 1.4);
  });
  assets(card, c, r);
}

/** 卡片底：深色（行動者暖棕）漸層、燙金框、陰影 */
function cardBack(layer: Layer, r: Rect, active: boolean): void {
  const m = 36;
  const box = { x: r.x - m, y: r.y - m, w: r.w + m * 2, h: r.h + m * 2 };
  baked(layer, `hud-card-${active ? 'active' : 'idle'}`, box, (c) => {
    const top = active ? colors.activeCardTop : colors.cardTop;
    const bottom = active ? colors.activeCardBottom : colors.cardBottom;
    const g = c.createLinearGradient(m + r.w * 0.35, m, m + r.w * 0.65, m + r.h);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    c.save();
    c.shadowColor = fade(colors.stage, 0.7);
    c.shadowBlur = 26;
    [c.shadowOffsetX, c.shadowOffsetY] = [6, 10];
    c.fillStyle = g;
    c.fillRect(m, m, r.w, r.h);
    c.restore();
    if (!active) c.globalAlpha = 0.75;
    frame(
      c,
      { x: m + 4, y: m + 4, w: r.w - 8, h: r.h - 8 },
      {
        scale: 0.625,
        line: active ? colors.activeFrame : colors.stainedGold,
        lit: active ? colors.focusGold : colors.goldMuted,
        finials: { left: top, right: bottom },
      },
    );
  });
}

/** 座號旗：角色色，下緣內凹 */
function ribbon(layer: Layer, r: Rect, seatNo: number, role: { fill: string; text: string }) {
  baked(layer, `hud-ribbon-${role.fill}`, r, (c) => {
    trace(c, [
      [0, 0],
      [r.w, 0],
      [r.w, r.h],
      [r.w / 2, r.h * 0.78],
      [0, r.h],
    ]);
    c.fillStyle = role.fill;
    c.fill();
  });
  text(layer, r.x + r.w / 2, r.y + 21, String(seatNo), {
    size: F.number,
    number: true,
    bold: true,
    color: role.text,
    origin: [0.5, 0.5],
  });
}

const TAG_COLOR: Record<string, string> = {
  [S.ghost]: colors.ghost,
  [S.reviveSoon]: colors.reviving,
  [S.dying]: colors.dyingText,
};

/** 狀態標籤：行動中是燙金斜角牌，其餘是細框。放不下就不畫，回傳寬度 */
function tag(
  card: Layer,
  x: number,
  y: number,
  label: string,
  end: number,
  asking = false,
): number {
  if (label !== S.active) {
    const color =
      TAG_COLOR[label] ??
      (asking ? colors.focusGold : label.endsWith(S.proxy) ? colors.blackout : colors.parchment);
    return chip(card, x, y, label, color, null, end);
  }
  const w = 102;
  baked(card, 'hud-tag-active', { x, y, w, h: 33 }, (c) => {
    c.beginPath();
    c.moveTo(8, 0);
    c.lineTo(w, 0);
    c.lineTo(w - 8, 33);
    c.lineTo(0, 33);
    const g = c.createLinearGradient(0, 0, 0, 33);
    g.addColorStop(0, colors.focusGold);
    g.addColorStop(1, colors.stainedGold);
    c.fillStyle = g;
    c.fill();
  });
  text(card, x + w / 2, y + 16, label, {
    size: F.body,
    bold: true,
    color: colors.ink,
    origin: [0.5, 0.5],
  });
  return w;
}

function chip(
  layer: Layer,
  x: number,
  y: number,
  label: string,
  color: string,
  fill: string | null,
  end = Infinity,
): number {
  const back = graphics(layer);
  const t = text(layer, x + 11, y + 16, label, { size: F.body, color, origin: [0, 0.5] });
  const w = t.width + 22;
  if (x + w > end) {
    t.destroy();
    return 0;
  }
  back.fillStyle(hex(fill ?? colors.stage), fill ? 1 : 0.18).fillRect(x, y, w, 32);
  back.lineStyle(1, hex(color), 0.45).strokeRect(x, y, w, 32);
  return w;
}

/** 三大數值：圖示＋數字；亡魂只有魂火與晶石 */
function stats(card: Layer, c: CardModel, r: Rect): void {
  const y = r.y + 157;
  const stat = (
    column: number,
    name: IconName,
    label: string,
    value: number,
    paint: { icon: string; value: string },
  ) => {
    const x = r.x + PAD + 4 + column * 99;
    icon(card, name, { x, y: y - 13, size: 26, color: paint.icon, label });
    return text(card, x + 36, y, String(value), {
      size: F.stat,
      stat: true,
      bold: true,
      color: paint.value,
      origin: [0, 0.5],
    });
  };
  const crystal = { icon: colors.crystal, value: colors.crystal };
  if (c.ghost) {
    const color = c.reviveSoon ? colors.reviving : colors.ghost;
    const soul = stat(0, 'soul', S.statSoul, c.soulFire, { icon: color, value: color });
    text(card, soul.x + soul.width + 4, y + 4, S.soulGate(SOUL_REVIVE), {
      size: F.number,
      number: true,
      color: colors.ghost,
      origin: [0, 0.5],
    });
    stat(1.25, 'crystal', S.statCrystal, c.crystals, crystal);
    return;
  }
  const hp = c.hpLow ? colors.dyingText : null;
  stat(0, 'heart', S.statHp, c.hp, {
    icon: hp ?? colors.stainedGold,
    value: hp ?? colors.parchment,
  });
  const drunk = c.drunkMax ? colors.blackout : null;
  if (c.drunk >= DRUNK_MAX) drunkAlarm(card, r.x + 140, r.y + 133);
  stat(1, 'cup', S.statDrunk, c.drunk, {
    icon: drunk ?? colors.drunk,
    value: drunk ?? colors.parchment,
  });
  stat(2, 'crystal', S.statCrystal, c.crystals, crystal);
}

/** 醉意滿格：紫框。掛上名稱讓場景做脈衝 */
function drunkAlarm(layer: Layer, x: number, y: number) {
  graphics(layer)
    .lineStyle(2, hex(colors.blackout), 1)
    .strokeRoundedRect(x, y, 96, 48, 6)
    .lineStyle(8, hex(colors.blackout), 0.25)
    .strokeRoundedRect(x - 3, y - 3, 102, 54, 8)
    .setName('pulse');
}

/** 資產：酒館（同區全佔加「全」）、道具、大牌（公開的附縮圖）、聖物皇冠 */
function assets(card: Layer, c: CardModel, r: Rect) {
  const mid = r.y + 212;
  let x = r.x + PAD;
  const crowded = c.fullDistricts.length > 0 || c.publicMajors.length > 0;
  const gap = crowded ? 8 : 14;
  const count = (name: IconName, label: string, n: number) => {
    icon(card, name, { x, y: mid - 12, size: 24, color: colors.goldMuted, label });
    const v = text(card, x + 30, mid, String(n), {
      size: F.number,
      number: true,
      bold: true,
      origin: [0, 0.5],
    });
    x += 30 + v.width + gap;
  };
  count('house', S.assetTavern, c.taverns);
  // ponytail: 最多畫 2 個街區標記，三區以上全佔幾乎不會發生；需要時再縮小
  for (const d of c.fullDistricts.slice(0, 2)) {
    const box = { x: x - 2, y: mid - 14, w: 28, h: 28 };
    panel(card, box, DISTRICT_COLOR[d] ?? colors.panel, colors.goldMuted, 1);
    text(card, box.x + 14, mid, S.fullDistrict, {
      size: F.body,
      bold: true,
      color: colors.white,
      origin: [0.5, 0.5],
    });
    x += 32;
  }
  count('item', S.assetItem, c.items);
  count('major', S.assetMajor, c.majors);
  for (const major of c.publicMajors.slice(0, 2)) {
    const box = { x: x - 2, y: mid - 17, w: 24, h: 34 };
    panel(card, box, colors.stage, colors.stainedGold, 1);
    if (picture(card, artPath(major.templateId), box))
      drawnTexts.push({ text: major.initial, size: F.body, height: F.body, kind: 'text' });
    else
      text(card, box.x + 12, mid, major.initial, {
        size: F.body,
        color: colors.white,
        origin: [0.5, 0.5],
      });
    x += 28;
  }
  if (c.hasRelic)
    icon(card, 'crown', {
      x,
      y: mid - 13,
      size: 26,
      color: colors.focusGold,
      label: S.assetRelic,
    });
}

/** 公開決策倒數條（卡片最下緣）。回傳更新函式，由場景定時呼叫 */
export function drawCountdown(
  layer: Layer,
  r: Rect,
  deadline: { endsAt: number; totalMs: number },
  now: () => number,
): () => void {
  const full = 278;
  const y = r.y + 234;
  const bar = graphics(layer);
  const secs = text(layer, r.x + r.w - 36, y + 4, '0', { size: F.body, origin: [1, 0.5] });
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
  const g = graphics(layer).lineStyle(3, hex(colors.blackout), 1);
  const corners = [a, { x: a.x + a.out, y: a.y }, { x: b.x + b.out, y: b.y }, b];
  corners.slice(1).forEach((to, i) => {
    const start = corners[i] ?? to;
    // 虛線：每段 12、間隔 8
    const long = Math.hypot(to.x - start.x, to.y - start.y);
    const at = (d: number) => ({
      x: start.x + ((to.x - start.x) * d) / long,
      y: start.y + ((to.y - start.y) * d) / long,
    });
    for (let d = 0; d < long; d += 20) {
      const [p, q] = [at(d), at(Math.min(long, d + 12))];
      g.lineBetween(p.x, p.y, q.x, q.y);
    }
  });
  g.fillStyle(hex(colors.blackout), 1).fillCircle(b.x, b.y, 8);
  text(layer, (a.x + a.out + b.x + b.out) / 2, (a.y + b.y) / 2, S.proxy, {
    size: F.body,
    color: colors.ink,
    origin: [0.5, 0.5],
  }).setBackgroundColor(colors.blackout);
}
