import { describe, expect, it } from 'vitest';
import { DEFAULT_HOUSE_RULES } from '@tavern/protocol';
import { createGame } from '../src/index.ts';
import { joinPlayer } from '../src/setup.ts';

describe('座位號（規格書 §8.3：0～5，順時針）', () => {
  it.each([3, 4, 5, 6])('%i 人開局：座位號就是行動順序的位置，從 0 開始', (n) => {
    const s = createGame({
      gameId: 'seat',
      seed: [1, 2, 3, n],
      players: Array.from({ length: n }, (_, i) => ({
        id: `p${i + 1}`,
        nickname: `玩家${i + 1}`,
        isHost: i === 0,
      })),
      houseRules: DEFAULT_HOUSE_RULES,
      startedAt: 0,
    });
    expect(s.turnOrder.map((id) => s.players[id]?.seatIndex)).toEqual([...Array(n).keys()]);
    // 中途加入：插入後重新編號，仍從 0 開始且不重複
    if (n === 6) return;
    expect(joinPlayer(s, 'late', '新玩家', s.turnOrder[0], undefined)).toBeNull();
    expect(s.turnOrder[1]).toBe('late');
    expect(s.turnOrder.map((id) => s.players[id]?.seatIndex)).toEqual([...Array(n + 1).keys()]);
  });
});
