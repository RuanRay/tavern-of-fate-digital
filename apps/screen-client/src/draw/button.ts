/** 大螢幕的滑鼠按鈕：Phaser 畫面上唯一可點的元件 */
import { colors, screenFontSize as F } from '@tavern/ui-tokens';
import type { Rect } from '../layout.ts';
import { panel, text, type Layer } from './kit.ts';

/** 本次繪製的按鈕（端對端測試依此點擊；Phaser 畫在 canvas 上，查不到元素） */
export const drawnButtons: (Rect & { label: string })[] = [];

export function button(layer: Layer, r: Rect, label: string, onClick: () => void, primary = false) {
  const g = panel(
    layer,
    r,
    primary ? colors.panel : colors.stage,
    primary ? colors.focusGold : colors.bronze,
    primary ? 3 : 2,
  );
  g.setAlpha(0.96);
  text(layer, r.x + r.w / 2, r.y + r.h / 2, label, {
    size: F.label,
    color: primary ? colors.focusGold : colors.parchment,
    origin: [0.5, 0.5],
  });
  const zone = layer.scene.add.zone(r.x, r.y, r.w, r.h).setOrigin(0, 0);
  zone.setInteractive({ useHandCursor: true }).on('pointerdown', onClick);
  layer.add(zone);
  drawnButtons.push({ ...r, label });
}
