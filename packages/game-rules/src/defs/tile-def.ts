/**
 * 格子定義的格式與查詢（擴充架構 E2）。各種格子的效果寫在 defs/tiles.ts。
 * 三個時機都必須寫明；沒有效果時填 null，才看得出是「沒有」而不是「漏寫」。
 */
import type { TileType } from '@tavern/catalog';
import type { S } from '../kernel.ts';
import type { Frame, PlayerId } from '../state/types.ts';

/** 可以立即修改狀態，並回傳接著要結算的效果框 */
type TileHook = (s: S, me: PlayerId, tileId: number) => Frame[];

export interface TileDef {
  /** 活人經過 */
  onPass: TileHook | null;
  /** 活人停留 */
  onLand: TileHook | null;
  /** 亡魂停留（作祟另外處理） */
  onGhostLand: TileHook | null;
}

let table: Record<TileType, TileDef> | null = null;
export function registerTiles(defs: Record<TileType, TileDef>): void {
  table = defs;
}
export function tileDef(type: TileType): TileDef {
  if (!table) throw new Error('格子定義尚未註冊');
  return table[type];
}
