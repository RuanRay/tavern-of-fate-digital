/** 騙子骰外洩檢查不能把自己的兩位數點數當成對手的點數 */
import { describe, expect, it } from 'vitest';
import { createGame, findLeaks, type GameState } from '@tavern/game-rules';
import { DEFAULT_HOUSE_RULES } from '@tavern/protocol';

/** p1 擲出 12（戰前骰子道具可超過 8），p2 擲出 1 */
function liarState(): GameState {
  const s = createGame({
    gameId: 'g-liar',
    seed: [1, 2, 3, 4],
    players: [1, 2, 3].map((i) => ({ id: `p${i}`, nickname: `玩家${i}`, isHost: i === 1 })),
    houseRules: DEFAULT_HOUSE_RULES,
    startedAt: 0,
  });
  s.duel = {
    duelId: 'u1',
    attackerId: 'p1',
    defenderId: 'p2',
    mode: 'NORMAL',
    pick: { kind: 'ROLL' },
    stage: 'REPORT',
    minigame: 7,
    rolledOptions: [],
    reports: { attacker: null, defender: null },
    tieCount: 0,
    dice: { attacker: 12, defender: 1 },
    liarOpen: false,
    winnerId: null,
    knives: [],
    whetstones: [],
    preItemsAsked: [],
    sourceText: '',
    extra: {
      loserExtraHp: 0,
      loserExtraHpIfAttackerLoses: 0,
      winnerStealsCrystals: 0,
      winnerTakesFromLoser: 0,
      attackerDrinksAlways: 0,
    },
  };
  return s;
}

describe('騙子骰外洩檢查', () => {
  it('自己的 12 不算洩漏對手的 1；真的帶到對手點數仍會抓到', () => {
    const s = liarState();
    expect(findLeaks(s, { liarDie: 12 }, 'p1')).toEqual([]);
    expect(findLeaks(s, { liarDie: 1 }, 'p1')).toEqual(['騙子骰對手點數外洩']);
  });
});
