/** 玩家行動（C2S_ACTION 的 payload，規格書 §4.2、§6.2）。需要選目標等細節時，引擎會再發決策請求。 */
import { z } from 'zod';

export const PlayerActionSchema = z.discriminatedUnion('type', [
  /** 結束自由行動時段 A，開始擲骰 */
  z.object({ type: z.literal('ROLL') }),
  z.object({ type: z.literal('PLAY_MAJOR'), instanceId: z.string().max(40) }),
  z.object({ type: z.literal('USE_ITEM'), instanceId: z.string().max(40) }),
  z.object({ type: z.literal('USE_SKILL') }),
  /** 結束自由行動時段 B */
  z.object({ type: z.literal('END_TURN') }),
]);
export type PlayerAction = z.infer<typeof PlayerActionSchema>;

/** 手機顯示用：目前可做的行動（伺服器算好，手機不判斷） */
export interface AvailableActions {
  canRoll: boolean;
  canEndTurn: boolean;
  skill: { usable: boolean; reason?: string };
  majors: { instanceId: string; usable: boolean; reason?: string }[];
  items: { instanceId: string; usable: boolean; reason?: string }[];
}
