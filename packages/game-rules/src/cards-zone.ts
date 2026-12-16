/** 卡牌移動（區域與牌庫陣列一起改，維持 INV-01） */
import { itemTemplate } from '@tavern/catalog';
import type { ReactionPref, RelicId } from '@tavern/protocol';
import { emit, EngineError, type S } from './kernel.ts';
import { shuffle, randInt } from './rng.ts';
import type { CardZone, PlayerId } from './state/types.ts';
import { itemsOf } from './util.ts';

const DECK_KEY = {
  MINOR_DECK: 'minor',
  MINOR_DISCARD: 'minorDiscard',
  MAJOR_DECK: 'major',
  MAJOR_DISCARD: 'majorDiscard',
  ITEM_DECK: 'item',
  ITEM_DISCARD: 'itemDiscard',
  BLACK_MARKET: 'blackMarket',
} as const;

/** 把一張牌移到新區域。牌庫類區域：top=true 放到頂（陣列尾端為頂），否則放底 */
export function moveCard(s: S, id: string, to: CardZone, opts: { top?: boolean } = {}): void {
  const from = s.zones[id];
  if (!from) throw new EngineError(`找不到牌 ${id}`);
  const fk = DECK_KEY[from.zone as keyof typeof DECK_KEY];
  if (fk) s.decks[fk] = s.decks[fk].filter((x) => x !== id);
  const tk = DECK_KEY[to.zone as keyof typeof DECK_KEY];
  if (tk) {
    if (opts.top === false) s.decks[tk].unshift(id);
    else s.decks[tk].push(id);
  }
  s.zones[id] = to;
}

export const isRelicId = (id: string): id is RelicId =>
  id === 'POPE_TWIN_KEYS' || id === 'MORNINGSTAR_CHALICE' || id === 'STARSHARD_CROWN';

/** 塔羅牌庫空了：棄牌堆洗成新牌庫，正逆位重新隨機（規格書 §5.4） */
export function drawTarotId(s: S, deck: 'MINOR' | 'MAJOR'): string | null {
  const key = deck === 'MINOR' ? 'minor' : 'major';
  const dkey = deck === 'MINOR' ? 'minorDiscard' : 'majorDiscard';
  if (s.decks[key].length === 0) {
    const pile = shuffle(s, s.decks[dkey]);
    s.decks[dkey] = [];
    for (const id of pile) {
      const t = s.tarot[id];
      if (t) t.orientation = randInt(s, 2) === 0 ? 'UPRIGHT' : 'REVERSED';
      s.zones[id] = { zone: deck === 'MINOR' ? 'MINOR_DECK' : 'MAJOR_DECK' };
    }
    s.decks[key] = pile;
    emit(s, { t: 'TEXT', text: deck === 'MINOR' ? '小牌牌庫重洗' : '大牌牌庫重洗', tone: 'INFO' });
  }
  return s.decks[key][s.decks[key].length - 1] ?? null;
}

/** 道具牌庫抽完時把棄牌堆洗成新牌庫（設計文件「經濟與黑市」） */
function refillItemDeck(s: S): void {
  if (s.decks.item.length > 0) return;
  const pile = shuffle(s, s.decks.itemDiscard);
  s.decks.itemDiscard = [];
  for (const id of pile) s.zones[id] = { zone: 'ITEM_DECK' };
  s.decks.item = pile;
  if (pile.length > 0) emit(s, { t: 'TEXT', text: '道具牌庫重洗', tone: 'INFO' });
}

/**
 * 從道具牌庫頂取一張道具。翻到聖物時聖物放進黑市展示列，再抽下一張（通用規則 20）。
 * 回傳道具實例 ID；牌庫與棄牌堆都空時回傳 null。
 */
export function takeItemFromDeck(s: S): string | null {
  for (;;) {
    refillItemDeck(s);
    const top = s.decks.item[s.decks.item.length - 1];
    if (!top) return null;
    if (isRelicId(top)) {
      moveCard(s, top, { zone: 'BLACK_MARKET' });
      emit(s, { t: 'RELIC', relicId: top, change: 'RETURNED' });
      emit(s, { t: 'TEXT', text: '翻到聖物，聖物放進黑市展示列', tone: 'INFO' });
      continue;
    }
    return top;
  }
}

/** 黑市補到 5 張；回到黑市的聖物可讓展示列暫時超過 5 張，超過時不補 */
export function refillMarket(s: S): void {
  let changed = false;
  while (s.decks.blackMarket.length < 5) {
    refillItemDeck(s);
    const top = s.decks.item[s.decks.item.length - 1];
    if (!top) break;
    moveCard(s, top, { zone: 'BLACK_MARKET' });
    changed = true;
  }
  if (changed) emit(s, { t: 'MARKET' });
}

export function giveItem(s: S, id: string, to: PlayerId): void {
  moveCard(s, id, { zone: 'HAND_ITEM', playerId: to });
  const t = s.items[id];
  if (t) emit(s, { t: 'ITEM_GAIN', playerId: to, templateId: t.templateId }); // 公開投影只顯示張數，道具名稱只給本人
}
export function discardItem(s: S, id: string): void {
  moveCard(s, id, { zone: 'ITEM_DISCARD' });
}
export const tplOf = (s: S, id: string) => s.items[id]?.templateId ?? '';
export const itemName = (s: S, id: string) => itemTemplate(tplOf(s, id)).name;

/** 手上某種道具的第一張 */
export function findItem(s: S, pid: PlayerId, templateId: string): string | null {
  return itemsOf(s, pid).find((i) => tplOf(s, i) === templateId) ?? null;
}

/** 反應道具預設偏好（規格書 §6.7） */
const AUTO_DEFAULT = new Set([
  'ITEM_15_HANGOVER_HERB',
  'ITEM_18_WOODEN_SHIELD',
  'ITEM_33_SUBSTITUTE_DOLL',
]);
export function prefOf(s: S, pid: PlayerId, templateId: string): ReactionPref {
  return s.reactionPrefs[pid]?.[templateId] ?? (AUTO_DEFAULT.has(templateId) ? 'AUTO_USE' : 'ASK');
}
