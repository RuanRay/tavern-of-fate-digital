/** 改骰型時的點數換算（設計文件「道具使用細則」、規格書 §9.5） */
import type { DieType } from '@tavern/protocol';
import { DIE_SIDES } from './rng.ts';

export const dieMax = (d: DieType) => DIE_SIDES[d];
/** 「擲出 8」＝該骰最大值 */
export const isMax = (raw: number, d: DieType) => raw === dieMax(d);
/** 「擲出 7 或 8」＝該骰最大的兩面 */
export const isTop2 = (raw: number, d: DieType) => raw >= dieMax(d) - 1;
/** 「擲出 4 或 5」＝該骰正中間的兩面（D4 為 2、3；D8 為 4、5；D12 為 6、7） */
export const isMid2 = (raw: number, d: DieType) =>
  raw === dieMax(d) / 2 || raw === dieMax(d) / 2 + 1;
/** 翻轉：該骰最大值 +1 − x */
export const flip = (x: number, d: DieType) => dieMax(d) + 1 - x;
