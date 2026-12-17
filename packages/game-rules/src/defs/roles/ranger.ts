/**
 * 遊俠
 * 天賦【識途】每次擲完移動骰後可以選擇少走 1 格（最少走 1 格）
 * 技能【鷹眼】抽小牌時看最上面 3 張選 1 張，照原方向結算（與雙子正面同時生效時只用鷹眼）
 */
import type { RoleDef } from '../role-def.ts';

export const RANGER: RoleDef = {
  moveOption: {
    label: '識途：少走 1 格',
    available: (steps) => steps > 1,
    apply: (steps) => Math.max(1, steps - 1),
  },
  drawMinorSkill: {
    prompt: '鷹眼：要看最上面 3 張小牌選 1 張嗎？（本圈技能）',
    useLabel: '發動鷹眼',
    count: 3,
  },
  skill: {
    blockReason: () => '鷹眼在抽小牌時發動',
    run: () => undefined,
  },
};
