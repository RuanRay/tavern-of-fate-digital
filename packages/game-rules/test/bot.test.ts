/** §13.5 全自動代行的決策策略 */
import { describe, expect, it } from 'vitest';
import { BOARD_INDEX } from '@tavern/catalog';
import { DEFAULT_HOUSE_RULES } from '@tavern/protocol';
import { autoAction, waitingOn } from '../src/bot.ts';
import { moveCard } from '../src/cards-zone.ts';
import { applyAction, createGame } from '../src/engine.ts';
import { push, run, withEvents } from '../src/kernel.ts';
import { drink } from '../src/frames.ts';
import { checkInvariants } from '../src/invariants.ts';
import { buyTavern, tavernPrice } from '../src/ops/market.ts';
import type { GameState } from '../src/state/types.ts';
import { score } from '../src/util.ts';

const newGame = (n = 4, seed = 1) =>
  createGame({
    gameId: 'g',
    seed: [seed, 2, 3, 4],
    players: Array.from({ length: n }, (_, i) => ({
      id: `p${i + 1}`,
      nickname: `玩家${i + 1}`,
      isHost: i === 0,
    })),
    houseRules: DEFAULT_HOUSE_RULES,
    startedAt: 0,
  });

function exec(s: GameState, frame: Parameters<typeof push>[1]) {
  s.pending = null;
  s.effectStack = [];
  withEvents(() => {
    push(s, frame);
    run(s);
  });
}
const picked = (s: GameState, pid: string) => {
  const a = autoAction(s, pid);
  return a?.type === 'DECIDE' ? a.optionIds : null;
};
const tavern = BOARD_INDEX.tiles.find((t) => t.type === 'TAVERN')?.id ?? -1;

describe('全自動代行策略', () => {
  it('付完還留得下 5 晶石才買酒館', () => {
    const s = newGame();
    s.constellations.active = 'ARIES';
    const pid = s.turnOrder[0] ?? '';
    const player = s.players[pid];
    if (!player) throw new Error('no player');
    const price = tavernPrice(s, tavern, 0);
    for (const [crystals, want] of [
      [price + 5, 'BUY'],
      [price + 4, 'NONE'],
    ] as const) {
      player.crystals = crystals;
      exec(s, buyTavern(pid, tavern));
      expect(picked(s, pid)).toEqual([want]);
    }
  });

  it('喝酒時用解酒草', () => {
    let s = newGame();
    const pid = s.turnOrder[1] ?? '';
    const herb = Object.keys(s.items).find(
      (k) => s.items[k]?.templateId === 'ITEM_15_HANGOVER_HERB',
    );
    if (!herb) throw new Error('no herb');
    moveCard(s, herb, { zone: 'HAND_ITEM', playerId: pid });
    s = applyAction(s, {
      type: 'SET_REACTION_PREFS',
      playerId: pid,
      prefs: { ITEM_15_HANGOVER_HERB: 'ASK' },
    }).state;
    exec(s, drink(pid, 2, '測試喝酒'));
    expect(picked(s, pid)).toEqual(['ITEM_15_HANGOVER_HERB']);
  });

  it('全員代行能把多局跑完，不卡住、不違反不變量；大牌在移動前打出、指定目標挑最高分', () => {
    let majors = 0;
    let targeted = 0;
    for (let seed = 1; seed <= 12; seed++) {
      let s = newGame(3 + (seed % 4), seed);
      for (let step = 0; step < 4000 && s.phase !== 'GAME_OVER'; step++) {
        const pid = waitingOn(s)[0];
        if (!pid) throw new Error(`seed ${seed}: 沒有人可以行動`);
        const action =
          s.pending?.kind === 'DUEL' && s.duel
            ? ({ type: 'DUEL_AUTO', duelId: s.duel.duelId } as const)
            : autoAction(s, pid);
        if (!action) throw new Error(`seed ${seed}: 代行沒有動作`);
        if (action.type === 'PLAYER_ACTION' && action.action.type === 'PLAY_MAJOR') majors++;
        const p = s.pending;
        if (action.type === 'DECIDE' && p?.kind === 'DECISION') {
          const { kind, options, subjectPlayerId, pick } = p.request;
          if (kind === 'CHOOSE_TARGET_PLAYER' && pick.min === 1) {
            const rivals = options.filter((o) => o.playerId && o.playerId !== subjectPlayerId);
            if (rivals.length > 1) {
              const best = Math.max(...rivals.map((o) => score(s, o.playerId ?? '')));
              expect(score(s, action.optionIds[0] ?? '')).toBe(best);
              targeted++;
            }
          }
        }
        s = applyAction(s, action).state;
        expect(checkInvariants(s)).toEqual([]);
      }
      expect(s.phase, `seed ${seed}`).toBe('GAME_OVER');
    }
    expect(majors).toBeGreaterThan(0);
    expect(targeted).toBeGreaterThan(0);
  }, 60_000);
});
