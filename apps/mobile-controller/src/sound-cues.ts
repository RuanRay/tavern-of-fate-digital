/** 手機何時出聲（素材包 README §5、§6）。純函式。 */
import type { DecisionRequest, PublicView } from '@tavern/protocol';

/**
 * 白名單：只有公開、非偷看、非反應道具、非代理的決定可以有按鍵聲。
 * 旁邊的人聽得到，聲音不能透露「有人正在做私下決定」。
 */
export const audible = (d: DecisionRequest, proxy: boolean): boolean =>
  d.public && !d.peek && !proxy && d.kind !== 'REACTION_ITEM_WINDOW';

/** 換我的回合或我被指定對決。第一份投影（prev 為空）不出聲 */
export function alertCues(prev: PublicView | null, next: PublicView | null, me: string): string[] {
  if (!prev || !next?.game) return [];
  const out: string[] = [];
  if (next.game.turnOwnerId === me && prev.game?.turnOwnerId !== me) out.push('p_turn');
  if (next.game.duel?.defenderId === me && prev.game?.duel?.defenderId !== me) out.push('p_duel');
  return out;
}
