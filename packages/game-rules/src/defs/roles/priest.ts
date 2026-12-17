/**
 * 祭司
 * 天賦【聖域守望】不受亡魂影響（作祟、亡魂對決、亡魂道具皆無效）；經過或停在墓園、神殿時可以選擇抽 1 張小牌（不能偷看）；停在墓園不用喝
 * 技能【神罰】指定一位玩家，他下一次抽塔羅牌時，你先偷看再替他決定轉不轉
 */
import type { TileType } from '@tavern/catalog';
import { mk } from '../../frames.ts';
import { ask, defineOp, emit, opt, push, type S } from '../../kernel.ts';
import { drawTarot } from '../../ops/tarot.ts';
import type { Frame, PlayerId } from '../../state/types.ts';
import { addStatus, nick, otherTargets } from '../../util.ts';
import { pickTarget } from '../pick-target.ts';
import type { RoleDef } from '../role-def.ts';

interface PriestDrawFrame extends Frame {
  op: 'PRIEST_DRAW';
  priest: PlayerId;
}
defineOp<PriestDrawFrame>('PRIEST_DRAW', (s, f) => {
  const ans = ask(s, f, {
    responder: f.priest,
    kind: 'CHOOSE_OPTION',
    prompt: '聖域守望：要抽 1 張小牌嗎？（不能偷看）',
    options: [opt('NO', '不抽'), opt('YES', '抽 1 張小牌')],
    defaultOptionId: 'NO',
  });
  if (!ans || ans[0] !== 'YES') return;
  push(s, drawTarot('MINOR', f.priest, { noPeek: true }));
});

const vigil = (_s: S, me: PlayerId, tile: TileType): Frame[] =>
  tile === 'GRAVEYARD' || tile === 'TEMPLE'
    ? [mk<PriestDrawFrame>('PRIEST_DRAW', { priest: me })]
    : [];

export const PRIEST: RoleDef = {
  ghostImmune: true,
  noGraveyardDrink: true,
  onPassTile: vigil,
  onLand: vigil,
  skill: {
    blockReason: (s, me) => (otherTargets(s, me).length > 0 ? null : '沒有可以指定的玩家'),
    run: (s, f) => {
      const t = pickTarget(
        s,
        f,
        otherTargets(s, f.by),
        '神罰：指定一位玩家（他下次抽塔羅由你偷看並決定轉向）',
      );
      if (!t) return;
      addStatus(s, t, 'DIVINE_JUDGEMENT', { kind: 'ON_TRIGGER' }, f.by);
      emit(s, { t: 'TEXT', text: `${nick(s, t)}受到神罰`, tone: 'INFO' });
    },
  },
};
