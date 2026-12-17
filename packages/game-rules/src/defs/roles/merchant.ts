/**
 * 商人
 * 天賦【生意經】停在任何酒館時得 1 晶石
 * 技能【收租】從銀行領「擁有的酒館數 × 2」晶石
 */
import { gainCrystals } from '../../ops/stats.ts';
import { tavernsOf } from '../../util.ts';
import type { RoleDef } from '../role-def.ts';

export const MERCHANT: RoleDef = {
  onLandTavern: (s, me) => gainCrystals(s, me, 1),
  skill: {
    blockReason: () => null,
    run: (s, f) => gainCrystals(s, f.by, tavernsOf(s, f.by).length * 2),
  },
};
