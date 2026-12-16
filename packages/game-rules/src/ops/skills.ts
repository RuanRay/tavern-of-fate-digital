/** 角色技能（每圈一次，經過或停在起點重置；設計文件「角色」） */
import { ROLE_BY_ID } from '@tavern/catalog';
import { again, ask, defineOp, emit, opt, push, type S } from '../kernel.ts';
import { discardItem, findItem, prefOf } from '../cards-zone.ts';
import { dieMax } from '../dice-math.ts';
import type { SkillFrame } from '../frames.ts';
import type { PlayerId } from '../state/types.ts';
import {
  P,
  addStatus,
  alive,
  clockwiseFrom,
  isAlive,
  nick,
  tavernsOf,
  untargetable,
} from '../util.ts';
import { diceStart, type DiceResult } from './dice.ts';
import { canInitiateDuel, duelBegin } from './duel.ts';
import { gainCrystals, loseCrystals } from './stats.ts';
import { canBeDuelTarget } from './tiles.ts';

const SILENCE = 'ITEM_29_SILENCE_TALISMAN';

const targets = (s: S, me: PlayerId) => alive(s).filter((x) => x !== me && !untargetable(s, x));
const duelTargets = (s: S, me: PlayerId) =>
  targets(s, me).filter((x) => canBeDuelTarget(s, x, me, false));

/** 技能現在能不能發動；不能時回傳原因 */
export function skillUsableReason(s: S, pid: PlayerId, free = false): string | null {
  const p = P(s, pid);
  if (p.isGhost) return '亡魂的技能失效';
  if (p.skillUsedThisLap && !free) return '本圈已使用（經過或停在起點重置）';
  switch (p.roleId) {
    case 'RANGER':
      return '鷹眼在抽小牌時發動';
    case 'TEMPLAR':
      if (!canInitiateDuel(s, pid)) return '現在不能發起對決';
      return duelTargets(s, pid).length > 0 ? null : '沒有可以對決的對手';
    case 'PRIEST':
    case 'BARD':
      return targets(s, pid).length > 0 ? null : '沒有可以指定的玩家';
    default:
      return null;
  }
}

defineOp<SkillFrame>('SKILL_EFFECT', (s, f) => {
  const p = P(s, f.by);
  const role = ROLE_BY_ID[p.roleId];
  // 階段 0：宣告（台詞），其他人可用沉默符咒取消（視為已使用）
  if (f.stage === 0) {
    p.skillUsedThisLap = true;
    emit(s, {
      t: 'TEXT',
      text: `${p.nickname}：「${role.skillLine}」（${role.skill.name}）`,
      tone: 'INFO',
    });
    push(s, again(f, { stage: 1, mem: { ...(f.mem ?? {}), idx: 0 } }));
    return;
  }
  if (f.stage === 1) {
    const order = clockwiseFrom(s, f.by, false).filter((x) => isAlive(s, x));
    const idx = Number(f.mem?.['idx'] ?? 0);
    const who = order[idx];
    if (!who) {
      push(s, again(f, { stage: 2 }));
      return;
    }
    const talisman = findItem(s, who, SILENCE);
    const pref = talisman ? prefOf(s, who, SILENCE) : 'NEVER';
    let use = false;
    if (talisman && pref === 'AUTO_USE') use = true;
    else if (talisman && pref === 'ASK') {
      const ans = ask(s, f, {
        responder: who,
        subject: f.by,
        kind: 'REACTION_ITEM_WINDOW',
        prompt: `${p.nickname}發動「${role.skill.name}」，要用沉默符咒取消嗎？`,
        options: [
          opt('NO', '不使用'),
          opt('YES', '使用沉默符咒', { card: { kind: 'ITEM', templateId: SILENCE } }),
        ],
        defaultOptionId: 'NO',
        secret: true,
      });
      if (!ans) return;
      use = ans[0] === 'YES';
    }
    if (use && talisman) {
      discardItem(s, talisman);
      emit(s, { t: 'ITEM_USED', playerId: who, templateId: SILENCE });
      emit(s, {
        t: 'TEXT',
        text: `${nick(s, who)}用沉默符咒取消了${p.nickname}的技能`,
        tone: 'BAD',
      });
      return;
    }
    push(s, again(f, { stage: 1, mem: { ...(f.mem ?? {}), idx: idx + 1 } }));
    return;
  }
  // 階段 2：結算技能
  const pick = (cands: PlayerId[], prompt: string): PlayerId | null | undefined => {
    if (cands.length === 0) return null;
    const ans = ask(s, f, {
      responder: f.by,
      kind: 'CHOOSE_TARGET_PLAYER',
      prompt,
      options: cands.map((x) => opt(x, nick(s, x), { playerId: x })),
    });
    if (!ans) return undefined;
    return cands.includes(ans[0] ?? '') ? (ans[0] ?? null) : (cands[0] ?? null);
  };
  switch (p.roleId) {
    case 'TEMPLAR': {
      const t = pick(duelTargets(s, f.by), '裁罪：向任一玩家發起對決（由你選小遊戲）');
      if (!t) return;
      push(
        s,
        duelBegin({
          attacker: f.by,
          defender: t,
          mode: 'NORMAL',
          pick: { kind: 'CHOOSER', playerId: f.by },
          source: '裁罪',
          winnerStealsCrystals: 1,
        }),
      );
      return;
    }
    case 'MERCHANT':
      gainCrystals(s, f.by, tavernsOf(s, f.by).length * 2);
      return;
    case 'GAMBLER': {
      if (f.stage === 2) {
        push(
          s,
          diceStart({
            purpose: 'CARD',
            rollers: [{ rollerId: f.by, moverId: f.by }],
            starter: f.by,
            comparison: false,
            then: again(f, { stage: 3 }),
          }),
        );
        return;
      }
      const r = ((f['results'] ?? []) as DiceResult[])[0];
      if (!r) return;
      if (r.final * 8 <= 3 * dieMax(r.die)) loseCrystals(s, f.by, 3);
      else gainCrystals(s, f.by, 3);
      return;
    }
    case 'PRIEST': {
      const t = pick(targets(s, f.by), '神罰：指定一位玩家（他下次抽塔羅由你偷看並決定轉向）');
      if (!t) return;
      addStatus(s, t, 'DIVINE_JUDGEMENT', { kind: 'ON_TRIGGER' }, f.by);
      emit(s, { t: 'TEXT', text: `${nick(s, t)}受到神罰`, tone: 'INFO' });
      return;
    }
    case 'BARD': {
      const t = pick(targets(s, f.by), '謠言：指定一位玩家（他下次的移動骰由你來擲）');
      if (!t) return;
      addStatus(s, t, 'RUMOR', { kind: 'ON_TRIGGER' }, f.by);
      emit(s, { t: 'TEXT', text: `${nick(s, t)}被謠言纏身`, tone: 'INFO' });
      return;
    }
    default:
      return;
  }
});
