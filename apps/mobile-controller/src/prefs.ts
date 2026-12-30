/** 道具偏好可以選哪些（規格書 §6.3、§6.7） */
import type { ItemTiming } from '@tavern/catalog';
import type { ReactionPref } from '@tavern/protocol';
import { send } from './connection.ts';

/** 這幾張要挑時機：引擎把「自動使用」當成詢問，所以不提供 */
const NO_AUTO = ['ITEM_07_AMULET_DIE', 'ITEM_21_SMOKE_BOMB', 'ITEM_31_GUARDIAN_RUNE'];

/** 骰子道具要看點數才知道值不值得用，沒有自動使用 */
export const prefChoices = (templateId: string, timing: ItemTiming): ReactionPref[] =>
  timing === 'REACTION' && !NO_AUTO.includes(templateId)
    ? ['AUTO_USE', 'NEVER', 'ASK']
    : ['NEVER', 'ASK'];

export const setPref = (templateId: string, pref: ReactionPref) =>
  send('C2S_SET_REACTION_PREFS', { prefs: { [templateId]: pref } });
