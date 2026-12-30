/** 大螢幕的滑鼠按鈕：Phaser 畫面上唯一可點的元件。三個順位見 UI 規範第 8 節 */
import { colors, screenFontSize as F } from '@tavern/ui-tokens';
import type { Rect } from '../layout.ts';
import { graphics, hex, text, type Layer } from './kit.ts';
import { baked, dot, fade, gold, trace, type Ctx } from './ornament.ts';

/** 本次繪製的按鈕（端對端測試依此點擊；Phaser 畫在 canvas 上，查不到元素） */
export const drawnButtons: (Rect & { label: string })[] = [];

/**
 * gem：寶石形主按鈕，每畫面只一顆；blocked：條件還沒到的主按鈕（仍可按，由伺服器說明原因）；
 * line：六角細線框的次要按鈕；text：標題選單的文字鈕；gear：只有齒輪的小按鈕
 */
export type ButtonKind = 'gem' | 'blocked' | 'line' | 'text' | 'gear';
/** 可用鍵盤選的按鈕，順序和畫的順序相同 */
const keys: { press: () => void; show: (on: boolean) => void }[] = [];
/** 目前選到第幾個；-1 是還沒用過鍵盤 */
let at = -1;
let shown = 0;

/** 重畫前清空 */
export function resetButtons(): void {
  drawnButtons.length = 0;
  keys.length = 0;
}
/** 面板蓋上來：鍵盤只選得到之後畫的按鈕 */
export const trapKeys = () => void (keys.length = 0);
/** 畫完後亮起原本選到的那顆；按鈕數量變了代表換了畫面，選取歸零 */
export function restoreFocus(): void {
  if (keys.length !== shown) at = -1;
  shown = keys.length;
  keys[at]?.show(true);
}
/** ↑↓ 移動、Enter 按下。大螢幕是 canvas，瀏覽器的 Tab 順序用不上 */
export function pressKey(key: string): void {
  const step = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0;
  if (key === 'Enter') keys[at]?.press();
  if (!step || keys.length === 0) return;
  keys[at]?.show(false);
  at = at < 0 && step < 0 ? keys.length - 1 : (at + step + keys.length) % keys.length;
  keys[at]?.show(true);
}

interface ButtonOpts {
  kind?: ButtonKind;
  size?: number;
  /** 顯示的字與按鈕名稱不同時（減號字形太短，改畫全形） */
  face?: string;
  /** 主按鈕第二行的小字 */
  sub?: string;
  /** 文字鈕固定亮著（等待第二次確認） */
  lit?: boolean;
}

/** 陰影留白 */
const M = 24;

/** 拉長的六角形，inset 為往內縮的距離 */
function hexagon(c: Ctx, w: number, h: number, inset: number): void {
  const bevel = Math.min(33, h * 0.34);
  const [l, t, r, b] = [M + inset, M + inset, M + w - inset, M + h - inset];
  const mid = M + h / 2;
  trace(c, [
    [l + bevel, t],
    [r - bevel, t],
    [r, mid],
    [r - bevel, b],
    [l + bevel, b],
    [l, mid],
  ]);
}

function paintGem(c: Ctx, w: number, h: number, lit: boolean, blocked: boolean): void {
  hexagon(c, w, h, 0);
  c.save();
  c.shadowColor = fade(colors.stage, 0.8);
  c.shadowBlur = 14;
  c.shadowOffsetX = 3;
  c.shadowOffsetY = 6;
  c.fillStyle = blocked ? colors.goldLine : gold(c, M, M, w, h);
  c.fill();
  c.restore();
  const face = c.createLinearGradient(0, M, 0, M + h);
  if (blocked) {
    face.addColorStop(0, colors.panel);
    face.addColorStop(1, colors.panelDeep);
  } else {
    face.addColorStop(0, colors.goldLight);
    face.addColorStop(0.55, lit ? colors.focusGold : colors.activeFrame);
    face.addColorStop(1, lit ? colors.stainedGold : colors.bronze);
  }
  hexagon(c, w, h, blocked ? 2 : 3);
  c.fillStyle = face;
  c.fill();
  // 上半部的反光
  c.save();
  c.clip();
  const shine = c.createLinearGradient(0, M, 0, M + h * 0.46);
  shine.addColorStop(0, fade(colors.white, blocked ? 0.08 : 0.45));
  shine.addColorStop(1, fade(colors.white, 0));
  c.fillStyle = shine;
  c.fillRect(M, M, w, h * 0.46);
  c.restore();
}

function paintLine(c: Ctx, w: number, h: number, lit: boolean): void {
  hexagon(c, w, h, 1.5);
  c.fillStyle = fade(lit ? colors.panel : colors.panelDeep, 0.94);
  c.fill();
  c.strokeStyle = lit ? colors.focusGold : gold(c, M, M, w, h);
  c.lineWidth = 2;
  c.stroke();
}

function paintGear(c: Ctx, w: number, h: number, lit: boolean): void {
  c.translate(M + w / 2, M + h / 2);
  c.fillStyle = lit ? colors.focusGold : colors.stainedGold;
  const r = Math.min(w, h) * 0.3;
  for (let i = 0; i < 8; i++) {
    c.rotate(Math.PI / 4);
    c.fillRect(-r * 0.22, -r * 1.35, r * 0.44, r * 0.6);
  }
  c.beginPath();
  c.arc(0, 0, r, 0, Math.PI * 2);
  c.arc(0, 0, r * 0.42, 0, Math.PI * 2, true);
  c.fill();
}

const PAINT = {
  gem: (c: Ctx, w: number, h: number, lit: boolean) => paintGem(c, w, h, lit, false),
  blocked: (c: Ctx, w: number, h: number, lit: boolean) => paintGem(c, w, h, lit, true),
  line: paintLine,
  gear: paintGear,
};
const INK = {
  gem: colors.ink,
  blocked: colors.muted,
  line: colors.focusGold,
} as const;

/** 寶石、細線框與齒輪：底圖有平時、滑鼠移上兩張。回傳切換函式 */
function shaped(layer: Layer, r: Rect, label: string, kind: keyof typeof PAINT, o: ButtonOpts) {
  const box = { x: r.x - M, y: r.y - M, w: r.w + M * 2, h: r.h + M * 2 };
  const image = (lit: boolean) =>
    baked(layer, `ui-${kind}-${r.w}x${r.h}-${lit}`, box, (c) => PAINT[kind](c, r.w, r.h, lit));
  image(false);
  const hover = image(true).setVisible(false);
  if (kind !== 'gear') {
    const [cx, cy] = [r.x + r.w / 2, r.y + r.h / 2];
    const center = {
      color: INK[kind],
      bold: kind !== 'line',
      origin: [0.5, 0.5] as [number, number],
    };
    text(layer, cx, cy - (o.sub ? 14 : 0), o.face ?? label, { ...center, size: o.size ?? F.label });
    if (o.sub) text(layer, cx, cy + 25, o.sub, { ...center, size: F.body });
  }
  return (on: boolean) => void hover.setVisible(on);
}

/** 只有底、不能按的六角小牌 */
export const tag = (layer: Layer, r: Rect) =>
  baked(
    layer,
    `ui-line-${r.w}x${r.h}-false`,
    { x: r.x - M, y: r.y - M, w: r.w + M * 2, h: r.h + M * 2 },
    (c) => paintLine(c, r.w, r.h, false),
  );

/** 標題選單的文字鈕：◆—— 文字，滑鼠移上時線變長、字轉亮金 */
function entry(layer: Layer, r: Rect, label: string, o: ButtonOpts) {
  const line = graphics(layer);
  const cy = r.y + r.h / 2;
  const [idle, over] = [colors.stainedGold, colors.focusGold].map((fill) =>
    dot(layer, r.x + 6, cy, 6, { fill, diamond: true }),
  );
  const t = text(layer, r.x, cy, label, { size: o.size ?? F.name, origin: [0, 0.5] });
  const show = (on: boolean) => {
    const dash = on ? 44 : 26;
    idle?.setVisible(!on);
    over?.setVisible(on);
    line
      .clear()
      .fillStyle(hex(on ? colors.focusGold : colors.stainedGold), 1)
      .fillRect(r.x + 28, cy - 1, dash, 2);
    t.setX(r.x + 28 + dash + 18).setColor(on ? colors.focusGold : colors.parchment);
  };
  show(o.lit ?? false);
  return (on: boolean) => show(on || (o.lit ?? false));
}

export function button(
  layer: Layer,
  r: Rect,
  label: string,
  onClick: () => void,
  o: ButtonOpts = {},
): void {
  const kind = o.kind ?? 'line';
  const highlight = kind === 'text' ? entry(layer, r, label, o) : shaped(layer, r, label, kind, o);
  const zone = layer.scene.add.zone(r.x, r.y, r.w, r.h).setOrigin(0, 0);
  zone
    .setInteractive({ useHandCursor: true })
    .on('pointerdown', onClick)
    .on('pointerover', () => highlight(true))
    .on('pointerout', () => highlight(false));
  layer.add(zone);
  drawnButtons.push({ ...r, label });
  keys.push({ press: onClick, show: highlight });
}
