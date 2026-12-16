/**
 * 跨模組使用的效果框型別與建構函式。效果框只是資料；實作在 ops/ 各模組以 defineOp 註冊。
 * 放在這裡是為了讓模組之間不必互相 import 實作（避免循環依賴）。
 */
import type { Frame, PlayerId } from './state/types.ts';

export function mk<F extends Frame>(op: F['op'], args: Omit<F, 'op'>): F {
  return { ...args, op } as F;
}

export interface LandFrame extends Frame {
  op: 'LAND';
  mover: PlayerId;
  tile: number;
  how: 'STEP' | 'PLACE';
  step: number;
}
export interface PassTileFrame extends Frame {
  op: 'PASS_TILE';
  mover: PlayerId;
  tile: number;
}
export interface PassPlayersFrame extends Frame {
  op: 'PASS_PLAYERS';
  mover: PlayerId;
  players: PlayerId[];
}
export interface DrawTarotFrame extends Frame {
  op: 'DRAW_TAROT';
  deck: 'MINOR' | 'MAJOR';
  /** 抽牌者（卡面上的「你」） */
  drawer: PlayerId;
  /** 做選擇的人（斷片時為下家） */
  chooser: PlayerId;
  /** 祭司天賦：不能偷看 */
  noPeek?: boolean;
  stage: number;
  /** 已抽出、正在決定的牌 */
  cards?: string[];
  /** 是否已決定要用鷹眼 */
  hawkeye?: boolean;
  /** 聖杯七：抽幾張、要不要翻開 */
  count?: number;
  reveal?: boolean;
  /** 已選好的牌照原方向結算（鷹眼、雙子、聖杯七逆位） */
  fixed?: boolean;
}
export interface CardEffectFrame extends Frame {
  op: 'CARD_EFFECT';
  /** 塔羅實例 ID（結算後放入棄牌堆） */
  instanceId: string;
  by: PlayerId;
  chooser: PlayerId;
  stage: number;
  /** 效果內部的暫存（例如已選的目標） */
  mem?: Record<string, string | number | boolean | string[]>;
}
export interface DuelBeginFrame extends Frame {
  op: 'DUEL_BEGIN';
  attacker: PlayerId;
  defender: PlayerId;
  mode: 'NORMAL' | 'HONOR' | 'POWER' | 'GHOST';
  pick:
    | { kind: 'ROLL' }
    | { kind: 'CHOOSER'; playerId: PlayerId }
    | { kind: 'ROLL_TWO'; playerId: PlayerId };
  source: string;
  loserExtraHp?: number;
  loserExtraHpIfAttackerLoses?: number;
  winnerStealsCrystals?: number;
  winnerTakesFromLoser?: number;
  attackerDrinksAlways?: number;
}
export interface FindOpponentFrame extends Frame {
  op: 'FIND_OPPONENT';
  attacker: PlayerId;
  /** TRIAL：試煉之地；NEAREST：最近的玩家（牡羊負面、寶劍騎士逆位）；GHOST：亡魂對決 */
  rule: 'TRIAL' | 'NEAREST' | 'GHOST';
  source: string;
  loserExtraHpIfAttackerLoses?: number;
}
export interface UseItemFrame extends Frame {
  op: 'ITEM_EFFECT';
  by: PlayerId;
  templateId: string;
  stage: number;
  mem?: Record<string, string | number | boolean | string[]>;
}
export interface SkillFrame extends Frame {
  op: 'SKILL_EFFECT';
  by: PlayerId;
  stage: number;
  mem?: Record<string, string | number | boolean | string[]>;
}
export interface TurnFrame extends Frame {
  op: 'TURN';
  step:
    | 'BEGIN'
    | 'FREE_A'
    | 'GHOST_FREE'
    | 'ROLL'
    | 'AFTER_MOVE'
    | 'FREE_B'
    | 'ACTION_END'
    | 'TURN_END'
    | 'CONSTELLATION'
    | 'NEXT';
  playerId: PlayerId;
  /** 斷片：目前檢查到第幾位 */
  idx?: number;
}
export interface MoveRollFrame extends Frame {
  op: 'MOVE_ROLL';
  mover: PlayerId;
  stage: number;
  /** 立即再行動一次：不推進月相，算 1 次連鎖 */
  extra?: boolean;
}
export interface GainItemFrame extends Frame {
  op: 'GAIN_ITEM';
  to: PlayerId;
  /** 道具實例；未指定時從道具牌庫頂取 */
  itemId?: string;
  /** 來源說明 */
  reason: string;
}
export interface DiscardToLimitFrame extends Frame {
  op: 'DISCARD_TO_LIMIT';
  playerId: PlayerId;
}
export interface MarketBuyFrame extends Frame {
  op: 'MARKET_BUY';
  buyer: PlayerId;
  /** STAY：停留，道具便宜 2；PASS：經過，付原價（聖物 +2）；FREE_*：卡牌免費拿 */
  mode: 'STAY' | 'PASS' | 'FREE_COMMON_RARE' | 'FREE_COMMON';
}
export interface BuyTavernFrame extends Frame {
  op: 'BUY_TAVERN';
  buyer: PlayerId;
  tile: number;
  /** 錢幣十正位等：用折扣價（−2） */
  discount: number;
  /** 不能拒絕（錢幣國王正位買別人的） */
  forced?: boolean;
}
export interface CasinoFrame extends Frame {
  op: 'CASINO';
  host: PlayerId;
  stage: number;
  bet?: number;
  idx?: number;
  joiners?: PlayerId[];
}
export interface DrinkFrameLite extends Frame {
  op: 'DRINK';
  target: PlayerId;
  amount: number;
  noChain: boolean;
  reason: string;
}
export interface DamageFrameLite extends Frame {
  op: 'DAMAGE';
  target: PlayerId;
  amount: number;
  by: PlayerId | null;
  minHp?: number;
  reason: string;
}
export const drink = (target: PlayerId, amount: number, reason: string, noChain = false) =>
  mk<DrinkFrameLite>('DRINK', { target, amount, noChain, reason });
export const damage = (
  target: PlayerId,
  amount: number,
  by: PlayerId | null,
  reason: string,
  minHp?: number,
) =>
  mk<DamageFrameLite>('DAMAGE', {
    target,
    amount,
    by,
    reason,
    ...(minHp !== undefined ? { minHp } : {}),
  });
