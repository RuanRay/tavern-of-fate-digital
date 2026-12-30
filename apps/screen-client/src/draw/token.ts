/** 棋子：角色頭像、角色色外框、右下座號；聖物持有者左上加皇冠（docs/UI示意 Main）。 */
import type { PlayerPublic, PublicGameView } from '@tavern/protocol';
import { avatarArt, colors, screenFontSize as F } from '@tavern/ui-tokens';
import { tileRect } from '../layout.ts';
import { avatar, icon, roleColor } from './icons.ts';
import { graphics, hex, text, type Layer } from './kit.ts';

/** 演出中移動過的棋子：格號是新位置，null 代表正在走（由演出層畫） */
export type Moved = ReadonlyMap<string, number | null>;

export function drawToken(
  layer: Layer,
  p: PlayerPublic,
  o: { x: number; y: number; size: number; active: boolean; crowded?: boolean },
): void {
  const role = roleColor(p.roleId);
  const face = avatar(layer, p.roleId ? avatarArt(p.roleId) : null, {
    ...o,
    ring: o.active ? colors.focusGold : o.crowded ? role.fill : colors.stainedGold,
    fill: role.fill,
    ...(o.active ? { glow: colors.focusGold } : {}),
  });
  if (p.isGhost) face.setAlpha(0.8);
  // 擠在同一格時座號會蓋掉臉：有頭像就只靠臉與角色色外框辨認
  if (o.crowded && p.roleId && layer.scene.textures.exists(avatarArt(p.roleId))) return;
  const [bx, by] = [o.x + o.size / 2 - 9, o.y + o.size / 2 - 9];
  graphics(layer)
    .fillStyle(hex(p.isGhost ? colors.ghost : role.fill), 1)
    .fillCircle(bx, by, 15)
    .lineStyle(2, hex(colors.stainedGold), 1)
    .strokeCircle(bx, by, 15);
  text(layer, bx, by, String(p.seatIndex + 1), {
    size: F.number,
    number: true,
    bold: true,
    color: p.isGhost ? colors.ink : role.text,
    origin: [0.5, 0.5],
  });
  if (!p.relic) return;
  const [kx, ky] = [o.x - o.size / 2 + 6, o.y - o.size / 2 + 7];
  graphics(layer)
    .fillStyle(hex(colors.ink), 1)
    .fillCircle(kx, ky, 12)
    .lineStyle(1, hex(colors.focusGold), 1)
    .strokeCircle(kx, ky, 12);
  icon(layer, 'crown', { x: kx - 8, y: ky - 8, size: 16, color: colors.focusGold });
}

/** 同格人數 → 頭像大小與圓心（相對格子左上角） */
function seats(n: number): { size: number; at: [number, number][] } {
  if (n === 1) return { size: 56, at: [[53, 43]] };
  // prettier-ignore
  if (n === 2) return { size: 46, at: [[29, 40], [80, 40]] };
  // prettier-ignore
  if (n <= 4) return { size: 48, at: [[30, 30], [82, 30], [30, 82], [82, 82]] };
  // prettier-ignore
  return { size: 36, at: [[20, 32], [56, 32], [92, 32], [20, 76], [56, 76], [92, 76]] };
}

export function drawTokens(layer: Layer, g: PublicGameView, moved: Moved): void {
  const byTile = new Map<number, PlayerPublic[]>();
  for (const p of [...g.players].sort((a, b) => a.seatIndex - b.seatIndex)) {
    const tile = moved.has(p.id) ? moved.get(p.id) : p.tileId;
    if (tile !== null && tile !== undefined) byTile.set(tile, [...(byTile.get(tile) ?? []), p]);
  }
  for (const [tileId, here] of byTile) {
    const r = tileRect(tileId);
    const { size, at } = seats(here.length);
    here.forEach((p, i) => {
      const [x, y] = at[i] ?? [0, 0];
      const active = p.id === g.turnOwnerId && !g.result;
      drawToken(layer, p, { x: r.x + x, y: r.y + y, size, active, crowded: here.length > 2 });
    });
  }
}
