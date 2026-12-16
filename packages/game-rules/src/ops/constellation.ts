/** 星座切換（設計文件「星座與月相」、通用規則 14、聖物掉落計時、星骸天冠） */
import { CONSTELLATION_BY_ID } from '@tavern/catalog';
import { ask, defineOp, emit, opt, type S } from '../kernel.ts';
import { isRelicId, moveCard } from '../cards-zone.ts';
import type { Frame, PlayerId } from '../state/types.ts';
import { BOARD, P, alive, nick, prevAlive } from '../util.ts';
import { heal } from './stats.ts';
import { scoreVictory } from './victory.ts';

export const TOTAL_CONSTELLATIONS = 8;

/** 起始玩家的上家（座位順序，含亡魂）：最後一輪到他行動完畢後計分 */
export function lastSeatBeforeStarter(s: S): PlayerId {
  const i = s.turnOrder.indexOf(s.startingPlayerId);
  return s.turnOrder[(i - 1 + s.turnOrder.length) % s.turnOrder.length] ?? s.startingPlayerId;
}

/**
 * 切換星座。已翻開 8 張時改為進入最後一輪；若此時正好是起始玩家的上家行動完畢則立即計分。
 * justActed：剛行動完的玩家（命運之輪在回合中切換時傳 null）
 */
export function switchConstellation(s: S, justActed: PlayerId | null): void {
  s.moon.position = 0;
  emit(s, { t: 'MOON', position: 0, max: s.moon.max });
  if (s.constellations.revealed.length >= TOTAL_CONSTELLATIONS) {
    if (!s.isFinalRound) {
      s.isFinalRound = true;
      emit(s, { t: 'TEXT', text: '星座已全部翻開，進入最後一輪！', tone: 'INFO' });
    }
    if (justActed && justActed === lastSeatBeforeStarter(s)) scoreVictory(s, 'HIGHEST_SCORE');
    return;
  }
  const next = s.constellations.deck.pop();
  if (!next) {
    s.isFinalRound = true;
    return;
  }
  s.constellations.revealed.push(next);
  s.constellations.active = next;
  emit(s, { t: 'CONSTELLATION', to: next });
  const c = CONSTELLATION_BY_ID[next];
  emit(s, {
    t: 'TEXT',
    text: `星座切換：${c.name}（＋${c.positive.text}／－${c.negative.text}）`,
    tone: 'INFO',
    card: { kind: 'CONSTELLATION', templateId: next },
  });
  // 到下次星座切換為止的狀態（戀人結盟、女祭司）
  for (const id of s.turnOrder) {
    const p = P(s, id);
    p.statuses = p.statuses.filter((x) => x.expires.kind !== 'NEXT_CONSTELLATION');
  }
  // 星骸天冠：每次星座切換回 3 生命
  for (const [rid, z] of Object.entries(s.zones)) {
    if (rid === 'STARSHARD_CROWN' && z.zone === 'RELIC_HELD') heal(s, z.playerId, 3);
  }
  // 掉落的聖物：掉落後第二次切換仍沒人撿，回到黑市展示列
  for (const [rid, z] of Object.entries(s.zones)) {
    if (z.zone !== 'RELIC_DROPPED' || !isRelicId(rid)) continue;
    const elapsed = z.switchesElapsed + 1;
    if (elapsed >= 2) {
      moveCard(s, rid, { zone: 'BLACK_MARKET' });
      emit(s, { t: 'RELIC', relicId: rid, change: 'RETURNED' });
      emit(s, { t: 'TEXT', text: '沒人撿的聖物回到黑市展示列', tone: 'INFO' });
    } else s.zones[rid] = { ...z, switchesElapsed: elapsed };
  }
}

/** 失去 1 間酒館（由失去的人選） */
interface LoseTavernFrame extends Frame {
  op: 'LOSE_TAVERN';
  who: PlayerId;
  chooser?: PlayerId;
}
defineOp<LoseTavernFrame>('LOSE_TAVERN', (s, f) => {
  const owned = BOARD.taverns
    .filter((t) => s.taverns[String(t.id)]?.ownerId === f.who)
    .map((t) => t.id);
  if (owned.length === 0) return;
  const ans = ask(s, f, {
    responder: f.chooser ?? f.who,
    subject: f.who,
    kind: 'CHOOSE_TARGET_TILE',
    prompt: '選 1 間失去的酒館',
    options: owned.map((t) => opt(String(t), BOARD.tile(t).name, { tileId: t })),
  });
  if (!ans) return;
  const tile = Number(ans[0]);
  const tv = s.taverns[String(tile)];
  if (!tv || tv.ownerId !== f.who) return;
  tv.ownerId = null;
  tv.willProtected = false;
  emit(s, { t: 'TAVERN', tileId: tile, ownerId: null });
  emit(s, { t: 'TEXT', text: `${nick(s, f.who)}失去了${BOARD.tile(tile).name}`, tone: 'BAD' });
});

export { alive, prevAlive };
