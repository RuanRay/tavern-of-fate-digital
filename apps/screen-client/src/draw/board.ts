/** 環狀棋盤：28 格、酒館擁有者、陷阱、棋子與行動者所在格（§11.3）。素材未到前以色塊佔位。 */
import { BOARD_INDEX } from '@tavern/catalog';
import type { PublicGameView } from '@tavern/protocol';
import {
  BOARD_ART,
  colors,
  screenFontSize as F,
  screenLayout as L,
  screenStrings as S,
  tileArt,
} from '@tavern/ui-tokens';
import { innerCourt, tileRect } from '../layout.ts';
import { glow, graphics, hex, panel, picture, text, type Layer } from './kit.ts';

export const DISTRICT_COLOR: Record<string, string> = {
  CUPS_ST: colors.streetCups,
  SWORDS_ST: colors.streetSwords,
  PENTACLES_ST: colors.streetCoins,
  WANDS_ST: colors.streetWands,
};
const BLESS = new Set(['TEMPLE', 'MONASTERY', 'START']);
const DANGER = new Set(['TRIAL', 'DRUNK_ALLEY', 'GRAVEYARD']);

/** 演出中移動過的棋子：格號是新位置，null 代表正在走（由演出層畫） */
export type Moved = ReadonlyMap<string, number | null>;

export function drawBoard(layer: Layer, g: PublicGameView, moved: Moved = new Map()): void {
  const b = L.board;
  panel(layer, { x: b.x, y: b.y, w: b.size, h: b.size }, colors.parchment, colors.bronze, 4);
  const painted = drawBackground(layer);
  const seatOf = (id: string | null) => g.players.find((p) => p.id === id)?.seatIndex;

  for (const tile of BOARD_INDEX.tiles) {
    const r = tileRect(tile.id);
    // 有底圖時格框畫在底圖上，不再另外鋪色
    if (!painted) panel(layer, r, colors.parchment, colors.bronze, 2);
    picture(layer, tileArt(tile.type, tile.name), {
      x: r.x + 12,
      y: r.y + 38,
      w: r.w - 24,
      h: r.h - 44,
    });
    if (tile.type === 'TAVERN') {
      const band = { x: r.x + 2, y: r.y + 2, w: r.w - 4, h: 36 };
      panel(layer, band, DISTRICT_COLOR[tile.district] ?? colors.panel);
      text(layer, r.x + r.w / 2, band.y + 4, tile.name, {
        size: F.body,
        color: colors.white,
        origin: [0.5, 0],
      });
      const owner = seatOf(g.taverns.find((t) => t.tileId === tile.id)?.ownerId ?? null);
      if (owner !== undefined) {
        // 插圖上的字墊一塊底，才看得清楚
        if (painted)
          panel(layer, { x: r.x + 8, y: r.y + 40, w: r.w - 16, h: 36 }, colors.parchment);
        text(layer, r.x + r.w / 2, r.y + 42, S.owner(owner + 1), {
          size: F.number,
          number: true,
          color: colors.ink,
          origin: [0.5, 0],
        });
      }
    } else {
      const color = BLESS.has(tile.type)
        ? colors.blessText
        : DANGER.has(tile.type)
          ? colors.dangerText
          : colors.ink;
      text(layer, r.x + r.w / 2, r.y + 8, tile.name, { size: F.body, color, origin: [0.5, 0] });
    }
    if (g.traps.includes(tile.id))
      text(layer, r.x + 8, r.y + r.h - 32, S.trap, { size: F.body, color: colors.dangerText });
  }

  const owner = g.players.find((p) => p.id === g.turnOwnerId);
  if (owner && !g.result) glow(layer, tileRect(owner.tileId));
  drawTokens(layer, g, moved);
}

/**
 * 棋盤底圖。圖上的格圈在原圖 700 單位中佔 25～678，放大到剛好對齊 8×8 的格子；
 * 中央內庭蓋一層半透明底色，讓圖上的裝飾框不干擾黑市與月相
 */
function drawBackground(layer: Layer): boolean {
  const { x, y, size } = L.board;
  const scale = size / 653;
  const side = 700 * scale;
  const rect = { x: x - 25 * scale, y: y - 25 * scale, w: side, h: side };
  if (!picture(layer, BOARD_ART, rect)) return false;
  graphics(layer)
    .fillStyle(hex(colors.parchment), 0.82)
    .fillRect(innerCourt.x, innerCourt.y, innerCourt.w, innerCourt.h);
  return true;
}

/** 棋子：座號圓片；同格多人時排成兩列 */
function drawTokens(layer: Layer, g: PublicGameView, moved: Moved): void {
  const byTile = new Map<number, number[]>();
  for (const p of [...g.players].sort((a, b) => a.seatIndex - b.seatIndex)) {
    const tile = moved.has(p.id) ? moved.get(p.id) : p.tileId;
    if (tile !== null && tile !== undefined)
      byTile.set(tile, [...(byTile.get(tile) ?? []), p.seatIndex]);
  }
  const gr = graphics(layer);
  for (const [tileId, seats] of byTile) {
    const r = tileRect(tileId);
    seats.forEach((seat, i) => {
      const cx = r.x + 20 + (i % 3) * 40;
      const cy = r.y + r.h - 24 - Math.floor(i / 3) * 40;
      const p = g.players.find((x) => x.seatIndex === seat);
      gr.fillStyle(hex(p?.isGhost ? colors.ghost : colors.panel), 1).fillCircle(cx, cy, 19);
      gr.lineStyle(2, hex(colors.stainedGold), 1).strokeCircle(cx, cy, 19);
      text(layer, cx, cy, String(seat + 1), {
        size: F.number,
        number: true,
        bold: true,
        color: p?.isGhost ? colors.ink : colors.white,
        origin: [0.5, 0.5],
      });
    });
  }
}
