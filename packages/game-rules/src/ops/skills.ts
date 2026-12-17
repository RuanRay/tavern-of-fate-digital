/** 角色技能（每圈一次，經過或停在起點重置；設計文件「角色」） */
import { ROLE_BY_ID } from '@tavern/catalog';
import { again, ask, defineOp, emit, opt, push, type S } from '../kernel.ts';
import { discardItem, findItem, prefOf } from '../cards-zone.ts';
import { roleOf } from '../defs/role-def.ts';
import type { SkillFrame } from '../frames.ts';
import type { PlayerId } from '../state/types.ts';
import { P, clockwiseFrom, isAlive, nick } from '../util.ts';

const SILENCE = 'ITEM_29_SILENCE_TALISMAN';

/** 技能現在能不能發動；不能時回傳原因 */
export function skillUsableReason(s: S, pid: PlayerId, free = false): string | null {
  const p = P(s, pid);
  if (p.isGhost) return '亡魂的技能失效';
  if (p.skillUsedThisLap && !free) return '本圈已使用（經過或停在起點重置）';
  return roleOf(s, pid).skill.blockReason(s, pid);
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
  // 階段 2 起：結算技能（各角色的 defs/roles/<角色>.ts）
  roleOf(s, f.by).skill.run(s, f);
});
