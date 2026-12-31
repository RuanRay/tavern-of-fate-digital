/** 星座牌：完整的卡背，星座名直排寫在正中央 */
import { colors, CONSTELLATION_BACK } from '@tavern/ui-tokens';
import type { Rect } from '../layout.ts';
import { text, type Layer } from './kit.ts';
import { baked, fade } from './ornament.ts';

/** 卡背原圖四周有黑邊，這是牌框在 512×849 原圖裡的範圍 */
const FACE = { x: 38, y: 126, w: 436, h: 598 };

export function drawConstellationCard(layer: Layer, r: Rect, name: string): void {
  const { textures } = layer.scene;
  const art = textures.exists(CONSTELLATION_BACK)
    ? (textures.get(CONSTELLATION_BACK).getSourceImage() as CanvasImageSource)
    : null;
  const size = Math.round(r.w * 0.36);
  baked(layer, `hud-star-${r.w}x${r.h}-${art !== null}`, r, (c) => {
    c.fillStyle = colors.cardBottom;
    c.fillRect(0, 0, r.w, r.h);
    if (!art) return;
    c.imageSmoothingQuality = 'high';
    c.drawImage(art, FACE.x, FACE.y, FACE.w, FACE.h, 0, 0, r.w, r.h);
    // 只壓暗字的後面，四周的牌框照原樣
    c.shadowColor = colors.stage;
    c.shadowBlur = size * 0.4;
    c.fillStyle = fade(colors.stage, 0.85);
    const [w, h] = [size * 1.25, size * 2.6];
    c.beginPath();
    c.roundRect((r.w - w) / 2, (r.h - h) / 2, w, h, size * 0.3);
    c.fill();
  });
  text(layer, r.x + r.w / 2, r.y + r.h / 2, [...name].join('\n'), {
    size,
    bold: true,
    color: colors.focusGold,
    origin: [0.5, 0.5],
    align: 'center',
  }).setStroke(colors.stage, 4);
}
