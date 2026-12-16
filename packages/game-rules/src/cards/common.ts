/** 卡牌效果共用工具。處理器遇到需要選擇時回傳 undefined（等待回應），呼叫端立即 return。 */
import { itemTemplate } from '@tavern/catalog';
import { again, ask, emit, opt, push, type S } from '../kernel.ts';
import { discardItem, tplOf, itemName } from '../cards-zone.ts';
import type { CardEffectFrame } from '../frames.ts';
import { randInt } from '../rng.ts';
import type { Frame, PlayerId, StatusId } from '../state/types.ts';
import { P, addStatus, alive, extremes, itemsOf, nick, tieBreak, untargetable } from '../util.ts';

export type CF = CardEffectFrame;
export type Handler = (s: S, f: CF) => void;

/** 可指定的其他活人（隱者保護者不能被指定） */
export const others = (s: S, me: PlayerId) =>
  alive(s).filter((x) => x !== me && !untargetable(s, x));

/**
 * 讓做選擇的人指定一位玩家。回傳 PlayerId；沒有合法目標回傳 null；等待回應回傳 undefined。
 * 只能用在處理器的最後一個決策（之後不再 ask），否則請用 stage。
 */
export function pickPlayer(
  s: S,
  f: CF,
  cands: PlayerId[],
  prompt: string,
  allowNone = false,
): PlayerId | null | undefined {
  if (cands.length === 0) {
    emit(s, { t: 'TEXT', text: '沒有可以指定的玩家，效果無效', tone: 'INFO' });
    return null;
  }
  const ans = ask(s, f, {
    responder: f.chooser,
    subject: f.by,
    kind: 'CHOOSE_TARGET_PLAYER',
    prompt,
    options: [
      ...(allowNone ? [opt('NONE', '不指定')] : []),
      ...cands.map((x) => opt(x, nick(s, x), { playerId: x })),
    ],
    ...(allowNone ? { defaultOptionId: 'NONE' } : {}),
  });
  if (!ans) return undefined;
  const id = ans[0] ?? '';
  if (id === 'NONE') return null;
  return cands.includes(id) ? id : (cands[0] ?? null);
}

/** 讓某人從選項中選一個（回傳選項 ID；等待回應回傳 undefined） */
export function choose(
  s: S,
  f: CF,
  responder: PlayerId,
  prompt: string,
  options: { id: string; label: string }[],
  def?: string,
): string | undefined {
  const ans = ask(s, f, {
    responder,
    subject: f.by,
    kind: 'CHOOSE_OPTION',
    prompt,
    options: options.map((o) => opt(o.id, o.label)),
    ...(def ? { defaultOptionId: def } : {}),
  });
  if (!ans) return undefined;
  return ans[0] ?? options[0]?.id ?? '';
}

/** 從某人的道具中選 n 張（min～max）。回傳實例 ID 陣列；等待回應回傳 undefined */
export function pickItems(
  s: S,
  f: CF,
  responder: PlayerId,
  owner: PlayerId,
  min: number,
  max: number,
  prompt: string,
  secret = true,
): string[] | undefined {
  const items = itemsOf(s, owner);
  const hi = Math.min(max, items.length);
  const lo = Math.min(min, hi);
  if (hi === 0) return [];
  const ans = ask(s, f, {
    responder,
    subject: f.by,
    kind: 'CHOOSE_CARDS',
    prompt,
    options: items.map((i) =>
      opt(i, itemName(s, i), { card: { kind: 'ITEM', templateId: tplOf(s, i) } }),
    ),
    pick: { min: lo, max: hi },
    defaultOptionId: lo === 0 ? '' : (items[0] ?? ''),
    secret,
    ...(lo === 1 && hi === 1 && items.length === 1 ? {} : {}),
  });
  if (!ans) return undefined;
  const valid = ans.filter((x) => items.includes(x)).slice(0, hi);
  if (valid.length < lo) return items.slice(0, lo);
  return valid;
}

/** 從一組牌中選剛好 n 張（看 M 選 N） */
export function pickIds(
  s: S,
  f: CF,
  ids: string[],
  n: number,
  prompt: string,
  label: (id: string) => string,
): string[] | undefined {
  if (ids.length <= n) return ids;
  const ans = ask(s, f, {
    responder: f.chooser,
    subject: f.by,
    kind: 'CHOOSE_CARDS',
    prompt,
    options: ids.map((id) => opt(id, label(id))),
    pick: { min: n, max: n },
    defaultOptionId: ids[0] ?? '',
    peek: true,
  });
  if (!ans) return undefined;
  const valid = [...new Set(ans.filter((x) => ids.includes(x)))].slice(0, n);
  return valid.length === n ? valid : ids.slice(0, n);
}

/** 下一階段 */
export function next(s: S, f: CF, stage: number, mem: CF['mem'] = {}): void {
  push(s, again(f, { stage, mem: { ...(f.mem ?? {}), ...mem } }));
}
export const memS = (f: CF, k: string) => {
  const v = f.mem?.[k];
  return typeof v === 'string' ? v : '';
};
export const memA = (f: CF, k: string) => {
  const v = f.mem?.[k];
  return Array.isArray(v) ? v : [];
};

export function randomDiscard(s: S, who: PlayerId, n: number): void {
  for (let i = 0; i < n; i++) {
    const items = itemsOf(s, who);
    if (items.length === 0) return;
    const id = items[randInt(s, items.length)];
    if (!id) return;
    emit(s, {
      t: 'TEXT',
      text: `${nick(s, who)}隨機棄掉「${itemTemplate(tplOf(s, id)).name}」`,
      tone: 'BAD',
    });
    discardItem(s, id);
  }
}

export function status(
  s: S,
  who: PlayerId,
  st: StatusId,
  until: 'NEXT_TURN' | 'TRIGGER' | 'CONSTELLATION',
  source?: PlayerId,
): void {
  if (P(s, who).isGhost) return;
  const expires =
    until === 'NEXT_TURN'
      ? { kind: 'SUBJECT_NEXT_TURN_START' as const }
      : until === 'CONSTELLATION'
        ? { kind: 'NEXT_CONSTELLATION' as const }
        : { kind: 'ON_TRIGGER' as const };
  addStatus(s, who, st, expires, source);
}

export function pause(s: S, who: PlayerId): void {
  status(s, who, 'PAUSED', 'TRIGGER');
  emit(s, { t: 'TEXT', text: `${nick(s, who)}下次行動暫停`, tone: 'BAD' });
}

/**
 * 自動指定「最多／最少／最高／最低」的玩家（只算活人，通用規則 20）；
 * 符合的人不能成為目標時順延（通用規則 21）。平手擲骰決定。
 */
export function autoPick(
  s: S,
  value: (id: PlayerId) => number,
  dir: 'MAX' | 'MIN',
  what: string,
  exclude: PlayerId[] = [],
): PlayerId | null {
  let pool = alive(s).filter((x) => !untargetable(s, x) && !exclude.includes(x));
  while (pool.length > 0) {
    const best = extremes(s, pool, value, dir);
    if (best.length > 0) return tieBreak(s, best, what);
    pool = [];
  }
  return null;
}

export const isFrame = (x: Frame | null | undefined): x is Frame => !!x;
