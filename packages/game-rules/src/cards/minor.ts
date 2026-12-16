/**
 * 56 張塔羅小牌（設計文件第二部「塔羅小牌」）。「你」＝f.by（抽牌者）；選擇由 f.chooser 做（斷片時是下家）。
 */
import { emit, push, type S } from '../kernel.ts';
import { giveItem, moveCard, takeItemFromDeck, tplOf, itemName } from '../cards-zone.ts';
import { damage, drink, mk, type FindOpponentFrame } from '../frames.ts';
import type { Frame, PlayerId } from '../state/types.ts';
import {
  BOARD,
  N,
  P,
  alive,
  fwd,
  tieBreak,
  hasStatus,
  itemsOf,
  nextAlive,
  nick,
  prevAlive,
  removeDebuffs,
  score,
  tavernsOf,
  untargetable,
} from '../util.ts';
import { randInt } from '../rng.ts';
import { diceStart, type DiceResult } from '../ops/dice.ts';
import { canInitiateDuel, duelBegin, forcedHolderTargets } from '../ops/duel.ts';
import { buyTavern, gainItem, marketBuy } from '../ops/market.ts';
import { placeMove, stepMove } from '../ops/move.ts';
import { gainCrystals, heal, loseCrystals, sober, transferCrystals } from '../ops/stats.ts';
import { canBeDuelTarget } from '../ops/tiles.ts';
import { drawTarot } from '../ops/tarot.ts';
import {
  autoPick,
  choose,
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

const fwdMove = (
  who: PlayerId,
  steps: number,
  trigger: boolean,
  extra: Partial<Parameters<typeof stepMove>[0]> = {},
) => stepMove({ mover: who, steps, dir: 1, reverse: false, trigger, ...extra });
const backMove = (who: PlayerId, steps: number, trigger: boolean) =>
  stepMove({ mover: who, steps, dir: -1, reverse: false, trigger });

/** 指定對手的對決候選（寶劍王牌、寶劍五：有可選的聖物持有者時必須選持有者） */
function duelTargets(s: S, by: PlayerId, holderRule: boolean): PlayerId[] {
  if (!canInitiateDuel(s, by)) return [];
  const valid = alive(s).filter((x) => canBeDuelTarget(s, x, by, false) && !untargetable(s, x));
  if (!holderRule) return valid;
  const holders = forcedHolderTargets(s, by, valid);
  return holders.length > 0 ? holders : valid;
}

/** 把自己的 1 張道具交給某人（選哪張由做選擇的人決定） */
function giveOneItem(s: S, f: CF, to: PlayerId | null, prompt: string): boolean {
  if (!to) return true;
  const pick = pickItems(s, f, f.chooser, f.by, 1, 1, prompt);
  if (!pick) return false;
  const id = pick[0];
  if (id) push(s, gainItem(to, `${nick(s, f.by)}給的`, id));
  return true;
}

/** 二選一：付不足的選項不能選；兩項都付不足時兩項都可選（通用規則 1） */
function either(
  a: { id: string; label: string; ok: boolean },
  b: { id: string; label: string; ok: boolean },
) {
  const list = [a, b].filter((x) => x.ok);
  return (list.length > 0 ? list : [a, b]).map(({ id, label }) => ({ id, label }));
}

export const MINOR: Record<string, Handler> = {
  // ── 聖杯 ──
  'CUPS_01:U': (s, f) =>
    push(
      s,
      ...alive(s)
        .filter((x) => x !== f.by)
        .map((x) => drink(x, 1, '聖杯王牌')),
    ),
  'CUPS_01:R': (s, f) => push(s, drink(f.by, 2, '聖杯王牌逆位')),
  'CUPS_02:U': (s, f) => {
    const t = pickPlayer(s, f, others(s, f.by), '指定一位玩家，你們各得 2 晶石');
    if (t === undefined) return;
    gainCrystals(s, f.by, 2);
    if (t) gainCrystals(s, t, 2);
  },
  'CUPS_02:R': (s, f) => {
    const t = pickPlayer(s, f, others(s, f.by), '指定一位玩家，你們各喝 1');
    if (t === undefined) return;
    push(s, drink(f.by, 1, '聖杯二逆位'), ...(t ? [drink(t, 1, '聖杯二逆位')] : []));
  },
  'CUPS_03:U': (s, f) => {
    const set = new Set(
      [f.by, nextAlive(s, f.by), prevAlive(s, f.by)].filter((x): x is string => !!x),
    );
    push(s, ...[...set].map((x) => drink(x, 1, '聖杯三')));
    heal(s, f.by, 1);
  },
  'CUPS_03:R': (s, f) => push(s, drink(f.by, 2, '聖杯三逆位')),
  'CUPS_04:U': (s, f) => {
    sober(s, f.by, 1);
    const left = nextAlive(s, f.by);
    if (left) push(s, gainItem(left, `${nick(s, f.by)}的聖杯四`));
  },
  'CUPS_04:R': (s, f) => push(s, gainItem(f.by, '聖杯四逆位')),
  'CUPS_05:U': (s, f) => {
    loseCrystals(s, f.by, 2);
    push(s, drink(f.by, 1, '聖杯五'));
  },
  'CUPS_05:R': (s, f) => heal(s, f.by, 1),
  'CUPS_06:U': (s, f) => {
    if (f.stage === 0) {
      const t = pickPlayer(s, f, others(s, f.by), '指定一位玩家，給他 1 張道具或 2 晶石');
      if (t === undefined) return;
      if (t === null) {
        sober(s, f.by, 2);
        return;
      }
      next(s, f, 1, { t });
      return;
    }
    const t = memS(f, 't');
    const p = P(s, f.by);
    const items = itemsOf(s, f.by);
    const opts = either(
      { id: 'ITEM', label: '給 1 張道具', ok: items.length >= 1 },
      { id: 'CRYSTALS', label: '給 2 晶石', ok: p.crystals >= 2 },
    );
    if (f.stage === 1) {
      const c = choose(s, f, f.chooser, `要給${nick(s, t)}什麼？`, opts);
      if (c === undefined) return;
      if (c === 'CRYSTALS') {
        transferCrystals(s, f.by, t, 2);
        sober(s, f.by, 2);
        return;
      }
      next(s, f, 2);
      return;
    }
    if (!giveOneItem(s, f, t, `選 1 張道具給${nick(s, t)}`)) return;
    sober(s, f.by, 2);
  },
  'CUPS_06:R': (s, f) => push(s, backMove(f.by, 3, true)),
  'CUPS_07:U': (s, f) =>
    push(s, drawTarot('MINOR', f.by, { chooser: f.chooser, count: 3, reveal: false })),
  'CUPS_07:R': (s, f) =>
    push(s, drawTarot('MINOR', f.by, { chooser: f.chooser, count: 3, reveal: true })),
  'CUPS_08:U': (s, f) => push(s, fwdMove(f.by, 3, false)),
  'CUPS_08:R': (s, f) => {
    pause(s, f.by);
    sober(s, f.by, 2);
  },
  'CUPS_09:U': (s, f) => push(s, marketBuy(f.by, 'FREE_COMMON_RARE')),
  'CUPS_09:R': (s, f) => randomDiscard(s, f.by, 1),
  'CUPS_10:U': (s, f) => {
    for (const x of alive(s)) heal(s, x, 1);
    gainCrystals(s, f.by, 2);
  },
  'CUPS_10:R': (s) => push(s, ...alive(s).map((x) => drink(x, 1, '聖杯十逆位'))),
  'CUPS_11:U': (s, f) => {
    const top = s.constellations.deck[s.constellations.deck.length - 1];
    if (!top) {
      emit(s, { t: 'TEXT', text: '星座牌庫沒有牌了', tone: 'INFO' });
      return;
    }
    emit(s, {
      t: 'PEEK',
      playerId: f.by,
      title: '星座牌庫最上面 1 張',
      cards: [{ kind: 'CONSTELLATION', templateId: top }],
      onlyFor: f.by,
    });
    emit(s, { t: 'TEXT', text: `${nick(s, f.by)}偷看了下一張星座`, tone: 'INFO' });
  },
  'CUPS_11:R': (s, f) => {
    if (f.stage === 0) {
      push(s, drink(f.by, 1, '聖杯侍從逆位'));
      next(s, f, 1);
      return;
    }
    giveOneItem(s, f, prevAlive(s, f.by), '選 1 張道具交給右手邊玩家');
  },
  'CUPS_12:U': (s, f) => {
    if (f.stage === 0) {
      const t = pickPlayer(
        s,
        f,
        others(s, f.by),
        '邀請一位玩家移到你的格子（他可以拒絕，拒絕時喝 1）',
      );
      if (!t) return;
      next(s, f, 1, { t });
      return;
    }
    const t = memS(f, 't');
    const c = choose(
      s,
      f,
      t,
      `${nick(s, f.by)}邀請你移到他的格子（不觸發）`,
      [
        { id: 'ACCEPT', label: '接受' },
        { id: 'REFUSE', label: '拒絕（喝 1）' },
      ],
      'ACCEPT',
    );
    if (c === undefined) return;
    if (c === 'ACCEPT') push(s, placeMove({ mover: t, tile: P(s, f.by).tileId, trigger: false }));
    else push(s, drink(t, 1, '拒絕聖杯騎士的邀請'));
  },
  'CUPS_12:R': (s, f) => {
    const here = P(s, f.by).tileId;
    const dest = BOARD.taverns
      .map((t) => t.id)
      .filter((t) => t !== here)
      .sort((a, b) => fwd(here, a) - fwd(here, b))[0];
    if (dest !== undefined) push(s, placeMove({ mover: f.by, tile: dest, trigger: true }));
  },
  'CUPS_13:U': (s, f) => {
    const t = pickPlayer(s, f, others(s, f.by), '指定一位玩家，你們各回 2 生命');
    if (t === undefined) return;
    heal(s, f.by, 2);
    if (t) heal(s, t, 2);
  },
  'CUPS_13:R': (s, f) => {
    const left = nextAlive(s, f.by);
    push(s, drink(f.by, 2, '聖杯皇后逆位'), ...(left ? [drink(left, 2, '聖杯皇后逆位')] : []));
  },
  'CUPS_14:U': (s, f) => {
    status(s, f.by, 'NO_DRINK', 'NEXT_TURN');
    gainCrystals(s, f.by, 2);
  },
  'CUPS_14:R': (s, f) => {
    const cands = alive(s).filter((x) => !untargetable(s, x));
    if (f.stage === 0) {
      const a = pickPlayer(s, f, cands, '指定兩位玩家各喝 2（第 1 位）');
      if (!a) return;
      next(s, f, 1, { a });
      return;
    }
    const a = memS(f, 'a');
    const b = pickPlayer(
      s,
      f,
      cands.filter((x) => x !== a),
      '指定兩位玩家各喝 2（第 2 位）',
    );
    if (b === undefined) return;
    push(s, drink(a, 2, '聖杯國王逆位'), ...(b ? [drink(b, 2, '聖杯國王逆位')] : []));
  },

  // ── 寶劍 ──
  'SWORDS_01:U': (s, f) => {
    const t = pickPlayer(s, f, duelTargets(s, f.by, true), '寶劍王牌：選擇對決對手');
    if (!t) return;
    push(
      s,
      duelBegin({
        attacker: f.by,
        defender: t,
        mode: 'NORMAL',
        pick: { kind: 'ROLL_TWO', playerId: f.chooser },
        source: '寶劍王牌',
        loserExtraHp: 1,
      }),
    );
  },
  'SWORDS_01:R': (s, f) => push(s, damage(f.by, 1, null, '寶劍王牌逆位')),
  'SWORDS_02:U': (s, f) => {
    status(s, f.by, 'DUEL_SHIELD', 'NEXT_TURN');
    status(s, f.by, 'NO_DUEL_INITIATE', 'NEXT_TURN');
    emit(s, { t: 'TEXT', text: `${nick(s, f.by)}蒙眼止戈：到下次行動前不對決`, tone: 'INFO' });
  },
  'SWORDS_02:R': (s, f) => {
    const c = choose(
      s,
      f,
      f.chooser,
      '二選一',
      either(
        { id: 'DRINK', label: '喝 2', ok: true },
        { id: 'PAY', label: '失去 4 晶石', ok: P(s, f.by).crystals >= 4 },
      ),
    );
    if (c === undefined) return;
    if (c === 'PAY') loseCrystals(s, f.by, 4);
    else push(s, drink(f.by, 2, '寶劍二逆位'));
  },
  'SWORDS_03:U': (s, f) => push(s, damage(f.by, 1, null, '寶劍三'), drink(f.by, 1, '寶劍三')),
  'SWORDS_03:R': (s, f) => heal(s, f.by, 2),
  'SWORDS_04:U': (s, f) => {
    pause(s, f.by);
    heal(s, f.by, 2);
    sober(s, f.by, 2);
  },
  'SWORDS_04:R': (s, f) => push(s, fwdMove(f.by, 3, true)),
  'SWORDS_05:U': (s, f) => {
    const t = pickPlayer(s, f, duelTargets(s, f.by, true), '寶劍五：選擇對決對手');
    if (!t) return;
    push(
      s,
      duelBegin({
        attacker: f.by,
        defender: t,
        mode: 'NORMAL',
        pick: { kind: 'ROLL' },
        source: '寶劍五',
        winnerStealsCrystals: 2,
        attackerDrinksAlways: 1,
      }),
    );
  },
  'SWORDS_05:R': (s, f) => {
    const t = pickPlayer(s, f, others(s, f.by), '指定一位玩家，你們各回 1 生命');
    if (t === undefined) return;
    heal(s, f.by, 1);
    if (t) heal(s, t, 1);
  },
  'SWORDS_06:U': (s, f) => {
    const here = P(s, f.by).tileId;
    const tiles = [1, 2, 3].map((d) => (here + d) % N);
    const c = choose(
      s,
      f,
      f.chooser,
      '移動到前方 1～3 格內任一格並觸發',
      tiles.map((t, i) => ({ id: String(t), label: `前方 ${i + 1} 格：${BOARD.tile(t).name}` })),
    );
    if (c === undefined) return;
    push(s, placeMove({ mover: f.by, tile: Number(c), trigger: true }));
  },
  'SWORDS_06:R': (s, f) => pause(s, f.by),
  'SWORDS_07:U': (s, f) => {
    const cands = others(s, f.by).filter(
      (x) => itemsOf(s, x).length > 0 && !hasStatus(s, x, 'GUARD_WEALTH'),
    );
    const t = pickPlayer(s, f, cands, '從一位玩家手中隨機拿走 1 張道具');
    if (!t) return;
    const items = itemsOf(s, t);
    const id = items[randInt(s, items.length)];
    if (id) {
      emit(s, {
        t: 'TEXT',
        text: `${nick(s, f.by)}從${nick(s, t)}手中拿走 1 張道具`,
        tone: 'INFO',
      });
      push(s, gainItem(f.by, '月下竊劍', id));
    }
  },
  'SWORDS_07:R': (s, f) => {
    giveOneItem(s, f, prevAlive(s, f.by), '選 1 張道具交給右手邊玩家');
  },
  'SWORDS_08:U': (s, f) => {
    pause(s, f.by);
    push(s, drink(f.by, 1, '寶劍八'));
  },
  'SWORDS_08:R': (s, f) => {
    removeDebuffs(s, f.by);
    sober(s, f.by, 2);
  },
  'SWORDS_09:U': (s, f) => push(s, damage(f.by, 1, null, '寶劍九'), drink(f.by, 1, '寶劍九')),
  'SWORDS_09:R': (s, f) => {
    heal(s, f.by, 1);
    push(s, gainItem(f.by, '寶劍九逆位'));
  },
  'SWORDS_10:U': (s, f) => push(s, damage(f.by, 1, null, '寶劍十')),
  'SWORDS_10:R': (s, f) => {
    const min = Math.min(...alive(s).map((x) => P(s, x).hp));
    heal(s, f.by, P(s, f.by).hp <= min ? 4 : 1);
  },
  'SWORDS_11:U': (s, f) => {
    const t = pickPlayer(s, f, others(s, f.by), '查看一位玩家的道具手牌');
    if (!t) return;
    emit(s, {
      t: 'SEE_HAND',
      playerId: f.chooser,
      targetId: t,
      templateIds: itemsOf(s, t).map((i) => tplOf(s, i)),
      onlyFor: f.chooser,
    });
    emit(s, { t: 'TEXT', text: `${nick(s, f.chooser)}查看了${nick(s, t)}的道具`, tone: 'INFO' });
  },
  'SWORDS_11:R': (s, f) => {
    const names = itemsOf(s, f.by).map((i) => itemName(s, i));
    emit(s, {
      t: 'TEXT',
      text: `${nick(s, f.by)}公開道具：${names.length > 0 ? names.join('、') : '沒有道具'}`,
      tone: 'INFO',
    });
    push(s, drink(f.by, 1, '寶劍侍從逆位'));
  },
  'SWORDS_12:U': (s, f) => {
    if (!canInitiateDuel(s, f.by)) return;
    const here = P(s, f.by).tileId;
    const cands = alive(s).filter((x) => x !== f.by && !untargetable(s, x));
    if (cands.length === 0) return;
    const d = Math.min(...cands.map((x) => fwd(here, P(s, x).tileId)));
    const near = cands.filter((x) => fwd(here, P(s, x).tileId) === d);
    const t = pickPlayer(s, f, near, '前方最近的玩家（選一位）');
    if (!t) return;
    push(
      s,
      placeMove({ mover: f.by, tile: P(s, t).tileId, trigger: false }),
      duelBegin({
        attacker: f.by,
        defender: t,
        mode: 'NORMAL',
        pick: { kind: 'ROLL' },
        source: '寶劍騎士',
      }),
    );
  },
  'SWORDS_12:R': (s, f) =>
    push(
      s,
      mk<FindOpponentFrame>('FIND_OPPONENT', {
        attacker: f.by,
        rule: 'NEAREST',
        source: '寶劍騎士逆位',
        loserExtraHpIfAttackerLoses: 1,
      }),
    ),
  'SWORDS_13:U': (s, f) => {
    if (f.stage === 0) {
      const t = pickPlayer(
        s,
        f,
        others(s, f.by).filter((x) => itemsOf(s, x).length > 0),
        '查看一位玩家的道具手牌，指定 1 張讓他棄掉',
      );
      if (!t) return;
      emit(s, {
        t: 'SEE_HAND',
        playerId: f.chooser,
        targetId: t,
        templateIds: itemsOf(s, t).map((i) => tplOf(s, i)),
        onlyFor: f.chooser,
      });
      next(s, f, 1, { t });
      return;
    }
    const t = memS(f, 't');
    const pick = pickItems(s, f, f.chooser, t, 1, 1, `指定${nick(s, t)}棄掉 1 張道具`);
    if (!pick) return;
    for (const id of pick) {
      emit(s, { t: 'TEXT', text: `${nick(s, t)}被迫棄掉「${itemName(s, id)}」`, tone: 'BAD' });
      moveCard(s, id, { zone: 'ITEM_DISCARD' });
    }
  },
  'SWORDS_13:R': (s, f) => {
    const t = pickPlayer(s, f, others(s, f.by), '指定一位玩家喝 2');
    if (t) push(s, drink(t, 2, '寶劍皇后逆位'));
  },
  'SWORDS_14:U': (s, f) => {
    const cands = alive(s).filter(
      (x) => x !== f.by && !untargetable(s, x) && canInitiateDuel(s, x),
    );
    if (f.stage === 0) {
      const a = pickPlayer(s, f, cands, '指定兩位玩家對決（第 1 位，發起者）');
      if (!a) return;
      next(s, f, 1, { a });
      return;
    }
    const a = memS(f, 'a');
    const b = pickPlayer(
      s,
      f,
      alive(s).filter(
        (x) => x !== f.by && x !== a && !untargetable(s, x) && canBeDuelTarget(s, x, a, false),
      ),
      '指定對決的第 2 位',
    );
    if (!b) return;
    push(
      s,
      duelBegin({
        attacker: a,
        defender: b,
        mode: 'NORMAL',
        pick: { kind: 'CHOOSER', playerId: f.chooser },
        source: '寶劍國王',
        winnerTakesFromLoser: 2,
      }),
    );
  },
  'SWORDS_14:R': (s, f) => {
    const t = pickPlayer(
      s,
      f,
      others(s, f.by).filter((x) => P(s, x).crystals > 0 && !hasStatus(s, x, 'GUARD_WEALTH')),
      '奪走一位玩家 1 晶石',
    );
    if (t) transferCrystals(s, t, f.by, 1, true);
  },

  // ── 權杖 ──
  'WANDS_01:U': (s, f) => push(s, mk('MOVE_ROLL', { mover: f.by, stage: 0, extra: true })),
  'WANDS_01:R': (s, f) => pause(s, f.by),
  'WANDS_02:U': (s, f) => {
    const c = choose(s, f, f.chooser, '移動 3 格並觸發', [
      { id: 'F', label: '往前 3 格' },
      { id: 'B', label: '往後 3 格' },
    ]);
    if (c === undefined) return;
    push(s, c === 'B' ? backMove(f.by, 3, true) : fwdMove(f.by, 3, true));
  },
  'WANDS_02:R': (s, f) => void loseCrystals(s, f.by, 2),
  'WANDS_03:U': (s, f) => gainCrystals(s, f.by, Math.max(1, tavernsOf(s, f.by).length) * 2),
  'WANDS_03:R': (s, f) => void loseCrystals(s, f.by, 2),
  'WANDS_04:U': (s, f) => {
    const t = pickPlayer(s, f, others(s, f.by), '指定一位玩家，你們各得 2 晶石');
    if (t === undefined) return;
    for (const x of alive(s)) heal(s, x, 1);
    gainCrystals(s, f.by, 2);
    if (t) gainCrystals(s, t, 2);
  },
  'WANDS_04:R': (s, f) => {
    const set = new Set(
      [f.by, nextAlive(s, f.by), prevAlive(s, f.by)].filter((x): x is string => !!x),
    );
    push(s, ...[...set].map((x) => drink(x, 1, '權杖四逆位')));
  },
  'WANDS_05:U': (s, f) => {
    if (f.stage === 0) {
      const rollers = alive(s).map((x) => ({ rollerId: x, moverId: x }));
      push(
        s,
        diceStart({
          purpose: 'CARD',
          rollers,
          starter: f.by,
          comparison: true,
          then: { ...f, stage: 1 },
        }),
      );
      return;
    }
    const results = (f.results ?? []) as DiceResult[];
    if (results.length === 0) return;
    const min = Math.min(...results.map((r) => r.final));
    const lows = results
      .filter((r) => r.final === min && !P(s, r.moverId).isGhost)
      .map((r) => r.moverId);
    const loser = tieBreak(s, lows, '權杖五最低點數');
    if (loser) push(s, damage(loser, 1, f.by === loser ? null : f.by, '權杖五最低點數'));
  },
  'WANDS_05:R': (s, f) => {
    sober(s, f.by, 2);
    status(s, f.by, 'DUEL_SHIELD', 'NEXT_TURN');
  },
  'WANDS_06:U': (s, f) => {
    gainCrystals(s, f.by, 2);
    push(
      s,
      ...alive(s)
        .filter((x) => x !== f.by)
        .map((x) => drink(x, 1, '權杖六')),
    );
  },
  'WANDS_06:R': (s, f) => {
    const top = Math.max(...alive(s).map((x) => score(s, x)));
    loseCrystals(s, f.by, score(s, f.by) >= top ? 4 : 2);
  },
  'WANDS_07:U': (s, f) => status(s, f.by, 'STEADFAST', 'NEXT_TURN'),
  'WANDS_07:R': (s, f) => {
    if (f.stage === 0) {
      push(s, damage(f.by, 1, null, '權杖七逆位'));
      next(s, f, 1);
      return;
    }
    const pick = pickItems(s, f, f.chooser, f.by, 1, 1, '棄掉 1 張道具');
    if (!pick) return;
    for (const id of pick) moveCard(s, id, { zone: 'ITEM_DISCARD' });
  },
  'WANDS_08:U': (s, f) => push(s, fwdMove(f.by, 5, true)),
  'WANDS_08:R': (s, f) => pause(s, f.by),
  'WANDS_09:U': (s, f) => {
    const p = P(s, f.by);
    heal(s, f.by, p.hp * 2 < p.maxHp ? 2 : 1);
  },
  'WANDS_09:R': (s, f) =>
    push(s, damage(f.by, 1, null, '權杖九逆位'), drink(f.by, 1, '權杖九逆位')),
  'WANDS_10:U': (s, f) => {
    const c = choose(
      s,
      f,
      f.chooser,
      '二選一',
      either(
        { id: 'PAY', label: '失去 2 晶石', ok: P(s, f.by).crystals >= 2 },
        { id: 'PAUSE', label: '下次行動暫停', ok: true },
      ),
    );
    if (c === undefined) return;
    if (c === 'PAY') loseCrystals(s, f.by, 2);
    else pause(s, f.by);
  },
  'WANDS_10:R': (s, f) => {
    const pick = pickItems(s, f, f.chooser, f.by, 0, 4, '棄掉任意張道具，每張回 1 生命');
    if (!pick) return;
    for (const id of pick) moveCard(s, id, { zone: 'ITEM_DISCARD' });
    heal(s, f.by, pick.length);
  },
  'WANDS_11:U': (s, f) => push(s, gainItem(f.by, '權杖侍從')),
  'WANDS_11:R': (s, f) => push(s, drink(f.by, 1, '權杖侍從逆位')),
  'WANDS_12:U': (s, f) => {
    const here = P(s, f.by).tileId;
    const dest = [...BOARD.of('GUILD'), BOARD.temple]
      .filter((t) => t !== here)
      .sort((a, b) => fwd(here, a) - fwd(here, b))[0];
    if (dest !== undefined) push(s, placeMove({ mover: f.by, tile: dest, trigger: true }));
  },
  'WANDS_12:R': (s, f) => push(s, backMove(f.by, 3, false)),
  'WANDS_13:U': (s, f) => {
    if (f.stage === 0) {
      const t = pickPlayer(s, f, others(s, f.by), '指定一位玩家，他選擇給你 1 張道具或 1 晶石');
      if (!t) return;
      next(s, f, 1, { t });
      return;
    }
    const t = memS(f, 't');
    if (f.stage === 1) {
      const c = choose(
        s,
        f,
        t,
        `給${nick(s, f.by)} 1 張道具或 1 晶石`,
        either(
          { id: 'ITEM', label: '給 1 張道具', ok: itemsOf(s, t).length > 0 },
          { id: 'CRYSTAL', label: '給 1 晶石', ok: P(s, t).crystals >= 1 },
        ),
      );
      if (c === undefined) return;
      if (c === 'CRYSTAL') transferCrystals(s, t, f.by, 1);
      else next(s, f, 2);
      return;
    }
    const pick = pickItems(s, f, t, t, 1, 1, `選 1 張道具給${nick(s, f.by)}`);
    if (!pick) return;
    for (const id of pick) push(s, gainItem(f.by, `${nick(s, t)}給的`, id));
  },
  'WANDS_13:R': (s, f) => {
    push(s, drink(f.by, 1, '權杖騎士逆位'));
    const rich = autoPick(s, (x) => P(s, x).crystals, 'MAX', '晶石最多');
    if (rich) push(s, drink(rich, 2, '權杖騎士逆位：晶石最多'));
  },
  'WANDS_14:U': (s, f) => {
    const list = alive(s).filter((x) => x !== f.by);
    const idx = f.stage;
    const t = list[idx];
    if (!t) return;
    const c = choose(
      s,
      f,
      t,
      `${nick(s, f.by)}的權杖國王：給他 2 晶石，或喝 1`,
      either(
        { id: 'PAY', label: '給 2 晶石', ok: P(s, t).crystals >= 2 },
        { id: 'DRINK', label: '喝 1', ok: true },
      ),
      'DRINK',
    );
    if (c === undefined) return;
    if (c === 'PAY') transferCrystals(s, t, f.by, 2);
    else push(s, drink(t, 1, '權杖國王'));
    if (idx + 1 < list.length) next(s, f, idx + 1);
  },
  'WANDS_14:R': (s, f) => {
    loseCrystals(s, f.by, 2);
    push(s, drink(f.by, 1, '權杖國王逆位'));
  },

  // ── 錢幣 ──
  'PENTACLES_01:U': (s, f) => gainCrystals(s, f.by, 2),
  'PENTACLES_01:R': (s, f) => void loseCrystals(s, f.by, 2),
  'PENTACLES_02:U': (s, f) => {
    const c = choose(s, f, f.chooser, '三選一', [
      { id: 'C', label: '得 2 晶石' },
      { id: 'H', label: '回 1 生命' },
      { id: 'D', label: '醉意 −1' },
    ]);
    if (c === undefined) return;
    if (c === 'C') gainCrystals(s, f.by, 2);
    else if (c === 'H') heal(s, f.by, 1);
    else sober(s, f.by, 1);
  },
  'PENTACLES_02:R': (s, f) => randomDiscard(s, f.by, 1),
  'PENTACLES_03:U': (s, f) => {
    const t = pickPlayer(s, f, others(s, f.by), '指定一位玩家，你們各抽 1 張道具');
    if (t === undefined) return;
    push(s, gainItem(f.by, '錢幣三'), ...(t ? [gainItem(t, '錢幣三')] : []));
  },
  'PENTACLES_03:R': (s, f) => {
    const t = pickPlayer(s, f, others(s, f.by), '指定一位玩家，你們各失去 2 晶石');
    if (t === undefined) return;
    loseCrystals(s, f.by, 2);
    if (t) loseCrystals(s, t, 2);
  },
  'PENTACLES_04:U': (s, f) => status(s, f.by, 'GUARD_WEALTH', 'NEXT_TURN'),
  'PENTACLES_04:R': (s, f) => void loseCrystals(s, f.by, 2),
  'PENTACLES_05:U': (s, f) => {
    if (P(s, f.by).crystals > 0) loseCrystals(s, f.by, 2);
    else push(s, damage(f.by, 1, null, '錢幣五'));
  },
  'PENTACLES_05:R': (s, f) => {
    const rich = autoPick(s, (x) => P(s, x).crystals, 'MAX', '晶石最多');
    if (!rich || rich === f.by) {
      emit(s, { t: 'TEXT', text: '你就是晶石最多的玩家，效果無效', tone: 'INFO' });
      return;
    }
    transferCrystals(s, rich, f.by, 2);
  },
  'PENTACLES_06:U': (s, f) => {
    const rich = autoPick(s, (x) => P(s, x).crystals, 'MAX', '晶石最多');
    const poor = autoPick(s, (x) => P(s, x).crystals, 'MIN', '晶石最少', rich ? [rich] : []);
    if (rich && poor && rich !== poor) transferCrystals(s, rich, poor, 2);
    gainCrystals(s, f.by, 2);
  },
  'PENTACLES_06:R': (s, f) => {
    const rich = autoPick(s, (x) => P(s, x).crystals, 'MAX', '晶石最多');
    if (rich && rich !== f.by) transferCrystals(s, f.by, rich, 2);
  },
  'PENTACLES_07:U': (s, f) => {
    const c = choose(
      s,
      f,
      f.chooser,
      '放棄下次行動，換得 4 晶石？',
      [
        { id: 'NO', label: '不要' },
        { id: 'YES', label: '放棄下次行動，得 4 晶石' },
      ],
      'NO',
    );
    if (c === undefined) return;
    if (c === 'YES') {
      pause(s, f.by);
      gainCrystals(s, f.by, 4);
    }
  },
  'PENTACLES_07:R': (s, f) => void loseCrystals(s, f.by, 2),
  'PENTACLES_08:U': (s, f) => {
    if (f.stage === 0) {
      const drawn: string[] = [];
      for (let i = 0; i < 2; i++) {
        const id = takeItemFromDeck(s);
        if (!id) break;
        giveItem(s, id, f.by);
        drawn.push(id);
      }
      emit(s, { t: 'DRAW_HIDDEN', deck: 'ITEM', playerId: f.by, remaining: s.decks.item.length });
      if (drawn.length < 2) return;
      next(s, f, 1, { drawn });
      return;
    }
    const drawn = memA(f, 'drawn');
    const c = choose(
      s,
      f,
      f.chooser,
      '抽 2 張道具保留 1 張：選要保留的',
      drawn.map((id) => ({ id, label: itemName(s, id) })),
    );
    if (c === undefined) return;
    for (const id of drawn) if (id !== c) moveCard(s, id, { zone: 'ITEM_DISCARD' });
    if (itemsOf(s, f.by).length > 4) push(s, mk('DISCARD_TO_LIMIT', { playerId: f.by }));
  },
  'PENTACLES_08:R': (s, f) => {
    const pick = pickItems(s, f, f.chooser, f.by, 1, 1, '棄掉 1 張道具');
    if (!pick) return;
    for (const id of pick) moveCard(s, id, { zone: 'ITEM_DISCARD' });
  },
  'PENTACLES_09:U': (s, f) => {
    gainCrystals(s, f.by, 2);
    heal(s, f.by, 1);
  },
  'PENTACLES_09:R': (s, f) => void loseCrystals(s, f.by, 2),
  'PENTACLES_10:U': (s, f) => {
    if (f.stage === 0) {
      gainCrystals(s, f.by, tavernsOf(s, f.by).length);
      next(s, f, 1);
      return;
    }
    const free = BOARD.taverns
      .filter((t) => s.taverns[String(t.id)]?.ownerId === null)
      .map((t) => t.id);
    if (free.length === 0 || s.constellations.active === 'CANCER') return;
    const c = choose(
      s,
      f,
      f.chooser,
      '可用折扣價買下任一間無主酒館',
      [
        { id: 'NONE', label: '不買' },
        ...free.map((t) => ({ id: String(t), label: BOARD.tile(t).name })),
      ],
      'NONE',
    );
    if (c === undefined || c === 'NONE') return;
    push(s, buyTavern(f.by, Number(c), 2));
  },
  'PENTACLES_10:R': (s, f) => {
    const owned = tavernsOf(s, f.by);
    const c = choose(
      s,
      f,
      f.chooser,
      '二選一',
      either(
        { id: 'TAVERN', label: '失去 1 間酒館', ok: owned.length > 0 },
        { id: 'PAY', label: '失去 2 晶石', ok: P(s, f.by).crystals >= 2 },
      ),
    );
    if (c === undefined) return;
    if (c === 'PAY') {
      loseCrystals(s, f.by, 2);
      return;
    }
    push(s, mk('LOSE_TAVERN', { who: f.by, chooser: f.chooser }));
  },
  'PENTACLES_11:U': (s, f) => push(s, marketBuy(f.by, 'FREE_COMMON')),
  'PENTACLES_11:R': (s, f) => void loseCrystals(s, f.by, 2),
  'PENTACLES_12:U': (s, f) => {
    gainCrystals(s, f.by, 2);
    push(s, fwdMove(f.by, 3, true));
  },
  'PENTACLES_12:R': (s, f) => pause(s, f.by),
  'PENTACLES_13:U': (s, f) => {
    heal(s, f.by, 1);
    gainCrystals(s, f.by, 2);
  },
  'PENTACLES_13:R': (s, f) => {
    gainCrystals(s, f.by, 2);
    push(s, drink(f.by, 2, '錢幣皇后逆位'));
  },
  'PENTACLES_14:U': (s, f) => {
    if (s.constellations.active === 'CANCER') {
      emit(s, { t: 'TEXT', text: '巨蟹負面：這段期間沒有人能買酒館', tone: 'INFO' });
      return;
    }
    const list = BOARD.taverns
      .map((t) => t.id)
      .filter((t) => {
        const o = s.taverns[String(t)]?.ownerId;
        return o && o !== f.by && !P(s, o).isGhost && !untargetable(s, o);
      });
    const c = choose(
      s,
      f,
      f.chooser,
      '用折扣價買下一位玩家的一間酒館（他不能拒絕）',
      [
        { id: 'NONE', label: '不買' },
        ...list.map((t) => ({
          id: String(t),
          label: `${BOARD.tile(t).name}（${nick(s, s.taverns[String(t)]?.ownerId ?? '')}）`,
        })),
      ],
      'NONE',
    );
    if (c === undefined || c === 'NONE') return;
    push(s, buyTavern(f.by, Number(c), 2, true));
  },
  'PENTACLES_14:R': (s, f) => {
    if (f.stage === 0) {
      const c = choose(
        s,
        f,
        f.chooser,
        '二選一',
        either(
          { id: 'PAY', label: '失去 2 晶石', ok: P(s, f.by).crystals >= 2 },
          { id: 'ITEMS', label: '棄掉 2 張道具', ok: itemsOf(s, f.by).length >= 2 },
        ),
      );
      if (c === undefined) return;
      if (c === 'PAY') loseCrystals(s, f.by, 2);
      else next(s, f, 1);
      return;
    }
    const pick = pickItems(s, f, f.chooser, f.by, 2, 2, '棄掉 2 張道具');
    if (!pick) return;
    for (const id of pick) moveCard(s, id, { zone: 'ITEM_DISCARD' });
  },
};

export type { Frame };
