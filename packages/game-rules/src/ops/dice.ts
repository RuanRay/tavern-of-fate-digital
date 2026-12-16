/**
 * 擲骰視窗（規格書 §6.3、設計文件「道具使用細則」）：擲骰前道具 → 擲骰 → 擲骰後一輪。
 * 結果以 results 注入接續的效果框（then），不依賴 s.dice 之後仍存在。
 */
import { itemTemplate } from '@tavern/catalog';
import type { DieType } from '@tavern/protocol';
import { again, ask, defineOp, emit, opt, push, type S } from '../kernel.ts';
import { discardItem, findItem, prefOf, tplOf } from '../cards-zone.ts';
import { dieMax, flip, isMax } from '../dice-math.ts';
import { rollDie } from '../rng.ts';
import type { DiceRoll, DiceWindow, Frame, PlayerId } from '../state/types.ts';
import { P, alive, clockwiseFrom, isAlive, itemsOf, nick } from '../util.ts';
import { drinkOp, gainCrystals, sober, virgoDrinkFrame } from './stats.ts';

export interface DiceResult {
  rollerId: PlayerId;
  moverId: PlayerId;
  die: DieType;
  raw: number;
  final: number;
}

const PRE = {
  TWIN: 'ITEM_01_TWIN_DIE',
  GIANT: 'ITEM_04_GIANT_DIE',
  CRIT: 'ITEM_05_CRIT_DIE',
  DWARF: 'ITEM_08_DWARF_DIE',
  DECREE: 'ITEM_12_DECREE_DIE',
  ROYAL: 'ITEM_13_ROYAL_DIE',
} as const;
const POST = {
  LEAD: 'ITEM_02_LEAD_DIE',
  REROLL: 'ITEM_03_FATE_REROLL',
  SOBER: 'ITEM_06_SOBER_DIE',
  FLIP: 'ITEM_09_FLIP_DIE',
  CURSE: 'ITEM_10_CURSE_DIE',
  PUSH: 'ITEM_11_PUSH_DIE',
  THIEF: 'ITEM_14_LUCK_THIEF_DIE',
} as const;
const AMULET = 'ITEM_07_AMULET_DIE';
const PRE_SET = new Set<string>(Object.values(PRE));
const POST_SET = new Set<string>(Object.values(POST));

export interface DiceStartFrame extends Frame {
  op: 'DICE_START';
  purpose: DiceWindow['purpose'];
  rollers: { rollerId: PlayerId; moverId: PlayerId }[];
  starter: PlayerId;
  comparison: boolean;
  /** 騙子骰：只能用自己的擲骰前道具 */
  ownPreOnly?: boolean;
  /** 不能使用任何骰子道具（決定小遊戲、平手擲 D8） */
  noItems?: boolean;
  then: Frame;
}

const W = (s: S): DiceWindow => {
  if (!s.dice) throw new Error('擲骰視窗不存在');
  return s.dice;
};
const R = (s: S, i: number): DiceRoll => {
  const r = W(s).rolls[i];
  if (!r) throw new Error(`沒有第 ${i} 顆骰`);
  return r;
};

export const diceStart = defineOp<DiceStartFrame>('DICE_START', (s, f) => {
  s.seq.dice += 1;
  s.dice = {
    id: `r${s.seq.dice}`,
    purpose: f.purpose,
    comparison: f.comparison,
    rolls: f.rollers.map((r) => ({
      rollerId: r.rollerId,
      moverId: r.moverId,
      die: 'D8',
      raw: null,
      final: null,
      steps: [],
      preUsedBy: [],
      postUsedBy: [],
      royal: false,
      decree: false,
      twin: false,
      crit: false,
      cancelled: [],
    })),
    stage: 'PRE_ROLL',
    postOrder: clockwiseFrom(s, f.starter).filter((x) => isAlive(s, x)),
    postIndex: 0,
    starterId: f.starter,
  };
  const n = f.rollers.length;
  const frames: Frame[] = [];
  if (!f.noItems)
    for (let i = 0; i < n; i++)
      frames.push(dicePre({ i, sub: 'OWN', j: 0, ownPreOnly: f.ownPreOnly ?? false }));
  for (let i = 0; i < n; i++) frames.push(diceRoll({ i, stage: 0 }));
  if (!f.noItems) frames.push(dicePost({ k: 0, ownPreOnly: f.ownPreOnly ?? false }));
  frames.push(diceFinish({ then: f.then }));
  push(s, ...frames);
});

/** 這位玩家此刻可用的擲骰前道具 */
function preItems(s: S, pid: PlayerId, roll: DiceRoll, own: boolean): string[] {
  if (!isAlive(s, pid)) return [];
  return itemsOf(s, pid).filter((i) => {
    const t = tplOf(s, i);
    if (!PRE_SET.has(t) || prefOf(s, pid, t) === 'NEVER') return false;
    if (!own) return t === PRE.DWARF;
    // 謠言：替他人擲骰時只能用對象為「他人」或「任何人」的道具（擲骰前只有侏儒骰）
    if (roll.rollerId !== roll.moverId) return t === PRE.DWARF;
    return true;
  });
}

interface DicePreFrame extends Frame {
  op: 'DICE_PRE';
  i: number;
  sub: 'OWN' | 'DWARF';
  j: number;
  ownPreOnly: boolean;
}
const dicePre = defineOp<DicePreFrame>('DICE_PRE', (s, f) => {
  const roll = R(s, f.i);
  if (f.sub === 'OWN') {
    const chooser = roll.rollerId;
    const items = preItems(s, chooser, roll, true);
    if (items.length > 0) {
      const ans = ask(s, f, {
        responder: chooser,
        kind: 'DICE_ITEM_WINDOW',
        prompt: '擲骰前：要使用骰子道具嗎？',
        options: [opt('NONE', '不使用'), ...uniqueTpl(s, items).map((i) => itemOpt(s, i))],
        defaultOptionId: 'NONE',
        secret: true,
      });
      if (!ans) return;
      if (ans[0] && ans[0] !== 'NONE') applyPre(s, f.i, chooser, ans[0]);
    }
    if (!f.ownPreOnly && !roll.royal)
      push(s, dicePre({ i: f.i, sub: 'DWARF', j: 0, ownPreOnly: false }));
    return;
  }
  // 其他人的侏儒骰，依順時針從擲骰者的下一位開始
  const others = clockwiseFrom(s, roll.rollerId, false).filter((x) => isAlive(s, x));
  const pid = others[f.j];
  if (!pid || roll.royal) return;
  const items = preItems(s, pid, roll, false);
  if (items.length > 0 && !roll.preUsedBy.includes(pid)) {
    const ans = ask(s, f, {
      responder: pid,
      kind: 'DICE_ITEM_WINDOW',
      prompt: `${nick(s, roll.rollerId)}要擲骰：要對這次擲骰使用侏儒骰（改擲 D4）嗎？`,
      options: [opt('NONE', '不使用'), itemOpt(s, items[0] ?? '')],
      defaultOptionId: 'NONE',
      secret: true,
    });
    if (!ans) return;
    if (ans[0] && ans[0] !== 'NONE') applyPre(s, f.i, pid, ans[0]);
  }
  push(s, again(f, { j: f.j + 1 }));
});

function uniqueTpl(s: S, ids: string[]): string[] {
  const seen = new Set<string>();
  return ids.filter((i) => {
    const t = tplOf(s, i);
    if (seen.has(t)) return false;
    seen.add(t);
    return true;
  });
}
const itemOpt = (s: S, id: string) =>
  opt(id, itemTemplate(tplOf(s, id)).name, {
    detail: itemTemplate(tplOf(s, id)).text,
    card: { kind: 'ITEM', templateId: tplOf(s, id) },
  });

function useItem(s: S, pid: PlayerId, id: string): string {
  const tpl = tplOf(s, id);
  discardItem(s, id);
  emit(s, { t: 'ITEM_USED', playerId: pid, templateId: tpl });
  const v = virgoDrinkFrame(s, pid);
  if (v) push(s, v);
  return tpl;
}

function applyPre(s: S, i: number, pid: PlayerId, itemId: string): void {
  const roll = R(s, i);
  const tpl = useItem(s, pid, itemId);
  roll.preUsedBy.push(pid);
  const name = itemTemplate(tpl).name;
  roll.steps.push(`${nick(s, pid)}：${name}`);
  if (tpl === PRE.GIANT) roll.die = 'D12';
  if (tpl === PRE.DWARF) roll.die = 'D4';
  if (tpl === PRE.TWIN) roll.twin = true;
  if (tpl === PRE.CRIT) roll.crit = true;
  if (tpl === PRE.DECREE) roll.decree = true;
  if (tpl === PRE.ROYAL) roll.royal = true;
}

interface DiceRollFrame extends Frame {
  op: 'DICE_ROLL';
  i: number;
  stage: number;
  a?: number;
  b?: number;
}
const diceRoll = defineOp<DiceRollFrame>('DICE_ROLL', (s, f) => {
  const roll = R(s, f.i);
  const max = dieMax(roll.die);
  if (roll.decree) {
    const ans = ask(s, f, {
      responder: roll.rollerId,
      kind: 'CHOOSE_OPTION',
      prompt: `欽定骰：直接指定 1～${max}`,
      options: Array.from({ length: max }, (_, k) => opt(String(k + 1), String(k + 1))),
      secret: true,
    });
    if (!ans) return;
    roll.raw = Number(ans[0]);
    roll.final = roll.raw;
    roll.steps.push(`欽定為 ${roll.raw}`);
    return;
  }
  if (roll.twin) {
    const a = f.a ?? rollDie(s, roll.die);
    const b = f.b ?? rollDie(s, roll.die);
    const fr = f.a === undefined ? again(f, { a, b }) : f;
    const ans = ask(s, fr, {
      responder: roll.rollerId,
      kind: 'CHOOSE_OPTION',
      prompt: `雙生骰：擲出 ${a} 和 ${b}，選一個`,
      options:
        a === b
          ? [opt(String(a), String(a))]
          : [opt(String(a), String(a)), opt(String(b), String(b))],
      defaultOptionId: String(Math.max(a, b)),
    });
    if (!ans) return;
    roll.raw = Number(ans[0]);
    roll.final = roll.raw;
    roll.steps.push(`雙生骰 ${a}、${b} 選 ${roll.raw}`);
    return;
  }
  const first = rollDie(s, roll.die);
  let total = first;
  if (roll.crit) {
    let last = first;
    for (let k = 0; k < 2 && isMax(last, roll.die); k++) {
      last = rollDie(s, roll.die);
      total += last;
      roll.steps.push(`爆擊加擲 ${last}`);
    }
  }
  roll.raw = first;
  roll.final = total;
});

/** 擲骰後道具能作用的骰（依道具對象限制；王權骰的骰別人不能動） */
function postTargets(s: S, pid: PlayerId, tpl: string): number[] {
  const w = W(s);
  const out: number[] = [];
  w.rolls.forEach((r, idx) => {
    if (r.royal && r.rollerId !== pid) return;
    const mine = r.rollerId === pid && r.moverId === pid;
    const t = itemTemplate(tpl).target;
    if (tpl === POST.THIEF) {
      if (!w.comparison || mine) return;
      if (!w.rolls.some((x) => x.rollerId === pid)) return;
      out.push(idx);
      return;
    }
    if (t === 'SELF' && !mine) return;
    if (t === 'OTHERS' && mine) return;
    out.push(idx);
  });
  return out;
}

interface DicePostFrame extends Frame {
  op: 'DICE_POST';
  k: number;
  ownPreOnly: boolean;
}
const dicePost = defineOp<DicePostFrame>('DICE_POST', (s, f) => {
  const w = W(s);
  w.stage = 'POST_ROLL';
  const pid = w.postOrder[f.k];
  if (!pid) return;
  const next = () => push(s, dicePost({ k: f.k + 1, ownPreOnly: f.ownPreOnly }));
  // 騙子骰：擲骰後的骰子道具不能用
  if (f.ownPreOnly || !isAlive(s, pid)) return next();
  const options = [];
  for (const id of uniqueTpl(
    s,
    itemsOf(s, pid).filter((i) => POST_SET.has(tplOf(s, i))),
  )) {
    const tpl = tplOf(s, id);
    if (prefOf(s, pid, tpl) === 'NEVER') continue;
    for (const idx of postTargets(s, pid, tpl)) {
      const r = w.rolls[idx];
      if (!r) continue;
      const who =
        w.rolls.length > 1 || r.rollerId !== pid
          ? `（${nick(s, r.moverId)}的骰：${r.final}）`
          : `（目前 ${r.final}）`;
      options.push(
        opt(`${id}|${idx}`, `${itemTemplate(tpl).name}${who}`, {
          detail: itemTemplate(tpl).text,
          card: { kind: 'ITEM', templateId: tpl },
        }),
      );
    }
  }
  if (options.length === 0) return next();
  const ans = ask(s, f, {
    responder: pid,
    kind: 'DICE_ITEM_WINDOW',
    prompt: '擲骰後：要使用骰子道具嗎？',
    options: [opt('NONE', '不使用'), ...options],
    defaultOptionId: 'NONE',
    secret: true,
  });
  if (!ans) return;
  next();
  const choice = ans[0] ?? 'NONE';
  if (choice === 'NONE') return;
  const [itemId = '', idxStr = '0'] = choice.split('|');
  push(s, dicePostApply({ pid, itemId, idx: Number(idxStr), stage: 0 }));
});

interface DicePostApplyFrame extends Frame {
  op: 'DICE_POST_APPLY';
  pid: PlayerId;
  itemId: string;
  idx: number;
  stage: number;
}
const dicePostApply = defineOp<DicePostApplyFrame>('DICE_POST_APPLY', (s, f) => {
  const w = W(s);
  const r = w.rolls[f.idx];
  if (!r || r.final === null || r.raw === null) return;
  const tpl = tplOf(s, f.itemId);
  // 護符骰：被別人動手腳的擲骰者可以取消（每次擲骰限 1 張）
  const victim = r.rollerId;
  if (f.stage === 0 && victim !== f.pid) {
    const amulet = findItem(s, victim, AMULET);
    if (amulet && prefOf(s, victim, AMULET) !== 'NEVER' && !r.postUsedBy.includes(victim)) {
      const ans = ask(s, f, {
        responder: victim,
        kind: 'REACTION_ITEM_WINDOW',
        prompt: `有人對你的擲骰使用了「${itemTemplate(tpl).name}」，要用護符骰取消嗎？`,
        options: [
          opt('NONE', '不使用'),
          opt(amulet, '護符骰', { card: { kind: 'ITEM', templateId: AMULET } }),
        ],
        defaultOptionId: 'NONE',
        secret: true,
      });
      if (!ans) return;
      if (ans[0] === amulet) {
        useItem(s, f.pid, f.itemId);
        useItem(s, victim, amulet);
        r.postUsedBy.push(victim);
        r.steps.push(`${nick(s, f.pid)}：${itemTemplate(tpl).name}（被護符骰取消）`);
        return;
      }
    }
  }
  if (tpl === POST.LEAD && f.stage < 2) {
    const ans = ask(s, { ...f, stage: 1, answer: f.stage === 1 ? f.answer : undefined } as Frame, {
      responder: f.pid,
      kind: 'CHOOSE_OPTION',
      prompt: `鉛心骰：目前 ${r.final}，要 +1 還是 −1？`,
      options: [
        opt('PLUS', `+1（${r.final + 1}）`),
        opt('MINUS', `−1（${Math.max(1, r.final - 1)}）`),
      ],
      secret: true,
    });
    if (!ans) return;
    push(s, dicePostApply({ ...f, stage: 2, answer: ans }));
    return;
  }
  useItem(s, f.pid, f.itemId);
  r.postUsedBy.push(f.pid);
  const before = r.final;
  const name = itemTemplate(tpl).name;
  switch (tpl) {
    case POST.LEAD:
      r.final = f.answer?.[0] === 'PLUS' ? r.final + 1 : Math.max(1, r.final - 1);
      break;
    case POST.SOBER:
      r.final = Math.max(1, r.final - 1);
      sober(s, f.pid, 1);
      break;
    case POST.REROLL: {
      const v = rollDie(s, r.die);
      r.raw = v;
      r.final = v;
      break;
    }
    case POST.FLIP:
      r.final = flip(r.final, r.die);
      break;
    case POST.CURSE:
      r.final = Math.max(1, r.final - 2);
      break;
    case POST.PUSH:
      r.final += 2;
      break;
    case POST.THIEF: {
      const mineIdx = w.rolls.findIndex((x) => x.rollerId === f.pid);
      const mine = w.rolls[mineIdx];
      if (mine && mine.final !== null) {
        const t = mine.final;
        mine.final = r.final;
        r.final = t;
        mine.steps.push(`盜運骰交換：${t} → ${mine.final}`);
      }
      break;
    }
  }
  r.steps.push(`${nick(s, f.pid)}：${name} ${before} → ${r.final}`);
  emit(s, {
    t: 'TEXT',
    text: `${nick(s, f.pid)}對${nick(s, r.moverId)}的骰子使用「${name}」，${before} → ${r.final}`,
    tone: 'INFO',
    card: { kind: 'ITEM', templateId: tpl },
  });
});

interface DiceFinishFrame extends Frame {
  op: 'DICE_FINISH';
  then: Frame;
}
const diceFinish = defineOp<DiceFinishFrame>('DICE_FINISH', (s, f) => {
  const w = W(s);
  const results: DiceResult[] = w.rolls.map((r) => ({
    rollerId: r.rollerId,
    moverId: r.moverId,
    die: r.die,
    raw: r.raw ?? 1,
    final: Math.max(1, r.final ?? 1),
  }));
  w.rolls.forEach((r, i) => {
    const res = results[i];
    if (res)
      emit(s, {
        t: 'DICE',
        rollerId: r.moverId,
        die: r.die,
        raw: res.raw,
        final: res.final,
        steps: r.steps,
      });
  });
  s.dice = null;
  // 水瓶：任何擲骰擲出 8 得 2 晶石、擲出 1 喝 1（以原本擲出的點數判定）
  const aq: Frame[] = [];
  if (s.constellations.active === 'AQUARIUS') {
    for (const r of results) {
      if (isMax(r.raw, r.die)) gainCrystals(s, r.moverId, 2);
      if (r.raw === 1)
        aq.push(
          drinkOp({ target: r.moverId, amount: 1, noChain: false, reason: '水瓶負面：擲出 1' }),
        );
    }
  }
  push(s, { ...f.then, results }, ...aq);
});

export const alivePlayers = alive;
export { P };
