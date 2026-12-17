/**
 * 角色定義的格式與查詢（擴充架構 E2）。一個角色的天賦與技能都寫在 defs/roles/<角色>.ts。
 * 流程程式（ops/）在固定時機（掛點）查詢定義，不直接判斷是哪個角色。
 * 定義由 defs/roles/index.ts 註冊：ops 只依賴本檔，避免循環依賴。
 * 掛點只為現有規則而設；新角色需要新的時機時才增加。
 */
import type { RoleId } from '@tavern/protocol';
import type { TileType } from '@tavern/catalog';
import type { S } from '../kernel.ts';
import type { SkillFrame } from '../frames.ts';
import type { Frame, PlayerId } from '../state/types.ts';
import { P } from '../util.ts';

export interface RoleDef {
  /** 主動技能（每圈一次，經過或停在起點重置） */
  skill: {
    /** 現在不能發動的原因；可以發動時為 null（亡魂與本圈已使用由 ops/skills.ts 先判斷） */
    blockReason: (s: S, me: PlayerId) => string | null;
    /** 結算技能；f.stage 從 2 開始（0、1 是宣告與沉默符咒） */
    run: (s: S, f: SkillFrame) => void;
  };
  /** 抽小牌時改為看多張選 1 張的技能（使用後本圈技能視為已用） */
  drawMinorSkill?: { prompt: string; useLabel: string; count: number };
  /** 逐格移動途中經過某格，立即結算（不觸發格子效果的移動也算） */
  onStepOver?: (s: S, me: PlayerId, tile: TileType) => void;
  /** 經過某格：在該格的經過效果之後結算 */
  onPassTile?: (s: S, me: PlayerId, tile: TileType) => Frame[];
  /** 停在某格：在該格的停留效果之後結算 */
  onLand?: (s: S, me: PlayerId, tile: TileType) => Frame[];
  /** 停在任何酒館：在買酒館、喝酒與租金之前結算 */
  onLandTavern?: (s: S, me: PlayerId) => void;
  /** 經過其他活人後，可以選一位發動 */
  passPlayers?: {
    available: (s: S, me: PlayerId) => boolean;
    prompt: string;
    run: (s: S, me: PlayerId, target: PlayerId) => void;
  };
  /** 其他玩家的移動骰擲出最大值 */
  onOthersMaxRoll?: (s: S, me: PlayerId) => void;
  /** 擲完移動骰後可以選擇調整步數 */
  moveOption?: {
    label: string;
    available: (steps: number) => boolean;
    apply: (steps: number) => number;
  };
  /** 不受亡魂影響：作祟、亡魂對決、亡魂道具 */
  ghostImmune?: true;
  /** 停在墓園不用喝 */
  noGraveyardDrink?: true;
}

let table: Record<RoleId, RoleDef> | null = null;
export function registerRoles(defs: Record<RoleId, RoleDef>): void {
  table = defs;
}
export function roleDef(id: RoleId): RoleDef {
  if (!table) throw new Error('角色定義尚未註冊');
  return table[id];
}
export const roleOf = (s: S, id: PlayerId): RoleDef => roleDef(P(s, id).roleId);
