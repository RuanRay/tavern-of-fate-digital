/** 大螢幕設定面板：音量格、逐項切換的按鈕。只負責畫，送什麼指令由 menu 決定。 */
import {
  colors,
  screenFontSize as F,
  screenLayout as L,
  screenStrings as S,
} from '@tavern/ui-tokens';
import type { Rect } from '../layout.ts';
import { button, trapKeys } from './button.ts';
import { graphics, hex, text, type Layer } from './kit.ts';
import { heading, pips, plaque, scrim } from './ornament.ts';

const M = S.menu;
const W = 840;
const PAD = 72;
const ROW = 88;
const CONTROL = { w: 380, h: 60 };

export interface SettingRow {
  label: string;
  value: string;
  /** 目前是第幾個選項、共有幾個 */
  at: number;
  count: number;
  onClick: () => void;
}
export interface SettingsPanel {
  volume: number;
  quieter: () => void;
  louder: () => void;
  rows: SettingRow[];
  /** 沒有房規可改時的說明 */
  note: string;
  /** 遊戲進行中才有：回首頁，進度留在存檔 */
  leave?: { label: string; onClick: () => void };
  close: () => void;
}

/** 蓋住整個畫面的面板：壓暗、擋住底下的按鈕、外框與標題 */
export function modal(layer: Layer, box: Rect, title: string): void {
  scrim(layer, 0.78);
  trapKeys();
  layer.add(layer.scene.add.zone(0, 0, L.width, L.height).setOrigin(0, 0).setInteractive());
  plaque(layer, box);
  heading(layer, L.width / 2, box.y + 84, title);
}

export function drawSettingsPanel(layer: Layer, p: SettingsPanel): void {
  const body = (p.rows.length + 1) * ROW + (p.note ? 72 : 0);
  const h = 136 + body + 152;
  const box = { x: (L.width - W) / 2, y: (L.height - h) / 2, w: W, h };
  modal(layer, box, M.settings);

  /** 一列：左邊標籤、下緣細線；回傳右邊控制項的位置 */
  const line = (i: number, label: string): Rect => {
    const y = box.y + 136 + i * ROW;
    const right = box.x + W - PAD;
    graphics(layer)
      .lineStyle(1, hex(colors.goldLine), 0.45)
      .lineBetween(box.x + PAD, y + ROW, right, y + ROW);
    text(layer, box.x + PAD, y + ROW / 2, label, {
      size: F.number,
      color: colors.stainedGold,
      origin: [0, 0.5],
    });
    return { x: right - CONTROL.w, y: y + (ROW - CONTROL.h) / 2, ...CONTROL };
  };
  drawVolume(layer, line(0, M.volume), p);
  p.rows.forEach((row, i) => {
    const r = line(i + 1, row.label);
    button(layer, r, row.value, row.onClick);
    const dots = { x: r.x + r.w - 40 - (row.count - 1) * 18, y: r.y + r.h / 2 };
    pips(layer, { ...dots, gap: 18, size: 5, count: row.count }, (n) => n === row.at);
  });
  if (p.note)
    text(layer, L.width / 2, box.y + 136 + body - 32, p.note, {
      size: F.label,
      color: colors.muted,
      origin: [0.5, 0.5],
    });
  const close = { x: L.width / 2 - 150, y: box.y + h - 120, w: 300, h: 72 };
  if (p.leave) {
    close.x = box.x + W - PAD - close.w;
    const { label, onClick } = p.leave;
    button(layer, { ...close, x: box.x + PAD, w: 360 }, label, onClick);
  }
  button(layer, close, M.close, p.close, { kind: 'gem', size: F.number });
}

/** 音量：減、十顆菱形與數值、加 */
function drawVolume(layer: Layer, r: Rect, p: SettingsPanel): void {
  const w = 72;
  button(layer, { ...r, w }, '−', p.quieter, { size: F.name, face: '－' });
  button(layer, { ...r, x: r.x + r.w - w, w }, '＋', p.louder, { size: F.name });
  const mid = r.x + r.w / 2;
  text(layer, mid, r.y + 18, String(p.volume), {
    size: F.number,
    number: true,
    color: colors.parchment,
    origin: [0.5, 0.5],
  });
  const gap = 20;
  pips(
    layer,
    { x: mid - gap * 4.5, y: r.y + 48, gap, size: 7, count: 10 },
    (n) => n < Math.round(p.volume / 10),
  );
}
