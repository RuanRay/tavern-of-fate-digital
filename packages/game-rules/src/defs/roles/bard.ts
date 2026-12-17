/**
 * 吟遊詩人
 * 天賦【勸酒歌】移動經過其他玩家時，他喝 1、你得 1 晶石賞錢（每次移動最多 1 人；每圈最多發動 2 次，用完後這圈不再發動）
 * 技能【謠言】指定一位玩家，他下一次的移動骰由你來擲（你只能對這次擲骰使用對象為「他人」或「任何人」的骰子類道具）
 */
import { drink } from '../../frames.ts';
import { emit, push } from '../../kernel.ts';
import { gainCrystals } from '../../ops/stats.ts';
import { P, addStatus, nick, otherTargets } from '../../util.ts';
import { pickTarget } from '../pick-target.ts';
import type { RoleDef } from '../role-def.ts';

export const BARD: RoleDef = {
  passPlayers: {
    available: (s, me) => P(s, me).bardSongUsesThisLap < 2,
    prompt: '勸酒歌：要讓經過的哪位玩家喝 1？（你得 1 晶石賞錢）',
    run: (s, me, target) => {
      P(s, me).bardSongUsesThisLap += 1;
      gainCrystals(s, me, 1);
      push(s, drink(target, 1, '吟遊詩人勸酒歌'));
    },
  },
  skill: {
    blockReason: (s, me) => (otherTargets(s, me).length > 0 ? null : '沒有可以指定的玩家'),
    run: (s, f) => {
      const t = pickTarget(
        s,
        f,
        otherTargets(s, f.by),
        '謠言：指定一位玩家（他下次的移動骰由你來擲）',
      );
      if (!t) return;
      addStatus(s, t, 'RUMOR', { kind: 'ON_TRIGGER' }, f.by);
      emit(s, { t: 'TEXT', text: `${nick(s, t)}被謠言纏身`, tone: 'INFO' });
    },
  },
};
