/**
 * 演出腳本產生器（任務 P2-27，規格書 §11.4）：公開事件 → 大螢幕的 VisualAction[]。
 * 只吃 publicEvents 過濾後的事件；道具名稱、偷看結果等私有資訊不會進來。
 */
import type { GameEvent } from '@tavern/game-rules';
import type { MinigameId, VisualAction } from '@tavern/protocol';

/** 擲骰後與「每次詢問」的反應窗一律固定 2 秒的「命運流轉中」（§6.3） */
export const FATE_FLOWING_MS = 2000;

const isMinigame = (n: number | null): n is MinigameId =>
  n !== null && Number.isInteger(n) && n >= 1 && n <= 8;

function one(e: GameEvent): VisualAction | null {
  switch (e.t) {
    case 'TURN_START':
      return { kind: 'TURN_START', playerId: e.playerId };
    case 'MOON':
      return { kind: 'MOON_ADVANCE', position: e.position, max: e.max };
    case 'MOVE':
      if (e.kind === 'STEP') return { kind: 'MOVE_TOKEN', playerId: e.playerId, path: e.path };
      return { kind: 'PLACE_TOKEN', playerId: e.playerId, tileId: e.path.at(-1) ?? 0 };
    case 'STAT':
      return { kind: 'STAT_CHANGE', playerId: e.playerId, stat: e.stat, from: e.from, to: e.to };
    case 'DRINK':
      return { kind: 'DRINK', playerId: e.playerId, amount: e.amount };
    case 'TAROT':
      return {
        kind: 'REVEAL_TAROT',
        templateId: e.templateId,
        orientation: e.orientation,
        drawerId: e.drawerId,
      };
    case 'DRAW_HIDDEN':
      return { kind: 'DRAW_HIDDEN', deck: e.deck, playerId: e.playerId, remaining: e.remaining };
    case 'ITEM_USED':
      return { kind: 'ITEM_USED', playerId: e.playerId, templateId: e.templateId };
    case 'DICE':
      return {
        kind: 'DICE',
        rollerId: e.rollerId,
        die: e.die,
        raw: e.raw,
        final: e.final,
        steps: e.steps.map((text) => ({ text })),
      };
    case 'FATE_FLOWING':
      // 不帶決定者（SC-18）
      return { kind: 'FATE_FLOWING', ms: FATE_FLOWING_MS };
    case 'CONSTELLATION':
      return { kind: 'CONSTELLATION_SWITCH', to: e.to };
    case 'DUEL_START':
      return {
        kind: 'DUEL_BANNER',
        attackerId: e.attackerId,
        defenderId: e.defenderId,
        minigame: isMinigame(e.minigame) ? e.minigame : null,
      };
    case 'TAVERN':
      return { kind: 'TAVERN_OWNER', tileId: e.tileId, ownerId: e.ownerId };
    case 'MARKET':
      return { kind: 'MARKET_REFILL' };
    case 'RELIC':
      return {
        kind: 'RELIC',
        relicId: e.relicId,
        change: e.change,
        ...(e.playerId === undefined ? {} : { playerId: e.playerId }),
        ...(e.tileId === undefined ? {} : { tileId: e.tileId }),
      };
    case 'DEATH':
      return { kind: 'PLAYER_DIED', playerId: e.playerId };
    case 'REVIVE':
      return { kind: 'PLAYER_REVIVED', playerId: e.playerId };
    case 'BLACKOUT':
      return { kind: 'BLACKOUT', playerId: e.playerId };
    case 'TEXT':
      return { kind: 'TOAST', text: e.text, tone: e.tone };
    case 'GAME_OVER':
      return { kind: 'GAME_OVER' };
    // ITEM_GAIN：從牌庫抽道具另有 DRAW_HIDDEN；其他來源（黑市購買等）已由 MARKET 與文字呈現
    // DUEL_END：勝負由同時產生的 TEXT 呈現
    // PEEK、SEE_HAND：私有事件，publicEvents 已濾掉
    default:
      return null;
  }
}

/** 純函式：公開事件依序轉成演出步驟 */
export function buildScript(events: GameEvent[]): VisualAction[] {
  return events.map(one).filter((a): a is VisualAction => a !== null);
}
