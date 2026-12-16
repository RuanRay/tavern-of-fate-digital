/** 演出腳本（規格書 §11.4）。伺服器把引擎事件轉成這些步驟送給大螢幕。 */
import type {
  ConstellationId,
  DieType,
  MinigameId,
  Orientation,
  RelicId,
  StatKind,
} from './enums.ts';

export type VisualAction =
  | { kind: 'TURN_START'; playerId: string }
  | { kind: 'MOON_ADVANCE'; position: number; max: number }
  | { kind: 'MOVE_TOKEN'; playerId: string; path: number[] }
  | { kind: 'PLACE_TOKEN'; playerId: string; tileId: number }
  | { kind: 'STAT_CHANGE'; playerId: string; stat: StatKind; from: number; to: number }
  | { kind: 'REVEAL_TAROT'; templateId: string; orientation: Orientation; drawerId: string }
  | { kind: 'DRAW_HIDDEN'; deck: 'MINOR' | 'MAJOR' | 'ITEM'; playerId: string; remaining: number }
  | {
      kind: 'DICE';
      rollerId: string;
      die: DieType;
      raw: number;
      final: number;
      steps: { text: string }[];
    }
  | { kind: 'FATE_FLOWING'; ms: number }
  | { kind: 'CONSTELLATION_SWITCH'; to: ConstellationId }
  | { kind: 'DUEL_BANNER'; attackerId: string; defenderId: string; minigame: MinigameId | null }
  | { kind: 'ITEM_USED'; playerId: string; templateId: string }
  | { kind: 'TAVERN_OWNER'; tileId: number; ownerId: string | null }
  | { kind: 'MARKET_REFILL' }
  | {
      kind: 'RELIC';
      relicId: RelicId;
      change: 'BOUGHT' | 'DROPPED' | 'PICKED_UP' | 'RETURNED';
      playerId?: string;
      tileId?: number;
    }
  | { kind: 'DRINK'; playerId: string; amount: number }
  | { kind: 'TOAST'; text: string; tone: 'INFO' | 'GOOD' | 'BAD' }
  | { kind: 'PLAYER_DIED' | 'PLAYER_REVIVED' | 'BLACKOUT'; playerId: string }
  | { kind: 'GAME_OVER' };
