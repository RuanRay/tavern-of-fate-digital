/** 數值變化：晶石、生命、醉意、魂火；喝酒、傷害、死亡、復活（設計文件「醉意與斷片」「死亡與亡魂」） */
import { itemTemplate } from '@tavern/catalog';
import { again, opt, ask, defineOp, emit, push, type S } from '../kernel.ts';
import { discardItem, findItem, itemName, moveCard, prefOf, tplOf } from '../cards-zone.ts';
import type { Frame, PlayerId } from '../state/types.ts';
import {
  BOARD,
  P,
  addStatus,
  alive,
  hasStatus,
  isAlive,
  itemsOf,
  majorsOf,
  nick,
  relicOf,
  tavernsOf,
  untargetable,
} from '../util.ts';

function stat(
  s: S,
  id: PlayerId,
  stat: 'HP' | 'DRUNK' | 'CRYSTALS' | 'SOUL_FIRE',
  from: number,
  to: number,
) {
  if (from !== to) emit(s, { t: 'STAT', playerId: id, stat, from, to });
}

export function gainCrystals(s: S, id: PlayerId, n: number): void {
  const p = P(s, id);
  if (p.isGhost || n <= 0) return;
  const from = p.crystals;
  p.crystals += n;
  stat(s, id, 'CRYSTALS', from, p.crystals);
}
/** 失去晶石：有多少算多少（通用規則 1）。回傳實際失去量 */
export function loseCrystals(s: S, id: PlayerId, n: number): number {
  const p = P(s, id);
  const lost = Math.max(0, Math.min(p.crystals, n));
  if (lost > 0) {
    const from = p.crystals;
    p.crystals -= lost;
    stat(s, id, 'CRYSTALS', from, p.crystals);
  }
  return lost;
}
/** steal=true 表示「奪走／偷取」，受錢幣四保護 */
export function transferCrystals(
  s: S,
  from: PlayerId,
  to: PlayerId,
  n: number,
  steal = false,
): number {
  if (steal && hasStatus(s, from, 'GUARD_WEALTH')) {
    emit(s, { t: 'TEXT', text: `${nick(s, from)}緊握晶石，不會被奪走`, tone: 'INFO' });
    return 0;
  }
  const moved = loseCrystals(s, from, n);
  const tp = P(s, to);
  if (moved > 0 && !tp.isGhost) {
    const before = tp.crystals;
    tp.crystals += moved;
    stat(s, to, 'CRYSTALS', before, tp.crystals);
  }
  return moved;
}
export function heal(s: S, id: PlayerId, n: number): void {
  const p = P(s, id);
  if (p.isGhost || n <= 0) return;
  const from = p.hp;
  p.hp = Math.min(p.maxHp, p.hp + n);
  stat(s, id, 'HP', from, p.hp);
}
export function sober(s: S, id: PlayerId, n: number): void {
  const p = P(s, id);
  if (p.isGhost) return;
  const from = p.drunkenness;
  p.drunkenness = Math.max(0, p.drunkenness - n);
  stat(s, id, 'DRUNK', from, p.drunkenness);
}
export function setDrunk(s: S, id: PlayerId, v: number): void {
  const p = P(s, id);
  if (p.isGhost) return;
  const from = p.drunkenness;
  p.drunkenness = v;
  stat(s, id, 'DRUNK', from, v);
}
/** 亡魂得到魂火；天蠍正面加倍（死亡時換到的除外），上限 12 */
export function gainSoulFire(s: S, id: PlayerId, n: number, fromDeath = false): void {
  const p = P(s, id);
  if (!p.isGhost || n <= 0) return;
  const amount = !fromDeath && s.constellations.active === 'SCORPIO' ? n * 2 : n;
  const from = p.soulFire;
  p.soulFire = Math.min(12, p.soulFire + amount);
  stat(s, id, 'SOUL_FIRE', from, p.soulFire);
}

const HERB = 'ITEM_15_HANGOVER_HERB';
const BILL = 'ITEM_28_DRUNKARDS_BILL';

/** 處女負面：每使用一張道具喝 1，在道具效果結算完後才喝（push 在道具效果之後） */
export function virgoDrinkFrame(s: S, id: PlayerId): Frame | null {
  return s.constellations.active === 'VIRGO'
    ? drinkOp({ target: id, amount: 1, noChain: false, reason: '處女負面：使用道具' })
    : null;
}

export interface DrinkFrame extends Frame {
  op: 'DRINK';
  target: PlayerId;
  amount: number;
  noChain: boolean;
  reason: string;
  /** 已處理過反應道具（例如醉鬼的帳單轉來的） */
  reacted?: boolean;
  billTarget?: string;
}

export const drinkOp = defineOp<DrinkFrame>('DRINK', (s, f) => {
  const p = P(s, f.target);
  if (p.isGhost) return;
  let amount = Math.max(0, f.amount);
  if (hasStatus(s, f.target, 'NO_DRINK') && amount > 0) {
    emit(s, { t: 'TEXT', text: `${p.nickname}的酒被取消了（聖杯國王）`, tone: 'GOOD' });
    return;
  }
  if (relicOf(s, f.target) === 'MORNINGSTAR_CHALICE' && amount > 0) amount -= 1;
  if (amount > 0 && !f.reacted) {
    const herb = findItem(s, f.target, HERB);
    const bill = findItem(s, f.target, BILL);
    const billTargets = alive(s).filter((x) => x !== f.target && !untargetable(s, x));
    const usable: { id: string; tpl: string }[] = [];
    if (herb && prefOf(s, f.target, HERB) !== 'NEVER') usable.push({ id: herb, tpl: HERB });
    if (bill && billTargets.length > 0 && prefOf(s, f.target, BILL) !== 'NEVER')
      usable.push({ id: bill, tpl: BILL });
    if (usable.length > 0) {
      let choice: string;
      const autoHerb = herb && prefOf(s, f.target, HERB) === 'AUTO_USE';
      const autoBill = bill && billTargets.length > 0 && prefOf(s, f.target, BILL) === 'AUTO_USE';
      const asks = usable.filter((u) => prefOf(s, f.target, u.tpl) === 'ASK');
      if (autoHerb) choice = HERB;
      else if (autoBill && asks.length === 0) choice = BILL;
      else if (asks.length === 0) choice = 'NONE';
      else {
        const ans = ask(s, f, {
          responder: f.target,
          kind: 'REACTION_ITEM_WINDOW',
          prompt: `你要喝 ${amount}，要使用反應道具嗎？`,
          options: [
            opt('NONE', '不使用'),
            ...usable.map((u) =>
              opt(u.tpl, itemTemplate(u.tpl).name, {
                card: { kind: 'ITEM' as const, templateId: u.tpl },
              }),
            ),
          ],
          defaultOptionId: 'NONE',
          secret: true,
        });
        if (!ans) return;
        choice = ans[0] ?? 'NONE';
      }
      if (choice === HERB && herb) {
        discardItem(s, herb);
        emit(s, { t: 'ITEM_USED', playerId: f.target, templateId: HERB });
        emit(s, { t: 'TEXT', text: `${p.nickname}用解酒草少喝 2`, tone: 'GOOD' });
        // 處女負面的那杯在道具結算完後另外喝，不會被同一張解酒草減掉
        const v = virgoDrinkFrame(s, f.target);
        if (v) push(s, v);
        applyDrink(s, f.target, Math.max(0, amount - 2), f.noChain, f.reason);
        return;
      }
      if (choice === BILL && bill) {
        const ans2 =
          f.billTarget ??
          ask(s, again(f), {
            responder: f.target,
            kind: 'CHOOSE_TARGET_PLAYER',
            prompt: `醉鬼的帳單：指定誰代你喝 ${amount}`,
            options: billTargets.map((x) => opt(x, nick(s, x), { playerId: x })),
            secret: true,
          })?.[0];
        if (!ans2) {
          // 等指定代喝對象：記住已選帳單
          if (s.pending?.kind === 'DECISION') {
            s.pending.frame = { ...again(f), op: 'DRINK_BILL_TARGET', amount, billItem: bill };
          }
          return;
        }
        useBill(s, f, bill, ans2, amount);
        return;
      }
    }
  }
  applyDrink(s, f.target, amount, f.noChain, f.reason);
});

function useBill(s: S, f: DrinkFrame, bill: string, target: PlayerId, amount: number) {
  discardItem(s, bill);
  emit(s, { t: 'ITEM_USED', playerId: f.target, templateId: BILL });
  emit(s, {
    t: 'TEXT',
    text: `${nick(s, f.target)}用醉鬼的帳單，改由${nick(s, target)}代喝 ${amount}`,
    tone: 'INFO',
  });
  const v = virgoDrinkFrame(s, f.target);
  push(
    s,
    drinkOp({ target, amount, noChain: f.noChain, reason: '代喝', reacted: false }),
    ...(v ? [v] : []),
  );
}

interface BillTargetFrame extends Frame {
  op: 'DRINK_BILL_TARGET';
  target: PlayerId;
  amount: number;
  noChain: boolean;
  reason: string;
  billItem: string;
}
defineOp<BillTargetFrame>('DRINK_BILL_TARGET', (s, f) => {
  const target = f.answer?.[0];
  if (!target || !findItem(s, f.target, BILL)) {
    applyDrink(s, f.target, f.amount, f.noChain, f.reason);
    return;
  }
  useBill(s, { ...f, op: 'DRINK', reacted: true } as DrinkFrame, f.billItem, target, f.amount);
});

export function applyDrink(
  s: S,
  id: PlayerId,
  amount: number,
  noChain: boolean,
  reason: string,
): void {
  const p = P(s, id);
  if (p.isGhost || amount <= 0) return;
  const from = p.drunkenness;
  p.drunkenness = Math.min(5, p.drunkenness + amount);
  stat(s, id, 'DRUNK', from, p.drunkenness);
  const st = s.stats.perPlayer[id];
  if (st) st.drinks += amount;
  emit(s, { t: 'DRINK', playerId: id, amount });
  if (reason) emit(s, { t: 'TEXT', text: `${p.nickname}喝 ${amount}（${reason}）`, tone: 'BAD' });
  // 戀人：一人喝時另一人陪喝 1，不再引發陪喝（通用規則 12）
  if (!noChain) {
    const ally = p.statuses.find((x) => x.statusId === 'ALLY')?.sourcePlayerId;
    if (ally && isAlive(s, ally))
      push(s, drinkOp({ target: ally, amount: 1, noChain: true, reason: '戀人陪喝' }));
  }
}

export interface DamageFrame extends Frame {
  op: 'DAMAGE';
  target: PlayerId;
  amount: number;
  by: PlayerId | null;
  minHp?: number;
  reason: string;
}
export const damageOp = defineOp<DamageFrame>('DAMAGE', (s, f) => {
  const p = P(s, f.target);
  if (p.isGhost) return;
  const amount = Math.max(0, f.amount);
  if (amount === 0) return;
  const from = p.hp;
  let to = from - amount;
  if (f.minHp !== undefined) to = Math.max(Math.min(f.minHp, from), to);
  p.hp = Math.max(0, to);
  stat(s, f.target, 'HP', from, p.hp);
  if (f.reason)
    emit(s, {
      t: 'TEXT',
      text: `${p.nickname}失去 ${from - p.hp} 生命（${f.reason}）`,
      tone: 'BAD',
    });
  if (p.hp <= 0) {
    const doll = findItem(s, f.target, 'ITEM_33_SUBSTITUTE_DOLL');
    if (doll) {
      discardItem(s, doll);
      p.hp = 1;
      stat(s, f.target, 'HP', 0, 1);
      emit(s, { t: 'ITEM_USED', playerId: f.target, templateId: 'ITEM_33_SUBSTITUTE_DOLL' });
      emit(s, { t: 'TEXT', text: `替身人偶替${p.nickname}擋下死亡，留 1 生命`, tone: 'GOOD' });
      return;
    }
    push(s, deathOp({ target: f.target, by: f.by, step: 0 }));
  }
});

const SOUL_BY_RARITY = { COMMON: 1, RARE: 1, EPIC: 2, LEGENDARY: 2 } as const;

export interface DeathFrame extends Frame {
  op: 'DEATH';
  target: PlayerId;
  by: PlayerId | null;
  step: number;
  discard?: string;
}
export const deathOp = defineOp<DeathFrame>('DEATH', (s, f) => {
  const p = P(s, f.target);
  if (p.isGhost) return;
  const id = f.target;
  // 步驟 1：先自選 1 張道具棄掉
  const items = itemsOf(s, id);
  if (f.step === 0 && items.length > 0 && !f.discard) {
    const ans = ask(s, f, {
      responder: id,
      kind: 'CHOOSE_CARDS',
      prompt: '你死了。先選 1 張道具棄掉（不換魂火），其餘依等級換魂火，亡魂道具留在手上',
      options: items.map((i) =>
        opt(i, itemName(s, i), { card: { kind: 'ITEM', templateId: tplOf(s, i) } }),
      ),
      secret: true,
    });
    if (!ans) return;
    push(s, again(f, { step: 1, discard: ans[0] ?? '' }));
    return;
  }
  // 遺囑：保留 1 間酒館
  const will = findItem(s, id, 'ITEM_38_LAST_WILL');
  const owned = tavernsOf(s, id);
  let keep: number | null = null;
  if (will && owned.length > 0 && f.discard !== will) {
    const ans =
      f.step === 2
        ? f.answer
        : ask(s, again(f, { step: 2 }), {
            responder: id,
            kind: 'CHOOSE_TARGET_TILE',
            prompt: '遺囑：選 1 間酒館保留',
            options: owned.map((t) => opt(String(t), BOARD.tile(t).name, { tileId: t })),
          });
    if (!ans) {
      if (s.pending?.kind === 'DECISION') s.pending.frame = again(f, { step: 2 });
      return;
    }
    keep = Number(ans[0]);
  }
  // 晶石
  const crystals = p.crystals;
  if (f.by && f.by !== id && isAlive(s, f.by)) {
    const half = Math.floor(crystals / 2);
    transferCrystals(s, id, f.by, half);
  }
  loseCrystals(s, id, p.crystals);
  // 酒館
  for (const t of owned) {
    const tv = s.taverns[String(t)];
    if (!tv) continue;
    if (t === keep) {
      tv.willProtected = true;
      continue;
    }
    tv.ownerId = null;
    tv.willProtected = false;
    emit(s, { t: 'TAVERN', tileId: t, ownerId: null });
  }
  if (will && keep !== null) {
    discardItem(s, will);
    emit(s, { t: 'ITEM_USED', playerId: id, templateId: 'ITEM_38_LAST_WILL' });
  }
  // 聖物掉落
  const relic = relicOf(s, id);
  if (relic) {
    moveCard(s, relic, { zone: 'RELIC_DROPPED', tileId: p.tileId, switchesElapsed: 0 });
    s.relics[relic].escortMode = null;
    s.relics[relic].passedTempleCheckpoint = false;
    emit(s, { t: 'RELIC', relicId: relic, change: 'DROPPED', playerId: id, tileId: p.tileId });
  }
  // 手牌換魂火
  let soul = 0;
  const majors = majorsOf(s, id);
  let convertedMajor = false;
  for (const m of majors) {
    const t = s.tarot[m];
    if (!t) continue;
    if (t.templateId === 'MAJOR_20_JUDGEMENT') {
      t.isPublic = true;
      continue;
    }
    convertedMajor = true;
    emit(s, {
      t: 'TAROT',
      drawerId: id,
      templateId: t.templateId,
      orientation: t.orientation,
      deck: 'MAJOR',
    });
    moveCard(s, m, { zone: 'MAJOR_DISCARD' });
  }
  if (convertedMajor) soul += 4;
  let itemSoul = 0;
  for (const i of itemsOf(s, id)) {
    const tpl = itemTemplate(tplOf(s, i));
    if (i === f.discard) {
      discardItem(s, i);
      continue;
    }
    if (tpl.category === 'GHOST') continue;
    itemSoul += SOUL_BY_RARITY[tpl.rarity];
    discardItem(s, i);
  }
  soul += Math.min(3, itemSoul);
  soul = Math.min(4, soul);
  // 成為亡魂
  const hpFrom = p.hp;
  p.hp = 0;
  stat(s, id, 'HP', hpFrom, 0);
  setDrunk(s, id, 0);
  p.isGhost = true;
  p.statuses = [];
  p.ghostActionCount = 0;
  p.soulFire = 0;
  gainSoulFire(s, id, soul, true);
  for (const other of s.turnOrder) {
    const o = P(s, other);
    o.statuses = o.statuses.filter(
      (x) =>
        !(x.sourcePlayerId === id && ['ALLY', 'DIVINE_JUDGEMENT', 'RUMOR'].includes(x.statusId)),
    );
  }
  const st = s.stats.perPlayer[id];
  if (st) st.deaths += 1;
  emit(s, { t: 'DEATH', playerId: id });
  emit(s, { t: 'TEXT', text: `${p.nickname}死了，成為亡魂（魂火 ${p.soulFire}）`, tone: 'BAD' });
  updateEliminationCandidate(s);
});

/** 淘汰勝利候選人（規格書 §6.6）：其他所有玩家同時是亡魂 */
export function updateEliminationCandidate(s: S): void {
  const living = alive(s);
  if (living.length === 1 && s.turnOrder.length > 1) {
    if (s.eliminationCandidateId !== living[0]) s.eliminationCandidateId = living[0] ?? null;
  } else s.eliminationCandidateId = null;
}

export interface ReviveFrame extends Frame {
  op: 'REVIVE';
  target: PlayerId;
  step: number;
}
/** 復活：回起點，生命 4、晶石 5、醉意 2、魂火 0，不領起點收入，技能重置；冥河渡資照牌面兌換 */
export const reviveOp = defineOp<ReviveFrame>('REVIVE', (s, f) => {
  const p = P(s, f.target);
  if (f.step === 0) {
    if (!p.isGhost) return;
    p.isGhost = false;
    const sf = p.soulFire;
    p.soulFire = 0;
    stat(s, f.target, 'SOUL_FIRE', sf, 0);
    p.hp = Math.min(4, p.maxHp);
    stat(s, f.target, 'HP', 0, p.hp);
    p.crystals = 5;
    stat(s, f.target, 'CRYSTALS', 0, 5);
    p.drunkenness = 2;
    stat(s, f.target, 'DRUNK', 0, 2);
    p.skillUsedThisLap = false;
    p.bardSongUsesThisLap = 0;
    p.ghostActionCount = 0;
    const from = p.tileId;
    p.tileId = BOARD.start;
    if (from !== BOARD.start)
      emit(s, { t: 'MOVE', playerId: f.target, path: [BOARD.start], kind: 'PLACE' });
    emit(s, { t: 'REVIVE', playerId: f.target });
    emit(s, { t: 'TEXT', text: `${p.nickname}復活了！回到起點`, tone: 'GOOD' });
    updateEliminationCandidate(s);
    // 遺囑酒館：復活後仍歸本人，恢復收租
    for (const t of tavernsOf(s, f.target)) {
      const tv = s.taverns[String(t)];
      if (tv) tv.willProtected = false;
    }
  }
  const fare = findItem(s, f.target, 'ITEM_42_STYX_FARE');
  if (fare) {
    const ans = ask(s, { ...f, step: 1 } as Frame, {
      responder: f.target,
      kind: 'CHOOSE_OPTION',
      prompt: '冥河渡資：復活時兌換',
      options: [opt('CRYSTALS', '換 4 晶石'), opt('HP', '換 2 生命')],
    });
    if (!ans) {
      if (s.pending?.kind === 'DECISION') s.pending.frame = again(f, { step: 1 });
      return;
    }
    discardItem(s, fare);
    emit(s, { t: 'ITEM_USED', playerId: f.target, templateId: 'ITEM_42_STYX_FARE' });
    if (ans[0] === 'HP') heal(s, f.target, 2);
    else gainCrystals(s, f.target, 4);
    push(s, reviveOp({ target: f.target, step: 1 }));
  }
});

export { addStatus };
