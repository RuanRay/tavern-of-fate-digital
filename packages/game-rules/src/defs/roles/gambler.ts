/**
 * 賭徒
 * 天賦【莊家眼】其他玩家的移動擲出 8 時，你得 1 晶石
 * 技能【孤注一擲】擲 D8，1～3 失去 3 晶石，4～8 得 3 晶石
 */
import { dieMax } from '../../dice-math.ts';
import { again, push } from '../../kernel.ts';
import { diceStart, type DiceResult } from '../../ops/dice.ts';
import { gainCrystals, loseCrystals } from '../../ops/stats.ts';
import type { RoleDef } from '../role-def.ts';

export const GAMBLER: RoleDef = {
  onOthersMaxRoll: (s, me) => gainCrystals(s, me, 1),
  skill: {
    blockReason: () => null,
    run: (s, f) => {
      if (f.stage === 2) {
        push(
          s,
          diceStart({
            purpose: 'CARD',
            rollers: [{ rollerId: f.by, moverId: f.by }],
            starter: f.by,
            comparison: false,
            then: again(f, { stage: 3 }),
          }),
        );
        return;
      }
      const r = ((f['results'] ?? []) as DiceResult[])[0];
      if (!r) return;
      // 改骰型時依比例換算（D8 的 1～3）
      if (r.final * 8 <= 3 * dieMax(r.die)) loseCrystals(s, f.by, 3);
      else gainCrystals(s, f.by, 3);
    },
  },
};
