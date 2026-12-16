/**
 * SC-14 擲骰視窗：使用者 2026-12-16 決定「照規格書」。
 * 規格書 §6.3：擲骰後只對「有可用擲骰後道具且偏好為每次詢問」的人停下等待，其他人在伺服器端立即略過；
 * 大螢幕一律顯示固定 2 秒「命運流轉中」演出（屬畫面層，不由引擎開 DICE_ITEM_WINDOW）。
 * 因此全場無人持有骰子道具時，引擎不得開啟 DICE_ITEM_WINDOW，擲骰直接定案。
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_HOUSE_RULES } from '@tavern/protocol';
import { applyAction, createGame } from '../../src/engine.ts';
import { moveCard } from '../../src/cards-zone.ts';
import { checkInvariants } from '../../src/invariants.ts';
import type { GameState, PlayerId } from '../../src/state/types.ts';

// game-rules 的 tsconfig 不載入 Node 型別；只宣告印種子需要的部分。
declare const console: { info(msg: string): void };

const makePlayers = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    nickname: `玩家${i + 1}`,
    isHost: i === 0,
  }));

function clearItems(s: GameState, pid: PlayerId) {
  for (const id of Object.keys(s.items)) {
    const z = s.zones[id];
    if (z?.zone === 'HAND_ITEM' && z.playerId === pid) {
      moveCard(s, id, { zone: 'ITEM_DISCARD' });
    }
  }
}

describe('§15.2 情境：SC-14（依規格書 §6.3）', () => {
  it('SC-14 擲骰視窗：全場無人持有骰子道具時，引擎不開 DICE_ITEM_WINDOW，擲骰直接定案（固定 2 秒演出由大螢幕負責）', () => {
    const seed = 14;
    console.info(`[SC-14] seed=[${seed}, 2, 3, 4]`);
    let s = createGame({
      gameId: 'g-sc14',
      seed: [seed, 2, 3, 4],
      players: makePlayers(4),
      houseRules: DEFAULT_HOUSE_RULES,
      startedAt: 0,
    });

    for (const pid of s.turnOrder) clearItems(s, pid);
    const p1 = s.turnOrder[0] ?? 'p1';

    const rolled = applyAction(s, {
      type: 'PLAYER_ACTION',
      playerId: p1,
      action: { type: 'ROLL' },
    });
    expect(rolled.error).toBeNull();
    s = rolled.state;

    // 擲骰已定案：同一個動作內就產生擲骰者的 DICE 事件
    const dice = rolled.events.filter((e) => e.t === 'DICE');
    expect(dice).toHaveLength(1);
    expect(dice[0]?.t === 'DICE' ? dice[0].rollerId : '').toBe(p1);
    // 沒有停在擲骰視窗
    const req = s.pending?.kind === 'DECISION' ? s.pending.request.kind : null;
    expect(req).not.toBe('DICE_ITEM_WINDOW');
    expect(checkInvariants(s)).toEqual([]);
  });
});
