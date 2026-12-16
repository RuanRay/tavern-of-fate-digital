/** 取得道具、手牌上限、黑市與酒館購買（設計文件「經濟與黑市」、通用規則 19） */
import { BOARD_INDEX, ITEM_PRICE, RELIC_BY_ID, itemTemplate, relicPrice } from '@tavern/catalog';
import { ask, defineOp, emit, opt, push, type S } from '../kernel.ts';
import {
  discardItem,
  findItem,
  giveItem,
  isRelicId,
  moveCard,
  refillMarket,
  takeItemFromDeck,
  tplOf,
  itemName,
} from '../cards-zone.ts';
import {
  mk,
  type BuyTavernFrame,
  type DiscardToLimitFrame,
  type GainItemFrame,
  type MarketBuyFrame,
} from '../frames.ts';
import type { PlayerId } from '../state/types.ts';
import { P, hasStatus, itemsOf, nick, relicOf, tavernsOf } from '../util.ts';
import { gainCrystals, loseCrystals, virgoDrinkFrame } from './stats.ts';

export const gainItem = (to: PlayerId, reason: string, itemId?: string) =>
  mk<GainItemFrame>('GAIN_ITEM', { to, reason, ...(itemId ? { itemId } : {}) });

defineOp<GainItemFrame>('GAIN_ITEM', (s, f) => {
  const p = P(s, f.to);
  if (p.isGhost) return; // 亡魂不能取得新的道具
  const id = f.itemId ?? takeItemFromDeck(s);
  if (!id) {
    emit(s, { t: 'TEXT', text: '道具牌庫已空', tone: 'INFO' });
    return;
  }
  giveItem(s, id, f.to);
  if (!f.itemId)
    emit(s, { t: 'DRAW_HIDDEN', deck: 'ITEM', playerId: f.to, remaining: s.decks.item.length });
  emit(s, { t: 'TEXT', text: `${p.nickname}取得 1 張道具（${f.reason}）`, tone: 'GOOD' });
  if (itemsOf(s, f.to).length > 4)
    push(s, mk<DiscardToLimitFrame>('DISCARD_TO_LIMIT', { playerId: f.to }));
});

defineOp<DiscardToLimitFrame>('DISCARD_TO_LIMIT', (s, f) => {
  const items = itemsOf(s, f.playerId);
  if (items.length <= 4) return;
  const ans = ask(s, f, {
    responder: f.playerId,
    kind: 'DISCARD_TO_LIMIT',
    prompt: `道具超過 4 張，選 ${items.length - 4} 張棄掉`,
    options: items.map((i) =>
      opt(i, itemName(s, i), { card: { kind: 'ITEM', templateId: tplOf(s, i) } }),
    ),
    pick: { min: items.length - 4, max: items.length - 4 },
    // 預設棄掉最近取得的牌
    defaultOptionId: items[items.length - 1] ?? '',
    secret: true,
  });
  if (!ans) return;
  const chosen = ans.length >= items.length - 4 ? ans : items.slice(-(items.length - 4));
  for (const i of chosen.slice(0, items.length - 4)) if (items.includes(i)) discardItem(s, i);
  if (itemsOf(s, f.playerId).length > 4)
    push(s, mk<DiscardToLimitFrame>('DISCARD_TO_LIMIT', { playerId: f.playerId }));
});

/** 能否購買（錢幣四：不能購買） */
export function canBuy(s: S, id: PlayerId): boolean {
  return !P(s, id).isGhost && !hasStatus(s, id, 'GUARD_WEALTH');
}

function itemPriceFor(s: S, tpl: string, mode: MarketBuyFrame['mode']): number {
  let price = ITEM_PRICE[itemTemplate(tpl).rarity];
  if (mode === 'STAY') price -= 2;
  if (s.constellations.active === 'VIRGO') price -= 2;
  return Math.max(1, price);
}
function relicPriceFor(s: S, id: string, mode: MarketBuyFrame['mode']): number {
  if (!isRelicId(id)) return 99;
  let price = relicPrice(id, s.playerCount);
  if (mode === 'PASS') price += 2;
  if (s.constellations.active === 'CAPRICORN') price -= 2;
  return Math.max(2, price);
}

defineOp<MarketBuyFrame>('MARKET_BUY', (s, f) => {
  const buyer = f.buyer;
  const p = P(s, buyer);
  const free = f.mode === 'FREE_COMMON' || f.mode === 'FREE_COMMON_RARE';
  if (!free && !canBuy(s, buyer)) return;
  const options = [];
  for (const id of s.decks.blackMarket) {
    if (isRelicId(id)) {
      if (free || relicOf(s, buyer)) continue;
      const price = relicPriceFor(s, id, f.mode);
      if (price > p.crystals) continue;
      options.push(
        opt(id, `${RELIC_BY_ID[id].name}（${price} 晶石）`, {
          detail: RELIC_BY_ID[id].holdEffect,
          card: { kind: 'RELIC', templateId: id },
          costly: true,
        }),
      );
      continue;
    }
    const tpl = tplOf(s, id);
    const rarity = itemTemplate(tpl).rarity;
    if (f.mode === 'FREE_COMMON' && rarity !== 'COMMON') continue;
    if (f.mode === 'FREE_COMMON_RARE' && rarity !== 'COMMON' && rarity !== 'RARE') continue;
    const price = free ? 0 : itemPriceFor(s, tpl, f.mode);
    if (price > p.crystals) continue;
    options.push(
      opt(id, `${itemTemplate(tpl).name}（${free ? '免費' : `${price} 晶石`}）`, {
        detail: itemTemplate(tpl).text,
        card: { kind: 'ITEM', templateId: tpl },
        costly: price >= 7,
      }),
    );
  }
  if (options.length === 0) return;
  const ans = ask(s, f, {
    responder: buyer,
    kind: 'BLACK_MARKET_BUY',
    prompt: free
      ? '從黑市陳列免費拿 1 張道具'
      : f.mode === 'STAY'
        ? '黑市：要買 1 樣東西嗎？（道具便宜 2）'
        : '經過黑市：要買 1 樣東西嗎？（付原價）',
    options: free ? options : [opt('NONE', '不買'), ...options],
    defaultOptionId: free ? (options[0]?.id ?? 'NONE') : 'NONE',
  });
  if (!ans) return;
  const pick = ans[0];
  if (!pick || pick === 'NONE' || !s.decks.blackMarket.includes(pick)) return;
  if (isRelicId(pick)) {
    const price = relicPriceFor(s, pick, f.mode);
    loseCrystals(s, buyer, price);
    moveCard(s, pick, { zone: 'RELIC_HELD', playerId: buyer });
    s.relics[pick].escortMode = 'DIRECT';
    s.relics[pick].passedTempleCheckpoint = false;
    emit(s, { t: 'RELIC', relicId: pick, change: 'BOUGHT', playerId: buyer });
    emit(s, {
      t: 'TEXT',
      text: `${nick(s, buyer)}買下聖物「${RELIC_BY_ID[pick].name}」！向神殿護送就能獲勝`,
      tone: 'GOOD',
    });
  } else {
    const price = free ? 0 : itemPriceFor(s, tplOf(s, pick), f.mode);
    if (price > 0) loseCrystals(s, buyer, price);
    emit(s, {
      t: 'TEXT',
      text: `${nick(s, buyer)}從黑市${free ? '拿走' : '買下'} 1 張道具`,
      tone: 'INFO',
    });
    push(s, gainItem(buyer, '黑市', pick));
  }
  refillMarket(s);
});

export function tavernPrice(s: S, tile: number, discount: number): number {
  const t = BOARD_INDEX.tile(tile);
  if (t.type !== 'TAVERN') return 99;
  let price = t.price - discount;
  if (s.constellations.active === 'CAPRICORN') price -= 2;
  return Math.max(2, price);
}

const DEED = 'ITEM_20_TAVERN_DEED';
defineOp<BuyTavernFrame>('BUY_TAVERN', (s, f) => {
  const buyer = f.buyer;
  const t = BOARD_INDEX.tile(f.tile);
  const tv = s.taverns[String(f.tile)];
  if (t.type !== 'TAVERN' || !tv) return;
  if (s.constellations.active === 'CANCER') {
    emit(s, { t: 'TEXT', text: '巨蟹負面：這段期間沒有人能買酒館', tone: 'INFO' });
    return;
  }
  if (!canBuy(s, buyer)) return;
  const seller = tv.ownerId;
  const p = P(s, buyer);
  const base = tavernPrice(s, f.tile, f.discount);
  const deed = findItem(s, buyer, DEED);
  const withDeed = Math.max(2, base - 2);
  const options = [];
  if (base <= p.crystals) options.push(opt('BUY', `買下（${base} 晶石）`, { costly: true }));
  if (deed && withDeed <= p.crystals)
    options.push(opt('DEED', `用酒館地契買（${withDeed} 晶石）`, { costly: true }));
  if (options.length === 0) return;
  const ans = ask(s, f, {
    responder: buyer,
    kind: 'BUY_TAVERN',
    prompt: seller ? `用折扣價買下${nick(s, seller)}的「${t.name}」？` : `要買下「${t.name}」嗎？`,
    options: [opt('NONE', '不買'), ...options],
    defaultOptionId: 'NONE',
  });
  if (!ans) return;
  const c = ans[0];
  if (c !== 'BUY' && c !== 'DEED') return;
  const price = c === 'DEED' ? withDeed : base;
  if (c === 'DEED' && deed) {
    discardItem(s, deed);
    emit(s, { t: 'ITEM_USED', playerId: buyer, templateId: DEED });
    const v = virgoDrinkFrame(s, buyer);
    if (v) push(s, v);
  }
  loseCrystals(s, buyer, price);
  if (seller) gainCrystals(s, seller, price);
  tv.ownerId = buyer;
  tv.willProtected = false;
  emit(s, { t: 'TAVERN', tileId: f.tile, ownerId: buyer });
  emit(s, { t: 'TEXT', text: `${p.nickname}買下「${t.name}」（${price} 晶石）`, tone: 'GOOD' });
});

export const buyTavern = (buyer: PlayerId, tile: number, discount = 0, forced = false) =>
  mk<BuyTavernFrame>('BUY_TAVERN', { buyer, tile, discount, ...(forced ? { forced } : {}) });
export const marketBuy = (buyer: PlayerId, mode: MarketBuyFrame['mode']) =>
  mk<MarketBuyFrame>('MARKET_BUY', { buyer, mode });
export { tavernsOf };
