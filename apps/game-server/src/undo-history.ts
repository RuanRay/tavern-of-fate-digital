/**
 * 撤銷的動作歷史（任務 P2-05，規格書 §13.6、§13.10）。
 * 記住「最近一次換手前的狀態」（快照）與之後的動作，撤銷時從快照重播到倒數第二個動作，
 * 不寫反向邏輯；亂數在 state.rng 裡，重做同樣的選擇會得到同樣的骰子與牌。
 */
import { applyAction, type EngineAction, type GameState } from '@tavern/game-rules';

const ACTION_TEXT: Record<string, string> = {
  ROLL: '擲骰',
  END_TURN: '結束回合',
  USE_ITEM: '使用道具',
  PLAY_MAJOR: '打出大牌',
  USE_SKILL: '使用技能',
};

/** 玩家本人送出的動作才可撤銷（行動、決策回應、對決回報） */
function describe(prev: GameState, a: EngineAction): { actorId: string; text: string } | null {
  if (a.type === 'PLAYER_ACTION')
    return { actorId: a.playerId, text: ACTION_TEXT[a.action.type] ?? a.action.type };
  if (a.type === 'DECIDE') {
    const p = prev.pending;
    return {
      actorId: a.playerId,
      text: p?.kind === 'DECISION' ? `回應「${p.request.prompt}」` : '決策回應',
    };
  }
  if (a.type === 'DUEL_REPORT') return { actorId: a.playerId, text: '對決回報' };
  if (a.type === 'DUEL_OPEN_CUPS') return { actorId: a.playerId, text: '開杯' };
  return null;
}

/** 改道具偏好照樣記下（重播才一致），但不算「上一步」 */
const isStep = (e: { action: EngineAction }) => e.action.type !== 'SET_REACTION_PREFS';

export class UndoHistory {
  private checkpoint: GameState;
  private tail: { action: EngineAction; who: { actorId: string; text: string } | null }[] = [];
  private justUndone = false;
  /** 下一個動作是遷移後的第一步（§13.10） */
  private migratedNext: boolean;
  private blocked: string | null = null;

  constructor(initial: GameState, migrated = false) {
    this.checkpoint = initial;
    this.migratedNext = migrated;
  }

  /** 每個成功的動作都記下來；換手時把快照移到這個動作之前 */
  record(prev: GameState, action: EngineAction, next: GameState): void {
    if (next.turnOwnerId !== prev.turnOwnerId) {
      this.checkpoint = prev;
      this.tail = [];
    }
    this.tail.push({ action, who: describe(prev, action) });
    if (!isStep({ action })) return;
    this.justUndone = false;
    this.blocked = this.migratedNext ? '遷移後的第一步不能撤銷' : null;
    this.migratedNext = false;
  }

  /** 可撤銷的對象；不行時回傳原因 */
  target(state: GameState): { actorId: string; text: string } | string {
    if (state.phase === 'GAME_OVER') return '遊戲結束後不能撤銷';
    if (this.justUndone) return '只能撤銷一步';
    const last = this.tail[this.tail.map(isStep).lastIndexOf(true)];
    if (!last) return '沒有可撤銷的動作';
    if (this.blocked) return this.blocked;
    return last.who ?? '上一步不是玩家動作';
  }

  /** 從快照重播，跳過最後一個遊戲動作 */
  rewind(): GameState {
    const drop = this.tail.map(isStep).lastIndexOf(true);
    let s = this.checkpoint;
    for (const [i, { action }] of this.tail.entries()) {
      if (i === drop) continue;
      const r = applyAction(s, action);
      if (r.error) throw new Error(`撤銷重播失敗：${r.error}`);
      s = r.state;
    }
    this.tail.splice(drop, 1);
    this.justUndone = true;
    return s;
  }
}
