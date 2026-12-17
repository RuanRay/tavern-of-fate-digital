/** 主動使用道具的流程：能不能用、棄牌、結算。各道具的條件與效果在 defs/items.ts */
import { itemTemplate } from '@tavern/catalog';
import { defineOp, emit, push, type S } from '../kernel.ts';
import { discardItem, tplOf } from '../cards-zone.ts';
import { ACTIVE_ITEMS } from '../defs/items.ts';
import { mk, type UseItemFrame } from '../frames.ts';
import type { PlayerId } from '../state/types.ts';
import { P, nick } from '../util.ts';
import { virgoDrinkFrame } from './stats.ts';

/** 代替擲骰的道具（只能在擲骰前的自由行動時段使用） */
export const isInsteadOfRoll = (templateId: string) =>
  ACTIVE_ITEMS[templateId]?.insteadOfRoll === true;

/** 這張道具現在能不能主動使用；不能時回傳原因 */
export function itemUsableReason(
  s: S,
  pid: PlayerId,
  templateId: string,
  window: 'A' | 'B',
): string | null {
  const def = ACTIVE_ITEMS[templateId];
  if (P(s, pid).isGhost) {
    if (def?.ghost) return def.ghost(s, pid, window);
    return itemTemplate(templateId).category === 'GHOST'
      ? '這張道具不能主動使用'
      : '亡魂只能使用亡魂道具';
  }
  return def?.living ? def.living(s, pid, window) : '這張道具不能主動使用';
}

/** 使用道具：先棄牌、公開使用事件，再結算效果；處女負面在效果之後喝 1 */
export function useItem(s: S, pid: PlayerId, instanceId: string): void {
  const templateId = tplOf(s, instanceId);
  discardItem(s, instanceId);
  emit(s, { t: 'ITEM_USED', playerId: pid, templateId });
  emit(s, {
    t: 'TEXT',
    text: `${nick(s, pid)}使用「${itemTemplate(templateId).name}」`,
    tone: 'INFO',
    card: { kind: 'ITEM', templateId },
  });
  const v = virgoDrinkFrame(s, pid);
  push(s, mk<UseItemFrame>('ITEM_EFFECT', { by: pid, templateId, stage: 0 }), ...(v ? [v] : []));
}

defineOp<UseItemFrame>('ITEM_EFFECT', (s, f) => {
  push(s, ...(ACTIVE_ITEMS[f.templateId]?.run(s, f, f.by) ?? []));
});
