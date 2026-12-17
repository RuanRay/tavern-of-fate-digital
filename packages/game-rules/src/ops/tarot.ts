/**
 * 抽塔羅（設計文件「抽牌與正逆位」、遊俠鷹眼、雙子正面、女祭司、祭司神罰、斷片代理；規格書 §6.4）。
 * 牌的 orientation 是「以抽牌者面向自己」的方向；轉向＝翻轉 orientation。
 */
import { MAJOR_BY_ID, MINOR_BY_ID, ROLE_BY_ID } from '@tavern/catalog';
import { again, ask, defineOp, emit, opt, push, type S } from '../kernel.ts';
import { drawTarotId, moveCard } from '../cards-zone.ts';
import { roleOf } from '../defs/role-def.ts';
import { mk, type CardEffectFrame, type DrawTarotFrame } from '../frames.ts';
import type { Frame, PlayerId, TarotInstance } from '../state/types.ts';
import { P, hasStatus, isAlive, majorsOf, nick, removeStatus } from '../util.ts';

const ORI = { UPRIGHT: '正位', REVERSED: '逆位' } as const;

export function tarotName(templateId: string): string {
  return MINOR_BY_ID[templateId]?.name ?? MAJOR_BY_ID[templateId]?.name ?? templateId;
}
function T(s: S, id: string): TarotInstance {
  const t = s.tarot[id];
  if (!t) throw new Error(`沒有塔羅牌 ${id}`);
  return t;
}
const cardOf = (s: S, id: string, deck: 'MINOR' | 'MAJOR') => ({
  kind: deck,
  templateId: T(s, id).templateId,
  orientation: T(s, id).orientation,
});

export const drawTarot = (
  deck: 'MINOR' | 'MAJOR',
  drawer: PlayerId,
  opts: Partial<DrawTarotFrame> = {},
) => mk<DrawTarotFrame>('DRAW_TAROT', { deck, drawer, chooser: drawer, stage: 0, ...opts });

defineOp<DrawTarotFrame>('DRAW_TAROT', (s, f) => {
  const drawer = P(s, f.drawer);
  if (drawer.isGhost) return;
  if (f.deck === 'MAJOR' && majorsOf(s, f.drawer).length >= 2) return;

  // 階段 0：抽小牌時發動的技能（遊俠鷹眼；每圈一次，斷片代理時不發動）
  if (f.stage === 0) {
    const hawk = roleOf(s, f.drawer).drawMinorSkill;
    const canHawk =
      f.deck === 'MINOR' &&
      !drawer.skillUsedThisLap &&
      f.chooser === f.drawer &&
      f.count === undefined;
    if (hawk && canHawk && f.hawkeye === undefined) {
      const ans = ask(s, f, {
        responder: f.drawer,
        kind: 'CHOOSE_OPTION',
        prompt: hawk.prompt,
        options: [opt('NO', '照常抽 1 張'), opt('YES', hawk.useLabel)],
        defaultOptionId: 'NO',
      });
      if (!ans) return;
      const yes = ans[0] === 'YES';
      if (yes) {
        const role = ROLE_BY_ID[drawer.roleId];
        drawer.skillUsedThisLap = true;
        emit(s, {
          t: 'TEXT',
          text: `${drawer.nickname}：「${role.skillLine}」（${role.skill.name}）`,
          tone: 'INFO',
        });
      }
      push(s, again(f, { hawkeye: yes }));
      return;
    }
    const count =
      f.count ??
      (f.hawkeye && hawk
        ? hawk.count
        : f.deck === 'MINOR' && s.constellations.active === 'GEMINI'
          ? 2
          : 1);
    const cards: string[] = [];
    for (let i = 0; i < count; i++) {
      const id = drawTarotId(s, f.deck);
      if (!id) break;
      moveCard(s, id, { zone: 'RESOLVING', ownerId: f.drawer });
      cards.push(id);
    }
    if (cards.length === 0) {
      emit(s, { t: 'TEXT', text: '牌庫沒有牌了', tone: 'INFO' });
      return;
    }
    const remaining = f.deck === 'MINOR' ? s.decks.minor.length : s.decks.major.length;
    emit(s, { t: 'DRAW_HIDDEN', deck: f.deck, playerId: f.drawer, remaining });
    const visiblePick =
      f.hawkeye === true || (f.count === undefined && count === 2) || f.reveal === true;
    push(
      s,
      again(f, { stage: cards.length > 1 ? 1 : 2, cards, fixed: cards.length > 1 && visiblePick }),
    );
    return;
  }

  const cards = f.cards ?? [];
  // 階段 1：從多張中選 1 張；其餘放回原牌庫底
  if (f.stage === 1) {
    const visible = f.fixed === true;
    const ans = ask(s, f, {
      responder: f.chooser,
      subject: f.drawer,
      kind: 'CHOOSE_CARDS',
      prompt: visible ? '選 1 張結算（照原方向）' : '蓋著選 1 張（不能偷看）',
      options: cards.map((id, i) =>
        visible
          ? opt(id, `${tarotName(T(s, id).templateId)}（${ORI[T(s, id).orientation]}）`, {
              card: cardOf(s, id, f.deck),
            })
          : opt(id, `第 ${i + 1} 張`),
      ),
      peek: visible,
      secret: false,
    });
    if (!ans) return;
    const chosen = cards.includes(ans[0] ?? '') ? (ans[0] ?? '') : (cards[0] ?? '');
    // 沒選中的牌依抽出順序放回原牌庫底（先抽的在上；正逆位不變）——實作筆記 §4 第 1 項，P1-39
    for (const id of cards)
      if (id !== chosen)
        moveCard(s, id, { zone: f.deck === 'MINOR' ? 'MINOR_DECK' : 'MAJOR_DECK' }, { top: false });
    push(s, again(f, { stage: visible ? 3 : 2, cards: [chosen] }));
    return;
  }

  const id = cards[0];
  if (!id) return;
  // 階段 2：決定轉不轉（神罰：祭司偷看並決定；女祭司：偷看後自己決定）
  if (f.stage === 2) {
    const divine = drawer.statuses.find((x) => x.statusId === 'DIVINE_JUDGEMENT');
    const priest =
      divine?.sourcePlayerId && isAlive(s, divine.sourcePlayerId) ? divine.sourcePlayerId : null;
    const peek = priest !== null || (hasStatus(s, f.drawer, 'PRIESTESS_PEEK') && !f.noPeek);
    const responder = priest ?? f.chooser;
    const t = T(s, id);
    const flipped = t.orientation === 'UPRIGHT' ? 'REVERSED' : 'UPRIGHT';
    const ans = ask(s, f, {
      responder,
      subject: f.drawer,
      kind: 'TAROT_ORIENTATION',
      prompt: priest
        ? `神罰：替${drawer.nickname}決定這張牌轉不轉`
        : peek
          ? '偷看後決定要不要轉 180 度'
          : '要不要把牌轉 180 度？',
      options: peek
        ? [
            opt('KEEP', `不轉（${ORI[t.orientation]}）`, { card: cardOf(s, id, f.deck) }),
            opt('ROTATE', `轉 180 度（變${ORI[flipped]}）`),
          ]
        : [opt('KEEP', '不轉'), opt('ROTATE', '轉 180 度')],
      defaultOptionId: 'KEEP',
      ...(peek ? { peek: true } : {}),
    });
    if (!ans) return;
    if (priest) {
      removeStatus(s, f.drawer, 'DIVINE_JUDGEMENT');
      emit(s, {
        t: 'TEXT',
        text: `${nick(s, priest)}行使神罰，替${drawer.nickname}決定了轉向`,
        tone: 'INFO',
      });
    }
    if (ans[0] === 'ROTATE') t.orientation = flipped;
    push(s, again(f, { stage: 3 }));
    return;
  }

  // 階段 3：小牌翻開結算；大牌蓋著放在面前
  const t = T(s, id);
  if (f.deck === 'MAJOR') {
    moveCard(s, id, { zone: 'HAND_MAJOR', playerId: f.drawer });
    emit(s, { t: 'TEXT', text: `${drawer.nickname}取得 1 張大牌（蓋著）`, tone: 'GOOD' });
    return;
  }
  t.isPublic = true;
  emit(s, {
    t: 'TAROT',
    drawerId: f.drawer,
    templateId: t.templateId,
    orientation: t.orientation,
    deck: 'MINOR',
  });
  emit(s, {
    t: 'TEXT',
    text: `${drawer.nickname}抽到「${tarotName(t.templateId)}」${ORI[t.orientation]}`,
    tone: 'INFO',
    card: { kind: 'MINOR', templateId: t.templateId, orientation: t.orientation },
  });
  push(s, ...resolveCard(id, f.drawer, f.chooser));
});

/** 結算一張塔羅（小牌或打出的大牌），結算後放入棄牌堆 */
export function resolveCard(instanceId: string, by: PlayerId, chooser: PlayerId): Frame[] {
  return [
    mk<CardEffectFrame>('CARD_EFFECT', { instanceId, by, chooser, stage: 0 }),
    mk<CardDoneFrame>('CARD_DONE', { instanceId }),
  ];
}

interface CardDoneFrame extends Frame {
  op: 'CARD_DONE';
  instanceId: string;
}
defineOp<CardDoneFrame>('CARD_DONE', (s, f) => {
  const z = s.zones[f.instanceId];
  if (z?.zone !== 'RESOLVING') return;
  const t = s.tarot[f.instanceId];
  if (!t) return;
  t.isPublic = false;
  moveCard(s, f.instanceId, {
    zone: MINOR_BY_ID[t.templateId] ? 'MINOR_DISCARD' : 'MAJOR_DISCARD',
  });
});
