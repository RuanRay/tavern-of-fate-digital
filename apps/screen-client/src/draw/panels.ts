/** 中央事件面板（docs/UI示意 Events、States）：擲骰、對決、換星座、聖物、斷片、斷線等待、提前結束。 */
import { ROLE_BY_ID } from '@tavern/catalog';
import type { DuelPublicState, PlayerPublic, PublicGameView } from '@tavern/protocol';
import {
  avatarArt,
  colors,
  screenFontSize as F,
  screenLayout as L,
  screenStrings as S,
} from '@tavern/ui-tokens';
import type { Effect, Tone } from '../effects.ts';
import type { Rect } from '../layout.ts';
import { drawConstellationCard } from './constellation.ts';
import { avatar, icon, roleColor } from './icons.ts';
import { graphics, hex, panel, picture, text, type Layer } from './kit.ts';
import { baked, fade, gold, heading, plaque, scrim, trace } from './ornament.ts';

const TITLE: Record<Tone, string> = {
  INFO: colors.stainedGold,
  GOOD: colors.reviving,
  BAD: colors.dyingText,
};
const CX = L.width / 2;
const CY = L.height / 2;
const PAD = 56;
const ART = { w: 150, h: 212 };

/** 置中的面板；高度取 20 的倍數，底圖才不會每次都重畫 */
export function center(w: number, h: number): Rect {
  const tall = Math.ceil(h / 20) * 20;
  return { x: CX - w / 2, y: CY - tall / 2, w, h: tall };
}

export function face(
  layer: Layer,
  p: PlayerPublic,
  x: number,
  y: number,
  size: number,
  ring?: string,
) {
  const role = roleColor(p.roleId);
  const img = avatar(layer, p.roleId ? avatarArt(p.roleId) : null, {
    x,
    y,
    size,
    ring: ring ?? role.fill,
    fill: role.fill,
  });
  if (p.relic)
    icon(layer, 'crown', {
      x: x + size / 2 - 20,
      y: y - size / 2,
      size: 30,
      color: colors.focusGold,
    });
  return img;
}

/** 菱形寶石裡的大點數 */
function gem(layer: Layer, x: number, y: number, value: number): void {
  const [w, h] = [170, 194];
  baked(layer, 'hud-gem', { x: x - w / 2, y: y - h / 2, w, h }, (c) => {
    const [mx, my] = [w / 2, h / 2];
    trace(c, [
      [mx, 4],
      [w - 4, my],
      [mx, h - 4],
      [4, my],
    ]);
    c.fillStyle = colors.panelDeep;
    c.fill();
    c.strokeStyle = gold(c, 0, 0, w, h);
    c.lineWidth = 3;
    c.stroke();
    c.lineWidth = 1;
    c.strokeStyle = fade(colors.stainedGold, 0.45);
    for (const [px, py] of [
      [mx - 34, my - 20],
      [mx + 34, my - 20],
      [mx, my + 44],
    ] as const)
      for (const [qx, qy] of [
        [mx, 4],
        [w - 4, my],
        [mx, h - 4],
        [4, my],
      ] as const) {
        c.beginPath();
        c.moveTo(px, py);
        c.lineTo(qx, qy);
        c.stroke();
      }
    c.beginPath();
    c.arc(mx, my, 42, 0, Math.PI * 2);
    c.fillStyle = colors.panelDeep;
    c.fill();
  });
  text(layer, x, y, String(value), {
    size: 72,
    number: true,
    bold: true,
    color: colors.focusGold,
    origin: [0.5, 0.5],
  });
}

const LINE_COLOR: Record<Tone, string> = {
  INFO: colors.parchment,
  GOOD: colors.uprightLight,
  BAD: colors.dyingText,
};

/** 通用面板：標題在上；左邊依序放頭像、點數、牌圖，右邊文字。只有文字時置中 */
export function drawBanner(
  layer: Layer,
  effect: Effect & { type: 'banner' },
  game: PublicGameView,
): void {
  if (effect.duel) return void drawDuel(layer, game, effect.duel);
  const who = game.players.find((p) => p.id === effect.who);
  const art = effect.art && layer.scene.textures.exists(effect.art) ? effect.art : null;
  const showGem = effect.gem !== undefined;
  const pieces = [who ? 130 : 0, showGem ? 170 : 0, art ? ART.w : 0].filter((w) => w > 0);
  const aside = pieces.reduce((sum, w) => sum + w + 36, 0);
  const rich = showGem || art !== null;
  const w = rich ? 900 : 760;
  const wrap = w - PAD * 2 - aside;

  // 先排文字量高度，再墊底板
  const texts = layer.scene.add.container(0, 0);
  const left = aside > 0;
  const origin: [number, number] = [left ? 0 : 0.5, 0];
  let h = 0;
  const add = (line: string, size: number, color: string, label?: string, bold = false) => {
    const indent = label ? 38 : 0;
    const t = text(texts, indent, h, line.replaceAll(' ', '\u00a0'), {
      size,
      color: label ? colors.parchment : color,
      bold,
      origin,
      wrap: wrap - indent,
      align: left ? 'left' : 'center',
    });
    if (label) text(texts, 0, h, label, { size, color, bold: true });
    h += t.height + 10;
  };
  if (effect.headline) add(effect.headline, F.name, colors.focusGold, undefined, true);
  if (effect.sub) add(effect.sub, F.label, colors.parchment);
  for (const { line, label, tone } of effect.lines ?? [])
    add(line, F.label, LINE_COLOR[tone ?? 'INFO'], label);

  const body = Math.max(h, who ? 130 : 0, showGem ? 194 : 0, art ? ART.h : 0);
  const r = center(w, 130 + body + (body > 0 ? 50 : 0));
  if (rich) scrim(layer, 0.45);
  plaque(layer, r);
  heading(layer, CX, r.y + 66, effect.title, F.name, TITLE[effect.tone]);
  const mid = r.y + 116 + (r.h - 116 - 46) / 2;
  // 文字短的時候整組一起置中，不會偏一邊
  const widest = Math.max(0, ...texts.list.map((t) => ('width' in t ? Number(t.width) : 0)));
  let x = left ? CX - (aside + Math.min(widest + 38, wrap)) / 2 : CX;
  if (who) {
    face(layer, who, x + 65, mid, 130, effect.tone === 'BAD' ? colors.dying : undefined);
    x += 166;
  }
  if (effect.gem !== undefined) {
    gem(layer, x + 85, mid, effect.gem);
    x += 206;
  }
  if (art) {
    const box = { x, y: mid - ART.h / 2, ...ART };
    if (effect.star) drawConstellationCard(layer, box, effect.star);
    else {
      panel(layer, box, colors.parchment, colors.stainedGold, 3);
      picture(layer, art, { x: x + 3, y: box.y + 3, w: ART.w - 6, h: ART.h - 6 });
    }
    x += ART.w + 36;
  }
  texts.setPosition(x, mid - h / 2);
  layer.add(texts);
}

type DuelInfo = Pick<DuelPublicState, 'attackerId' | 'defenderId'> & {
  name: string;
  rules: string;
  /** 進行中的對決才有：回報狀況與擲出的點數 */
  state?: DuelPublicState;
};

/** 經過的時間，例如 04:32 */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(s / 60))}:${two(s % 60)}`;
}

/** 對決：雙方頭像、小遊戲卡、各自的回報狀態；有人斷線時改成等待重連 */
export function drawDuel(
  layer: Layer,
  game: PublicGameView,
  d: DuelInfo,
  now?: () => number,
): (() => void) | undefined {
  const find = (id: string) => game.players.find((p) => p.id === id);
  const [a, b] = [find(d.attackerId), find(d.defenderId)];
  if (!a || !b) return undefined;
  scrim(layer, 0.45);
  const lost = d.state && [a, b].find((p) => !p.connected && !p.bot);
  if (lost) return drawWaitingBack(layer, lost, now);

  const r = center(1200, 560);
  plaque(layer, r);
  heading(layer, CX, r.y + 72, S.duelTitle, F.name);
  const s = d.state;
  const sides = [
    [a, r.x + 220, s?.reported.attacker, s?.dice?.attacker],
    [b, r.x + r.w - 220, s?.reported.defender, s?.dice?.defender],
  ] as const;
  for (const [p, x, reported, dice] of sides) {
    face(layer, p, x, r.y + 190, 130);
    const line = (y: number, value: string, size: number, color: string, bold = false) =>
      text(layer, x, y, value, { size, color, bold, origin: [0.5, 0.5] });
    line(r.y + 288, p.nickname, F.name, colors.parchment, true);
    const role = p.roleId ? ROLE_BY_ID[p.roleId].name : '';
    line(r.y + 330, `${S.seatNo(p.seatIndex + 1)}・${role}`, F.body, colors.goldMuted);
    if (typeof dice === 'number')
      text(layer, x + 100, r.y + 190, String(dice), {
        size: F.stat,
        stat: true,
        bold: true,
        color: colors.focusGold,
        origin: [0.5, 0.5],
      });
    if (s && (s.stage === 'PLAY' || s.stage === 'REPORT' || s.stage === 'VERDICT'))
      status(layer, x, r.y + 382, reported ? S.reported : S.notReported, !!reported);
  }
  minigameCard(layer, r.y + 220, d);
  const note = s?.stage === 'VERDICT' ? S.duelVerdict : S.duelNote;
  text(layer, CX, r.y + r.h - 72, note, {
    size: F.body,
    color: colors.goldMuted,
    origin: [0.5, 0.5],
  });
  return undefined;
}

/** 回報狀態：兩端尖的細框 */
function status(layer: Layer, x: number, y: number, label: string, done: boolean): void {
  const color = done ? colors.focusGold : colors.goldMuted;
  const [w, h] = [140, 40];
  baked(layer, `hud-status-${done}`, { x: x - w / 2, y: y - h / 2, w, h }, (c) => {
    trace(c, [
      [12, 1],
      [w - 12, 1],
      [w - 1, h / 2],
      [w - 12, h - 1],
      [12, h - 1],
      [1, h / 2],
    ]);
    c.strokeStyle = color;
    c.stroke();
  });
  text(layer, x, y, label, { size: F.body, color, origin: [0.5, 0.5] });
}

/** 羊皮紙小遊戲卡；還沒決定小遊戲時不畫 */
function minigameCard(layer: Layer, cy: number, d: DuelInfo): void {
  if (!d.name) return;
  const w = 460;
  const inside = layer.scene.add.container(0, 0);
  const title = text(inside, CX - w / 2 + 28, 0, d.name, {
    size: F.title,
    bold: true,
    color: colors.ink,
  });
  const rules = text(inside, title.x, title.height + 8, d.rules, {
    size: F.body,
    color: colors.ink,
    wrap: w - 56,
  });
  const h = rules.y + rules.height + 48;
  const top = Math.max(cy - h / 2, CY - 180);
  panel(layer, { x: CX - w / 2, y: top, w, h }, colors.parchment, colors.stainedGold, 3);
  graphics(layer)
    .lineStyle(1, hex(colors.stainedGold), 0.6)
    .strokeRect(CX - w / 2 + 8, top + 8, w - 16, h - 16);
  inside.setY(top + 24);
  layer.add(inside);
}

/** 對決當事人斷線（§10.4：斷線不判負） */
function drawWaitingBack(
  layer: Layer,
  p: PlayerPublic,
  now?: () => number,
): (() => void) | undefined {
  const r = center(800, 420);
  plaque(layer, r);
  heading(layer, CX, r.y + 76, S.duelReconnect, F.name);
  face(layer, p, r.x + 230, r.y + 200, 120, colors.offline).setAlpha(0.6);
  const say = (y: number, value: string, size: number, color: string) =>
    text(layer, r.x + 330, y, value, { size, color, origin: [0, 0.5] });
  say(r.y + 178, S.phoneLost(p.nickname), F.name, colors.parchment);
  say(r.y + 228, S.duelHold, F.body, colors.goldMuted);
  text(layer, CX, r.y + 330, S.duelHoldNote, {
    size: F.body,
    color: colors.goldMuted,
    origin: [0.5, 0.5],
  });
  const since = p.offlineSince;
  if (since === undefined || !now) return undefined;
  const waited = say(r.y + 262, '', F.body, colors.focusGold);
  const update = () => void waited.setText(S.waited(clock(now() - since)));
  update();
  return update;
}

/** 房主提前結束的 10 秒倒數（§13.8）。回傳更新函式，由場景定時呼叫 */
export function drawEndCountdown(layer: Layer, endsAt: number, now: () => number): () => void {
  scrim(layer, 0.7);
  const r = center(800, 460);
  plaque(layer, r);
  heading(layer, CX, r.y + 80, S.endSoon, F.name, colors.dyingText);
  const left = text(layer, CX, r.y + 200, '', {
    size: F.pin,
    number: true,
    color: colors.focusGold,
    origin: [0.5, 0.5],
  });
  const say = (y: number, value: string, color: string) =>
    text(layer, CX, y, value, { size: F.label, color, origin: [0.5, 0.5] });
  say(r.y + 310, S.endScore, colors.parchment);
  say(r.y + 352, S.endCancel, colors.goldMuted);
  const update = () => void left.setText(String(Math.max(0, Math.ceil((endsAt - now()) / 1000))));
  update();
  return update;
}
