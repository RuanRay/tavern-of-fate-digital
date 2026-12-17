/** 22 張塔羅大牌（設計文件第二部「塔羅大牌」）。打出時翻開，翻到哪一面就結算哪一面。 */
import { RELIC_BY_ID, ROLE_BY_ID } from '@tavern/catalog';
import type { RelicId } from '@tavern/protocol';
import { emit, push, type S } from '../kernel.ts';
import {
  isRelicId,
  itemName,
  moveCard,
  refillMarket,
  takeItemFromDeck,
  tplOf,
} from '../cards-zone.ts';
import { roleOf } from '../defs/role-def.ts';
import { damage, drink, mk } from '../frames.ts';
import { shuffle } from '../rng.ts';
import type { PlayerId } from '../state/types.ts';
import {
  BOARD,
  N,
  P,
  alive,
  ghosts,
  itemsOf,
  majorsOf,
  nextAlive,
  nick,
  relicOf,
  removeDebuffs,
  score,
  untargetable,
} from '../util.ts';
import { tarotName } from '../ops/tarot.ts';
import { diceStart, type DiceResult } from '../ops/dice.ts';
import { canInitiateDuel, duelBegin } from '../ops/duel.ts';
import { gainItem } from '../ops/market.ts';
import { placeMove, stepMove } from '../ops/move.ts';
import {
  gainCrystals,
  heal,
  loseCrystals,
  reviveOp,
  setDrunk,
  sober,
  transferCrystals,
} from '../ops/stats.ts';
import { canBeDuelTarget } from '../ops/tiles.ts';
import { switchConstellation } from '../ops/constellation.ts';
import {
  autoPick,
  choose,
  pickIds,
  memA,
  memS,
  next,
  others,
  pause,
  pickItems,
  pickPlayer,
  randomDiscard,
  status,
  type CF,
  type Handler,
} from './common.ts';

/** 世界：可取得的聖物（先看黑市展示列，再看道具牌庫） */
function worldRelics(s: S): { market: RelicId[]; deck: RelicId[] } {
  return {
    market: s.decks.blackMarket.filter(isRelicId),
    deck: s.decks.item.filter(isRelicId),
  };
}

function world(escort: 'DIRECT' | 'CHECKPOINT'): Handler {
  return (s, f) => {
    const { market, deck } = worldRelics(s);
    const noRelic = relicOf(s, f.by) !== null || (market.length === 0 && deck.length === 0);
    // 已持有聖物或無聖物可拿：不必犧牲，從黑市展示列自選 2 張道具
    if (noRelic) {
      const items = s.decks.blackMarket.filter((x) => !isRelicId(x));
      if (f.stage === 0) {
        if (items.length === 0) return;
        const pick = choose(
          s,
          f,
          f.chooser,
          '世界：從黑市展示列自選 2 張道具（第 1 張）',
          items.map((id) => ({ id, label: itemName(s, id) })),
        );
        if (pick === undefined) return;
        push(s, gainItem(f.by, '世界', pick));
        if (items.length > 1) next(s, f, 1, { first: pick });
        else refillMarket(s);
        return;
      }
      const first = memS(f, 'first');
      const rest = items.filter((x) => x !== first);
      const pick = choose(
        s,
        f,
        f.chooser,
        '世界：再選 1 張道具',
        rest.map((id) => ({ id, label: itemName(s, id) })),
      );
      if (pick === undefined) return;
      push(s, gainItem(f.by, '世界', pick));
      refillMarket(s);
      return;
    }
    // 犧牲 4 個道具：不足時不算打出，照原方向蓋回面前
    if (itemsOf(s, f.by).length < 4) {
      moveCard(s, f.instanceId, { zone: 'HAND_MAJOR', playerId: f.by });
      const t = s.tarot[f.instanceId];
      if (t) t.isPublic = true;
      emit(s, { t: 'TEXT', text: '世界：道具不足 4 個，不算打出，蓋回面前', tone: 'INFO' });
      return;
    }
    if (f.stage === 0) {
      const pool = market.length > 0 ? market : deck;
      const pick = choose(
        s,
        f,
        f.chooser,
        '世界：選 1 個聖物',
        pool.map((r) => ({ id: r, label: RELIC_BY_ID[r].name })),
      );
      if (pick === undefined) return;
      next(s, f, 1, { relic: pick });
      return;
    }
    const relic = memS(f, 'relic');
    if (!isRelicId(relic)) return;
    const pick = pickItems(s, f, f.chooser, f.by, 4, 4, '世界：選 4 個道具犧牲');
    if (!pick) return;
    for (const id of pick) moveCard(s, id, { zone: 'ITEM_DISCARD' });
    const fromDeck = s.zones[relic]?.zone === 'ITEM_DECK';
    moveCard(s, relic, { zone: 'RELIC_HELD', playerId: f.by });
    s.relics[relic].escortMode = escort;
    s.relics[relic].passedTempleCheckpoint = false;
    if (fromDeck) {
      s.decks.item = shuffle(s, s.decks.item);
      emit(s, { t: 'TEXT', text: '道具牌庫重洗', tone: 'INFO' });
    }
    emit(s, { t: 'RELIC', relicId: relic, change: 'BOUGHT', playerId: f.by });
    emit(s, {
      t: 'TEXT',
      text: `${nick(s, f.by)}以世界取得「${RELIC_BY_ID[relic].name}」`,
      tone: 'GOOD',
    });
    refillMarket(s);
    push(
      s,
      placeMove({
        mover: f.by,
        tile: escort === 'DIRECT' ? BOARD.blackMarket : BOARD.start,
        trigger: true,
        chainExempt: true,
      }),
    );
  };
}

function hermitLook(s: S, f: CF): void {
  if (f.stage === 0) {
    const c = choose(s, f, f.chooser, '隱者：查看哪一副牌庫最上面 3 張？', [
      { id: 'minor', label: '小牌' },
      { id: 'major', label: '大牌' },
      { id: 'item', label: '道具' },
    ]);
    if (c === undefined) return;
    const deck = s.decks[c as 'minor' | 'major' | 'item'];
    const top = deck.slice(-3).reverse();
    next(s, f, 1, { deck: c, top, order: [] });
    return;
  }
  const deckKey = memS(f, 'deck') as 'minor' | 'major' | 'item';
  const top = memA(f, 'top');
  const order = memA(f, 'order');
  const rest = top.filter((x) => !order.includes(x));
  if (rest.length > 1) {
    const label = (id: string) => {
      if (isRelicId(id)) return RELIC_BY_ID[id].name;
      const t = s.tarot[id];
      if (t)
        return `${tarotName(t.templateId)}（${t.orientation === 'UPRIGHT' ? '正位' : '逆位'}）`;
      return itemName(s, id);
    };
    const c = choose(
      s,
      f,
      f.chooser,
      `隱者：排第 ${order.length + 1} 張（越前面越先被抽到）`,
      rest.map((id) => ({ id, label: label(id) })),
    );
    if (c === undefined) return;
    next(s, f, f.stage + 1, { order: [...order, c] });
    return;
  }
  const finalOrder = [...order, ...rest];
  const deck = s.decks[deckKey].filter((x) => !finalOrder.includes(x));
  s.decks[deckKey] = [...deck, ...[...finalOrder].reverse()];
  sober(s, f.by, 2);
  heal(s, f.by, 2);
  status(s, f.by, 'HERMIT', 'NEXT_TURN');
  emit(s, {
    t: 'TEXT',
    text: `${nick(s, f.by)}隱居：到下次行動前不會成為任何效果的目標`,
    tone: 'INFO',
  });
}

export const MAJOR: Record<string, Handler> = {
  'MAJOR_00_FOOL:U': (s, f) => {
    const c = choose(
      s,
      f,
      f.chooser,
      '愚者：移動到任一格並觸發',
      Array.from({ length: N }, (_, i) => ({
        id: String(i),
        label: `${i}. ${BOARD.tile(i).name}`,
      })),
    );
    if (c === undefined) return;
    push(s, placeMove({ mover: f.by, tile: Number(c), trigger: true }));
  },
  'MAJOR_00_FOOL:R': (s, f) => {
    if (f.stage === 0) {
      push(
        s,
        diceStart({
          purpose: 'CARD',
          rollers: [{ rollerId: f.by, moverId: f.by }],
          starter: f.by,
          comparison: false,
          then: { ...f, stage: 1 },
        }),
      );
      return;
    }
    const r = ((f.results ?? []) as DiceResult[])[0];
    if (r)
      push(s, stepMove({ mover: f.by, steps: r.final, dir: -1, reverse: false, trigger: true }));
  },
  'MAJOR_01_MAGICIAN:U': (s, f) => {
    if (f.stage === 0) {
      const shown: string[] = [];
      for (let i = 0; i < 5; i++) {
        const id = takeItemFromDeck(s);
        if (!id) break;
        moveCard(s, id, { zone: 'RESOLVING', ownerId: f.by });
        shown.push(id);
      }
      refillMarket(s);
      if (shown.length === 0) return;
      next(s, f, 1, { shown });
      return;
    }
    const shown = memA(f, 'shown');
    const pick = pickIds(s, f, shown, Math.min(2, shown.length), '魔術師：選 2 張道具', (id) =>
      itemName(s, id),
    );
    if (!pick) return;
    for (const id of shown)
      if (!pick.includes(id)) moveCard(s, id, { zone: 'ITEM_DECK' }, { top: false });
    push(s, ...pick.map((id) => gainItem(f.by, '魔術師', id)));
  },
  'MAJOR_01_MAGICIAN:R': (s, f) => randomDiscard(s, f.by, 2),
  'MAJOR_02_HIGH_PRIESTESS:U': (s, f) => {
    status(s, f.by, 'PRIESTESS_PEEK', 'CONSTELLATION');
    emit(s, { t: 'TEXT', text: `${nick(s, f.by)}到下次星座切換前抽塔羅可先偷看`, tone: 'GOOD' });
  },
  'MAJOR_02_HIGH_PRIESTESS:R': (s, f) => {
    const items = itemsOf(s, f.by).map((i) => itemName(s, i));
    const majors = majorsOf(s, f.by);
    for (const m of majors) {
      const t = s.tarot[m];
      if (t) t.isPublic = true;
    }
    const majorNames = majors.map((m) => tarotName(s.tarot[m]?.templateId ?? ''));
    emit(s, {
      t: 'TEXT',
      text: `${nick(s, f.by)}公開手牌：道具 ${items.join('、') || '無'}；大牌 ${majorNames.join('、') || '無'}`,
      tone: 'INFO',
    });
    push(s, drink(f.by, 1, '女祭司逆位'));
  },
  'MAJOR_03_EMPRESS:U': (s, f) => {
    heal(s, f.by, P(s, f.by).maxHp);
    gainCrystals(s, f.by, 4);
  },
  'MAJOR_03_EMPRESS:R': (s, f) => {
    loseCrystals(s, f.by, 4);
    push(s, drink(f.by, 1, '皇后逆位'));
  },
  'MAJOR_04_EMPEROR:U': (s, f) => {
    for (const x of alive(s)) if (x !== f.by) transferCrystals(s, x, f.by, 1);
  },
  'MAJOR_04_EMPEROR:R': (s, f) => {
    const t = pickPlayer(s, f, others(s, f.by), '皇帝逆位：失去的 2 晶石交給誰？');
    if (t === undefined) return;
    if (t) transferCrystals(s, f.by, t, 2);
    else loseCrystals(s, f.by, 2);
  },
  'MAJOR_05_HIEROPHANT:U': (s, f) => {
    const t = pickPlayer(
      s,
      f,
      others(s, f.by),
      '教皇：指定一位玩家，你們各回 2 生命、各抽 1 張道具',
    );
    if (t === undefined) return;
    heal(s, f.by, 2);
    if (t) heal(s, t, 2);
    push(s, gainItem(f.by, '教皇'), ...(t ? [gainItem(t, '教皇')] : []));
  },
  'MAJOR_05_HIEROPHANT:R': (s, f) => {
    const p = P(s, f.by);
    // 抽牌時才發動的技能（鷹眼）不能立即使用，改為本圈可再用一次
    if (roleOf(s, f.by).drawMinorSkill) {
      p.skillUsedThisLap = false;
      emit(s, {
        t: 'TEXT',
        text: `教皇逆位：${ROLE_BY_ID[p.roleId].skill.name}可再用一次`,
        tone: 'GOOD',
      });
      return;
    }
    push(s, mk('SKILL_EFFECT', { by: f.by, stage: 0, mem: { free: true } }));
  },
  'MAJOR_06_LOVERS:U': (s, f) => {
    const t = pickPlayer(s, f, others(s, f.by), '戀人：與一位玩家結盟到下次星座切換');
    if (!t) return;
    status(s, f.by, 'ALLY', 'CONSTELLATION', t);
    status(s, t, 'ALLY', 'CONSTELLATION', f.by);
    emit(s, { t: 'TEXT', text: `${nick(s, f.by)}與${nick(s, t)}結盟`, tone: 'GOOD' });
  },
  'MAJOR_06_LOVERS:R': (s, f) => {
    const t = pickPlayer(s, f, others(s, f.by), '戀人逆位：你和一位玩家各喝 2');
    if (t === undefined) return;
    push(s, drink(f.by, 2, '戀人逆位'), ...(t ? [drink(t, 2, '戀人逆位')] : []));
  },
  'MAJOR_07_CHARIOT:U': (s, f) =>
    push(
      s,
      stepMove({ mover: f.by, steps: 8, dir: 1, reverse: false, trigger: true, passDrink: 1 }),
    ),
  'MAJOR_07_CHARIOT:R': (s, f) =>
    push(
      s,
      stepMove({ mover: f.by, steps: 5, dir: -1, reverse: false, trigger: true }),
      damage(f.by, 1, null, '戰車逆位'),
    ),
  'MAJOR_08_STRENGTH:U': (s, f) => {
    if (!canInitiateDuel(s, f.by)) return;
    const t = pickPlayer(
      s,
      f,
      alive(s).filter((x) => canBeDuelTarget(s, x, f.by, false) && !untargetable(s, x)),
      '力量：向任一玩家發起對決',
    );
    if (!t) return;
    push(
      s,
      duelBegin({
        attacker: f.by,
        defender: t,
        mode: 'POWER',
        pick: { kind: 'CHOOSER', playerId: f.chooser },
        source: '力量',
      }),
    );
  },
  'MAJOR_08_STRENGTH:R': (s, f) =>
    push(s, damage(f.by, 1, null, '力量逆位'), drink(f.by, 1, '力量逆位')),
  'MAJOR_09_HERMIT:U': hermitLook,
  'MAJOR_09_HERMIT:R': (s, f) => {
    pause(s, f.by);
    status(s, f.by, 'HERMIT', 'NEXT_TURN');
  },
  'MAJOR_10_WHEEL_OF_FORTUNE:U': (s, f) => {
    switchConstellation(s, null);
    gainCrystals(s, f.by, 4);
  },
  'MAJOR_10_WHEEL_OF_FORTUNE:R': (s, f) => {
    switchConstellation(s, null);
    loseCrystals(s, f.by, 2);
  },
  'MAJOR_11_JUSTICE:U': (s) => {
    const hi = autoPick(s, (x) => score(s, x), 'MAX', '綜合分數最高');
    const lo = autoPick(s, (x) => score(s, x), 'MIN', '綜合分數最低', hi ? [hi] : []);
    if (hi && lo && hi !== lo) transferCrystals(s, hi, lo, 4);
  },
  'MAJOR_11_JUSTICE:R': (s, f) => {
    const hi = autoPick(s, (x) => score(s, x), 'MAX', '綜合分數最高');
    if (hi && hi !== f.by) transferCrystals(s, f.by, hi, 2);
  },
  'MAJOR_12_HANGED_MAN:U': (s, f) => {
    pause(s, f.by);
    setDrunk(s, f.by, 0);
    push(s, gainItem(f.by, '吊人'), gainItem(f.by, '吊人'));
  },
  'MAJOR_12_HANGED_MAN:R': (s, f) => pause(s, f.by),
  'MAJOR_13_DEATH:U': (s, f) => {
    setDrunk(s, f.by, 0);
    removeDebuffs(s, f.by);
    const items = itemsOf(s, f.by);
    for (const id of items) moveCard(s, id, { zone: 'ITEM_DISCARD' });
    push(s, ...items.map(() => gainItem(f.by, '死神')));
  },
  'MAJOR_13_DEATH:R': (s, f) => {
    if (f.stage === 0) {
      push(s, drink(f.by, 1, '死神逆位'));
      next(s, f, 1);
      return;
    }
    const pick = pickItems(s, f, f.chooser, f.by, 1, 1, '棄掉 1 張道具');
    if (!pick) return;
    for (const id of pick) moveCard(s, id, { zone: 'ITEM_DISCARD' });
  },
  'MAJOR_14_TEMPERANCE:U': (s, f) => {
    setDrunk(s, f.by, 0);
    heal(s, f.by, 2);
  },
  'MAJOR_14_TEMPERANCE:R': (s, f) => push(s, drink(f.by, 2, '節制逆位')),
  'MAJOR_15_DEVIL:U': (s, f) => {
    if (f.stage === 0) {
      const t = pickPlayer(s, f, others(s, f.by), '惡魔：指定一位玩家（他選擇給你 4 晶石或喝 3）');
      if (!t) return;
      next(s, f, 1, { t });
      return;
    }
    const t = memS(f, 't');
    const canPay = P(s, t).crystals >= 4;
    const c = choose(
      s,
      f,
      t,
      `${nick(s, f.by)}的惡魔：給他 4 晶石，或喝 3`,
      canPay
        ? [
            { id: 'PAY', label: '給 4 晶石' },
            { id: 'DRINK', label: '喝 3' },
          ]
        : [{ id: 'DRINK', label: '喝 3' }],
      'DRINK',
    );
    if (c === undefined) return;
    if (c === 'PAY') transferCrystals(s, t, f.by, 4);
    else push(s, drink(t, 3, '惡魔'));
  },
  'MAJOR_15_DEVIL:R': (s, f) => {
    sober(s, f.by, 3);
    heal(s, f.by, 1);
  },
  'MAJOR_16_TOWER:U': (s, f) => {
    const hi = autoPick(s, (x) => score(s, x), 'MAX', '綜合分數最高');
    if (!hi) return;
    emit(s, {
      t: 'TEXT',
      text: `高塔倒塌：${nick(s, hi)}失去 1 間酒館、4 晶石與 4 生命`,
      tone: 'BAD',
    });
    loseCrystals(s, hi, 4);
    push(s, mk('LOSE_TAVERN', { who: hi }), damage(hi, 4, hi === f.by ? null : f.by, '高塔'));
  },
  'MAJOR_16_TOWER:R': (s, f) => {
    heal(s, f.by, 2);
    removeDebuffs(s, f.by);
  },
  'MAJOR_17_STAR:U': (s, f) => {
    for (const x of alive(s)) heal(s, x, 1);
    heal(s, f.by, 4);
    sober(s, f.by, 2);
  },
  'MAJOR_17_STAR:R': (s, f) =>
    push(s, damage(f.by, 1, null, '星星逆位'), drink(f.by, 1, '星星逆位')),
  'MAJOR_18_MOON:U': (s, f) => {
    const cands = s.turnOrder.filter((x) => !untargetable(s, x));
    if (f.stage === 0) {
      const a = pickPlayer(s, f, cands, '月亮：交換兩位玩家的位置（第 1 位）');
      if (!a) return;
      next(s, f, 1, { a });
      return;
    }
    const a = memS(f, 'a');
    const b = pickPlayer(
      s,
      f,
      cands.filter((x) => x !== a),
      '月亮：交換位置的第 2 位',
    );
    if (!b) return;
    push(s, mk('SWAP_POSITIONS', { a, b }));
  },
  'MAJOR_18_MOON:R': (s, f) => {
    for (const x of alive(s)) {
      if (x === f.by) continue;
      emit(s, {
        t: 'SEE_HAND',
        playerId: f.by,
        targetId: x,
        templateIds: itemsOf(s, x).map((i) => tplOf(s, i)),
        onlyFor: f.by,
      });
    }
    const cards: {
      kind: 'MINOR' | 'MAJOR' | 'ITEM' | 'RELIC';
      templateId: string;
      orientation?: 'UPRIGHT' | 'REVERSED';
    }[] = [];
    const m = s.decks.minor[s.decks.minor.length - 1];
    const j = s.decks.major[s.decks.major.length - 1];
    const it = s.decks.item[s.decks.item.length - 1];
    if (m && s.tarot[m])
      cards.push({
        kind: 'MINOR',
        templateId: s.tarot[m].templateId,
        orientation: s.tarot[m].orientation,
      });
    if (j && s.tarot[j])
      cards.push({
        kind: 'MAJOR',
        templateId: s.tarot[j].templateId,
        orientation: s.tarot[j].orientation,
      });
    if (it)
      cards.push(
        isRelicId(it)
          ? { kind: 'RELIC', templateId: it }
          : { kind: 'ITEM', templateId: tplOf(s, it) },
      );
    emit(s, { t: 'PEEK', playerId: f.by, title: '三副牌庫最上面各 1 張', cards, onlyFor: f.by });
    emit(s, { t: 'TEXT', text: `${nick(s, f.by)}看了所有人的道具與三副牌庫頂`, tone: 'INFO' });
  },
  'MAJOR_19_SUN:U': (s, f) => {
    gainCrystals(s, f.by, 2);
    heal(s, f.by, 2);
  },
  'MAJOR_19_SUN:R': (s, f) => gainCrystals(s, f.by, 2),
  'MAJOR_20_JUDGEMENT:U': (s, f) => {
    if (P(s, f.by).isGhost) {
      push(s, reviveOp({ target: f.by, step: 0 }));
      return;
    }
    const t = pickPlayer(s, f, ghosts(s), '審判：讓一位亡魂立即復活（也可以不復活）', true);
    if (t) push(s, reviveOp({ target: t, step: 0 }));
  },
  'MAJOR_20_JUDGEMENT:R': (s, f) => {
    if (P(s, f.by).isGhost) {
      emit(s, { t: 'TEXT', text: '審判逆位：無效', tone: 'INFO' });
      return;
    }
    pause(s, f.by);
    push(s, drink(f.by, 1, '審判逆位'));
  },
  'MAJOR_21_WORLD:U': world('DIRECT'),
  'MAJOR_21_WORLD:R': world('CHECKPOINT'),
};

export { nextAlive };
export type { PlayerId };
