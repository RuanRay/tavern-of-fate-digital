/** 決策請求（規格書 §4.4）。伺服器只放合法選項；手機不自行判斷。 */
import { z } from 'zod';

export const DecisionKindSchema = z.enum([
  'TAROT_ORIENTATION',
  'CHOOSE_CARDS',
  'CHOOSE_TARGET_PLAYER',
  'CHOOSE_TARGET_TILE',
  'CHOOSE_OPTION',
  'BUY_TAVERN',
  'BLACK_MARKET_BUY',
  'PAY_TO_PASS',
  'CASINO_BET',
  'DICE_ITEM_WINDOW',
  'REACTION_ITEM_WINDOW',
  'DISCARD_TO_LIMIT',
]);
export type DecisionKind = z.infer<typeof DecisionKindSchema>;

/** 選項。卡牌類選項帶 card 讓手機顯示牌面；玩家選項帶 playerId；格子選項帶 tileId */
export interface DecisionOption {
  id: string;
  label: string;
  detail?: string;
  playerId?: string;
  tileId?: number;
  card?: {
    kind: 'MINOR' | 'MAJOR' | 'ITEM' | 'RELIC';
    templateId: string;
    orientation?: 'UPRIGHT' | 'REVERSED';
  };
  /** 高代價操作：手機要長按確認（規格書 §12.2） */
  costly?: boolean;
  /** 黑市：售價、定價（只在有折扣時）、買下後剩幾晶石、要再棄幾張道具。由伺服器填 */
  buy?: { price: number; basePrice?: number; crystalsLeft: number; discard: number };
}

export interface DecisionRequest {
  decisionId: string;
  responderPlayerId: string;
  subjectPlayerId: string;
  kind: DecisionKind;
  prompt: string;
  options: DecisionOption[];
  /** 看 M 選 N 時要選幾張；其他決策為 1 */
  pick: { min: number; max: number };
  excluded?: { id: string; reason: string }[];
  defaultOptionId: string;
  timeoutMs: number | null;
  /** 逾時代行的時刻（伺服器時鐘，毫秒）；由伺服器填入。客戶端以 S2C_SERVER_INFO.serverTime 校正時差 */
  endsAt?: number | null;
  /** 偷看：手機先顯示防窺遮罩（規格書 §12.3） */
  peek?: boolean;
  /** 公開決策：大螢幕可顯示倒數；私下決策只顯示「命運流轉中」 */
  public: boolean;
}

export const DecisionChoiceSchema = z.object({
  optionIds: z.array(z.string().max(64)).min(0).max(8),
});
export type DecisionChoice = z.infer<typeof DecisionChoiceSchema>;
