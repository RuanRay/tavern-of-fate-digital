/** 大螢幕共用的繪圖小工具：文字、面板、發光框。尺寸、顏色、字型一律取自 ui-tokens。 */
import Phaser from 'phaser';
import { colors, fonts } from '@tavern/ui-tokens';
import type { Rect } from '../layout.ts';

export type Layer = Phaser.GameObjects.Container;

const hex = (c: string) => Number.parseInt(c.slice(1), 16);
export { hex };

export interface TextOpts {
  size: number;
  color?: string;
  number?: boolean;
  /** 生命／醉意／晶石／魂火的大數值（≥ 36 px） */
  stat?: boolean;
  bold?: boolean;
  origin?: [number, number];
  wrap?: number;
  align?: 'left' | 'center' | 'right';
}

/** 本次繪製的所有文字（A2 字級斷言用，fixture 模式下由端對端測試讀取） */
export interface DrawnText {
  text: string;
  size: number;
  height: number;
  kind: 'stat' | 'number' | 'text';
}
export const drawnTexts: DrawnText[] = [];
/** 本次繪製的金色發光（A3：只有行動玩家卡與行動者所在格） */
export const drawnGlows: Rect[] = [];

export function text(layer: Layer, x: number, y: number, s: string, o: TextOpts) {
  const t = layer.scene.add
    .text(x, y, s, {
      fontFamily: o.number || o.stat ? fonts.screenNumber : fonts.body,
      fontSize: `${o.size}px`,
      fontStyle: o.bold ? 'bold' : 'normal',
      color: o.color ?? colors.parchment,
      align: o.align ?? 'left',
      ...(o.wrap ? { wordWrap: { width: o.wrap, useAdvancedWrap: true } } : {}),
    })
    .setOrigin(...(o.origin ?? [0, 0]));
  layer.add(t);
  drawnTexts.push({
    text: s,
    size: o.size,
    height: t.height,
    kind: o.stat ? 'stat' : o.number ? 'number' : 'text',
  });
  return t;
}

/** 卡牌圖：等比例縮進框內。還沒載入就不畫，留著底下的色塊 */
export function picture(layer: Layer, path: string, r: Rect) {
  if (!layer.scene.textures.exists(path)) return;
  const img = layer.scene.add.image(r.x + r.w / 2, r.y + r.h / 2, path);
  img.setScale(Math.min(r.w / img.width, r.h / img.height));
  layer.add(img);
  return img;
}

export function graphics(layer: Layer) {
  const g = layer.scene.add.graphics();
  layer.add(g);
  return g;
}

export function panel(layer: Layer, r: Rect, fill: string, line?: string, lineWidth = 2) {
  const g = graphics(layer);
  g.fillStyle(hex(fill), 1).fillRect(r.x, r.y, r.w, r.h);
  if (line) g.lineStyle(lineWidth, hex(line), 1).strokeRect(r.x, r.y, r.w, r.h);
  return g;
}

/**
 * 金色發光（同一畫面只用於行動玩家卡與行動者所在格，UI 規範第 1 節）：
 * 以多層漸淡外框模擬，不用濾鏡。
 */
export function glow(layer: Layer, r: Rect) {
  drawnGlows.push(r);
  const g = graphics(layer);
  for (const [pad, alpha] of [
    [12, 0.08],
    [8, 0.14],
    [4, 0.24],
  ] as const) {
    g.lineStyle(4, hex(colors.focusGold), alpha).strokeRect(
      r.x - pad,
      r.y - pad,
      r.w + pad * 2,
      r.h + pad * 2,
    );
  }
  g.lineStyle(3, hex(colors.activeFrame), 1).strokeRect(r.x, r.y, r.w, r.h);
  return g;
}
