/** 主畫面的單色圖示與圓形頭像（docs/UI示意 Main、Kit）。圖示是 24×24 的向量路徑。 */
import { colors, roleColors } from '@tavern/ui-tokens';
import type { RoleId } from '@tavern/protocol';
import { drawnTexts, type Layer } from './kit.ts';
import { baked, fade, type Ctx } from './ornament.ts';

const PATHS = {
  heart:
    'M12 21s-7.5-4.6-9.3-9.2C1.4 8.4 3.6 4.5 7.3 4.5c2 0 3.5 1.1 4.7 2.7 1.2-1.6 2.7-2.7 4.7-2.7 3.7 0 5.9 3.9 4.6 7.3C19.5 16.4 12 21 12 21z',
  cup: 'M5 3h14l-1.2 7.2A5.9 5.9 0 0 1 13 15v4h3.5v2h-9v-2H11v-4a5.9 5.9 0 0 1-4.8-4.8z M7.3 5l.5 3h8.4l.5-3z',
  crystal: 'M12 2l7 7-7 13L5 9z M12 5.2L8.2 9h7.6z',
  soul: 'M12 2c1 3.5 5 5.5 5 10.5A5 5 0 0 1 12 18a5 5 0 0 1-5-5.5c0-2.5 1.5-3.8 2.4-5.4.4 1.7 1.3 2.6 2.3 3C11.3 7.7 11.2 4.8 12 2z M8 20h8v2H8z',
  house: 'M3 11L12 3l9 8h-2.5v10h-13V11z M10 21v-5h4v5z',
  item: 'M9 2h6v3l-1 1v2.2a6.5 6.5 0 1 1-4 0V6L9 5z M7.6 14h8.8a4.5 4.5 0 0 0-8.8 0z',
  major: 'M6 2h12v20H6z M12 7l1.3 3.2 3.2.3-2.4 2.2.7 3.3-2.8-1.7-2.8 1.7.7-3.3-2.4-2.2 3.2-.3z',
  crown: 'M5 8l3.5 3L12 4l3.5 7L19 8l-1.5 9h-11z M6.5 19h11v2h-11z',
} as const;
export type IconName = keyof typeof PATHS;

/** label 是圖示代表的文字：畫面上不顯示，供端對端測試讀取 */
export function icon(
  layer: Layer,
  name: IconName,
  o: { x: number; y: number; size: number; color: string; label?: string },
) {
  if (o.label) drawnTexts.push({ text: o.label, size: o.size, height: o.size, kind: 'text' });
  const r = { x: o.x, y: o.y, w: o.size, h: o.size };
  return baked(layer, `icon-${name}-${o.size}-${o.color}`, r, (c) => {
    c.scale(o.size / 24, o.size / 24);
    c.fillStyle = o.color;
    c.fill(new Path2D(PATHS[name]), 'evenodd');
  });
}

export const roleColor = (role: RoleId | null) =>
  role ? roleColors[role] : { fill: colors.bronze, text: colors.white };

function disc(c: Ctx, r: number): void {
  c.beginPath();
  c.arc(0, 0, r, 0, Math.PI * 2);
}

/** 圓形頭像，(x, y) 是圓心。圖還沒載入時以底色代替；glow 是外圈光暈的顏色 */
export function avatar(
  layer: Layer,
  path: string | null,
  o: { x: number; y: number; size: number; ring: string; fill: string; glow?: string },
) {
  const { textures } = layer.scene;
  const art = path && textures.exists(path) ? textures.get(path).getSourceImage() : null;
  const m = 14; // 陰影與光暈的空間
  const w = o.size + m * 2;
  const key = `avatar-${art ? path : o.fill}-${o.size}-${o.ring}-${o.glow ?? ''}`;
  return baked(layer, key, { x: o.x - w / 2, y: o.y - w / 2, w, h: w }, (c) => {
    c.translate(w / 2, w / 2);
    c.save();
    c.shadowColor = o.glow ?? fade(colors.stage, 0.5);
    c.shadowBlur = o.glow ? m : 10;
    if (!o.glow) [c.shadowOffsetX, c.shadowOffsetY] = [3, 6];
    disc(c, o.size / 2);
    c.fillStyle = art ? colors.panel : o.fill;
    c.fill();
    c.restore();
    if (art && !('getChildren' in art)) {
      c.save();
      disc(c, o.size / 2 - 1);
      c.clip();
      const k = o.size / Math.min(art.width, art.height);
      c.drawImage(
        art as CanvasImageSource,
        (-art.width * k) / 2,
        (-art.height * k) / 2,
        art.width * k,
        art.height * k,
      );
      c.restore();
    }
    disc(c, o.size / 2 - 1.5);
    c.strokeStyle = o.ring;
    c.lineWidth = 3;
    c.stroke();
  });
}
