/**
 * 聖殿騎士
 * 天賦【聖光庇護】經過或停在起點、神殿時回 1 生命
 * 技能【裁罪】向任一玩家發起對決，由你選小遊戲；獲勝時再從對手拿 1 晶石
 */
import type { TileType } from '@tavern/catalog';
import { push, type S } from '../../kernel.ts';
import { canInitiateDuel, duelBegin } from '../../ops/duel.ts';
import { heal } from '../../ops/stats.ts';
import { canBeDuelTarget } from '../../ops/tiles.ts';
import type { PlayerId } from '../../state/types.ts';
import { otherTargets } from '../../util.ts';
import { pickTarget } from '../pick-target.ts';
import type { RoleDef } from '../role-def.ts';

const bless = (s: S, me: PlayerId, tile: TileType) => {
  if (tile === 'START' || tile === 'TEMPLE') heal(s, me, 1);
};
const duelTargets = (s: S, me: PlayerId) =>
  otherTargets(s, me).filter((x) => canBeDuelTarget(s, x, me, false));

export const TEMPLAR: RoleDef = {
  onStepOver: bless,
  onLand: (s, me, tile) => {
    bless(s, me, tile);
    return [];
  },
  skill: {
    blockReason: (s, me) => {
      if (!canInitiateDuel(s, me)) return '現在不能發起對決';
      return duelTargets(s, me).length > 0 ? null : '沒有可以對決的對手';
    },
    run: (s, f) => {
      const t = pickTarget(s, f, duelTargets(s, f.by), '裁罪：向任一玩家發起對決（由你選小遊戲）');
      if (!t) return;
      push(
        s,
        duelBegin({
          attacker: f.by,
          defender: t,
          mode: 'NORMAL',
          pick: { kind: 'CHOOSER', playerId: f.by },
          source: '裁罪',
          winnerStealsCrystals: 1,
        }),
      );
    },
  },
};
