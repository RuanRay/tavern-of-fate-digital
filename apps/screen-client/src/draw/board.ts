/** 環狀棋盤：28 格、酒館價格或擁有者、陷阱、行動者所在格與棋子（§11.3、docs/UI示意 Main）。 */
import { BOARD_INDEX, type Tile } from '@tavern/catalog';
import type { PublicGameView } from '@tavern/protocol';
import {
  BOARD_ART,
  colors,
  screenFontSize as F,
  screenLayout as L,
  screenStrings as S,
  tileArt,
} from '@tavern/ui-tokens';
import { boardArtRect, tileRect, type Rect } from '../layout.ts';
import { icon, roleColor } from './icons.ts';
import { glow, graphics, hex, panel, picture, text, type Layer } from './kit.ts';
import { drawTokens, type Moved } from './token.ts';

export const DISTRICT_COLOR: Record<string, string> = {
  CUPS_ST: colors.streetCups,
  SWORDS_ST: colors.streetSwords,
  PENTACLES_ST: colors.streetCoins,
  WANDS_ST: colors.streetWands,
};
const NAME_COLOR: Partial<Record<Tile['type'], string>> = {
  START: colors.blessText,
  TEMPLE: colors.blessText,
  MONASTERY: colors.blessText,
  GUILD: colors.blessText,
  TRIAL: colors.dangerText,
  DRUNK_ALLEY: colors.dangerText,
  GRAVEYARD: colors.dangerText,
  CASINO: colors.dangerText,
  BLACK_MARKET: colors.ink,
};

export function drawBoard(layer: Layer, g: PublicGameView, moved: Moved = new Map()): void {
  const b = L.board;
  const painted = !!picture(layer, BOARD_ART, boardArtRect);
  if (!painted)
    panel(layer, { x: b.x, y: b.y, w: b.size, h: b.size }, colors.parchment, colors.bronze, 4);

  for (const tile of BOARD_INDEX.tiles) {
    const r = tileRect(tile.id);
    // 有底圖時格框畫在底圖上，不再另外鋪色
    if (!painted) panel(layer, r, colors.parchment, colors.bronze, 2);
    picture(layer, tileArt(tile.type, tile.name), { x: r.x + 11, y: r.y + 6, w: 90, h: 75 });
    if (tile.type === 'TAVERN') drawTavern(layer, g, tile, r);
    else
      text(layer, r.x + r.w / 2, r.y + 91, tile.name, {
        // 五個字的格名縮一級才放得下
        size: tile.name.length > 4 ? F.body : F.label,
        bold: true,
        color: NAME_COLOR[tile.type] ?? colors.plainText,
        origin: [0.5, 0.5],
      });
    if (g.traps.includes(tile.id))
      text(layer, r.x + 8, r.y + 4, S.trap, { size: F.body, color: colors.dangerText });
  }

  const owner = g.players.find((p) => p.id === g.turnOwnerId);
  if (owner && !g.result) {
    const r = tileRect(owner.tileId);
    glow(layer, { x: r.x + 4, y: r.y + 4, w: r.w - 8, h: r.h - 8 });
  }
  drawTokens(layer, g, moved);
}

/** 無主的酒館寫價格（街區色），有主的寫座號與擁有者顏色 */
function drawTavern(
  layer: Layer,
  g: PublicGameView,
  tile: Extract<Tile, { type: 'TAVERN' }>,
  r: Rect,
): void {
  const ownerId = g.taverns.find((t) => t.tileId === tile.id)?.ownerId;
  const owner = g.players.find((p) => p.id === ownerId);
  const [cx, y] = [r.x + r.w / 2, r.y + 91];
  const t = text(layer, cx + 12, y, owner ? S.owner(owner.seatIndex + 1) : String(tile.price), {
    size: F.number,
    number: true,
    bold: true,
    color: owner ? colors.ink : (DISTRICT_COLOR[tile.district] ?? colors.ink),
    origin: [0.5, 0.5],
  });
  const left = cx - t.width / 2 - 6;
  if (owner)
    graphics(layer)
      .fillStyle(hex(colors.ink), 1)
      .fillCircle(left, y, 9)
      .fillStyle(hex(roleColor(owner.roleId).fill), 1)
      .fillCircle(left, y, 7);
  else
    icon(layer, 'crystal', {
      x: left - 12,
      y: y - 10,
      size: 20,
      color: DISTRICT_COLOR[tile.district] ?? colors.ink,
    });
}
