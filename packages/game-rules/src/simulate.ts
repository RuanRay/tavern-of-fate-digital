import { DEFAULT_HOUSE_RULES } from '@tavern/protocol';
import { applyAction, createGame } from './engine.ts';
import { makeRand, randomAction } from './bot.ts';
import { checkInvariants } from './invariants.ts';
import type { GameState } from './state/types.ts';

export interface SimResult {
  state: GameState;
  steps: number;
  victory: string | null;
  error: string | null;
}

export function simulate(n: number, seed: number, maxSteps = 20000): SimResult {
  const players = Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`,
    nickname: `玩家${i + 1}`,
    isHost: i === 0,
  }));
  let s = createGame({
    gameId: `g${seed}`,
    seed: [seed, seed * 7 + 1, seed * 13 + 3, 99],
    players,
    houseRules: DEFAULT_HOUSE_RULES,
    startedAt: 0,
  });
  const rand = makeRand(seed);
  let steps = 0;
  try {
    for (; steps < maxSteps && s.phase !== 'GAME_OVER'; steps++) {
      const a = randomAction(s, rand);
      if (!a)
        return {
          state: s,
          steps,
          victory: null,
          error: `死鎖：pending=${JSON.stringify(s.pending)?.slice(0, 200)}`,
        };
      const r = applyAction(s, a);
      if (r.error)
        return {
          state: s,
          steps,
          victory: null,
          error: `動作被拒：${r.error} ${JSON.stringify(a)}`,
        };
      s = r.state;
      const inv = checkInvariants(s, {
        settled:
          r.events.some((e) => e.t === 'TURN_START') &&
          s.pending?.kind === 'FREE_ACTION' &&
          s.turnStep === 'FREE_A',
      });
      if (inv.length > 0) return { state: s, steps, victory: null, error: inv.join('；') };
    }
  } catch (e) {
    return { state: s, steps, victory: null, error: `例外：${(e as Error).stack ?? String(e)}` };
  }
  return {
    state: s,
    steps,
    victory: s.result?.victoryType ?? null,
    error: s.phase === 'GAME_OVER' ? null : '步數用完',
  };
}
