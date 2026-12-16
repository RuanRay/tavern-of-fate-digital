/** 卡表查詢與棋盤索引（規格書 §7.1：程式不得寫死格號，一律經 BoardIndex） */
import {
  BOARD,
  CONSTELLATIONS,
  ITEMS,
  MAJOR_TAROT,
  MINIGAMES,
  MINOR_TAROT,
  RELICS,
  ROLES,
} from './data.ts';
import type {
  Constellation,
  ConstellationId,
  Item,
  ItemRarity,
  MajorTarot,
  MinorTarot,
  Relic,
  RelicId,
  Role,
  RoleId,
  StreetDistrict,
  Tile,
  TileType,
} from './schema.ts';

function index<T, K extends string>(rows: T[], key: (r: T) => K): Record<K, T> {
  const out = {} as Record<K, T>;
  for (const r of rows) {
    const k = key(r);
    if (k in out) throw new Error(`卡表 ID 重複：${k}`);
    out[k] = r;
  }
  return out;
}

export const ROLE_BY_ID: Record<RoleId, Role> = index(ROLES, (r) => r.id);
export const CONSTELLATION_BY_ID: Record<ConstellationId, Constellation> = index(
  CONSTELLATIONS,
  (c) => c.id,
);
export const RELIC_BY_ID: Record<RelicId, Relic> = index(RELICS, (r) => r.id);
export const ITEM_BY_ID: Record<string, Item> = index(ITEMS, (i) => i.templateId);
export const MINOR_BY_ID: Record<string, MinorTarot> = index(MINOR_TAROT, (t) => t.templateId);
export const MAJOR_BY_ID: Record<string, MajorTarot> = index(MAJOR_TAROT, (t) => t.templateId);
export const MINIGAME_BY_ID = index(MINIGAMES, (m) => String(m.id));

export const ITEM_PRICE: Record<ItemRarity, number> = { COMMON: 3, RARE: 5, EPIC: 7, LEGENDARY: 9 };

export function tarotTemplate(templateId: string): MinorTarot | MajorTarot {
  const t = MINOR_BY_ID[templateId] ?? MAJOR_BY_ID[templateId];
  if (!t) throw new Error(`找不到塔羅牌：${templateId}`);
  return t;
}
export function itemTemplate(templateId: string): Item {
  const t = ITEM_BY_ID[templateId];
  if (!t) throw new Error(`找不到道具：${templateId}`);
  return t;
}

/** 聖物售價：6 人局各減 3；計分面值固定為基本售價 +2（設計文件「經濟與黑市」） */
export function relicPrice(id: RelicId, playerCount: number): number {
  return RELIC_BY_ID[id].price - (playerCount >= 6 ? 3 : 0);
}

export interface BoardIndex {
  size: number;
  tiles: Tile[];
  start: number;
  temple: number;
  blackMarket: number;
  casino: number;
  of: (type: TileType) => number[];
  taverns: Extract<Tile, { type: 'TAVERN' }>[];
  districtTaverns: (d: StreetDistrict) => number[];
  tile: (id: number) => Tile;
}

function buildBoardIndex(): BoardIndex {
  const tiles = [...BOARD.tiles].sort((a, b) => a.id - b.id);
  tiles.forEach((t, i) => {
    if (t.id !== i) throw new Error(`棋盤格號不連續：${t.id}`);
  });
  const of = (type: TileType) => tiles.filter((t) => t.type === type).map((t) => t.id);
  const only = (type: TileType) => {
    const ids = of(type);
    if (ids.length !== 1 || ids[0] === undefined) throw new Error(`棋盤應恰有一格 ${type}`);
    return ids[0];
  };
  const taverns = tiles.filter((t): t is Extract<Tile, { type: 'TAVERN' }> => t.type === 'TAVERN');
  return {
    size: tiles.length,
    tiles,
    start: only('START'),
    temple: only('TEMPLE'),
    blackMarket: only('BLACK_MARKET'),
    casino: only('CASINO'),
    of,
    taverns,
    districtTaverns: (d) => taverns.filter((t) => t.district === d).map((t) => t.id),
    tile: (id) => {
      const t = tiles[id];
      if (!t) throw new Error(`沒有第 ${id} 格`);
      return t;
    },
  };
}
export const BOARD_INDEX: BoardIndex = buildBoardIndex();
