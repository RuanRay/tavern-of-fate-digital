/** 環狀棋盤：28 格、酒館擁有者、陷阱、棋子與行動者所在格（§11.3）。素材未到前以色塊佔位。 */
import { BOARD_INDEX } from '@tavern/catalog';
import type { PublicGameView } from '@tavern/protocol';
import {
  colors,
  screenFontSize as F,
  screenLayout as L,
  screenStrings as S,
} from '@tavern/ui-tokens';
import { tileRect } from '../layout.ts';
import { glow, graphics, hex, panel, text, type Layer } from './kit.ts';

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
  const seatOf = (id: string | null) => g.players.find((p) => p.id === id)?.seatIndex;

  for (const tile of BOARD_INDEX.tiles) {
    const r = tileRect(tile.id);
    panel(layer, r, colors.parchment, colors.bronze, 2);
    if (tile.type === 'TAVERN') {
      const band = { x: r.x + 2, y: r.y + 2, w: r.w - 4, h: 36 };
      panel(layer, band, DISTRICT_COLOR[tile.district] ?? colors.panel);
      text(layer, r.x + r.w / 2, band.y + 4, tile.name, {
        size: F.body,
        color: colors.white,
        origin: [0.5, 0],
      });
      const owner = seatOf(g.taverns.find((t) => t.tileId === tile.id)?.ownerId ?? null);
      if (owner !== undefined)
        text(layer, r.x + r.w / 2, r.y + 42, S.owner(owner + 1), {
          size: F.number,
          number: true,
          color: colors.ink,
          origin: [0.5, 0],
        });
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
