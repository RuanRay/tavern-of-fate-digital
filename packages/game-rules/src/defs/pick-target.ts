/** 技能與道具共用：讓使用者指定一位玩家 */
import { ask, opt, type S } from '../kernel.ts';
import type { Frame, PlayerId } from '../state/types.ts';
import { nick } from '../util.ts';

/** 回傳 PlayerId；沒有對象為 null；等待回應為 undefined（呼叫端立即 return） */
export function pickTarget(
  s: S,
  f: Frame & { by: PlayerId },
  cands: PlayerId[],
  prompt: string,
): PlayerId | null | undefined {
  if (cands.length === 0) return null;
  const ans = ask(s, f, {
    responder: f.by,
    kind: 'CHOOSE_TARGET_PLAYER',
    prompt,
    options: cands.map((x) => opt(x, nick(s, x), { playerId: x })),
  });
  if (!ans) return undefined;
  return cands.includes(ans[0] ?? '') ? (ans[0] ?? null) : (cands[0] ?? null);
}
