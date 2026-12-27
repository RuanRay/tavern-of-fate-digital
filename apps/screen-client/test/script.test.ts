import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PublicGameView, PublicView, VisualAction } from '@tavern/protocol';
import { effectOf, paceOf, SCRIPT_MAX_MS } from '../src/effects.ts';
import { createScriptPlayer } from '../src/script-player.ts';

const fixture = new URL(
  '../../../packages/protocol/fixtures/view-turn-start.json',
  import.meta.url,
);
const game = (JSON.parse(readFileSync(fixture, 'utf8')) as PublicView).game as PublicGameView;
const id = 'p1';
/** 每一種 VisualAction 各一個；少一種會編譯不過 */
const SAMPLES: { [K in VisualAction['kind']]: Extract<VisualAction, { kind: K }> | object } = {
  TURN_START: { playerId: id },
  MOON_ADVANCE: { position: 2, max: 12 },
  MOVE_TOKEN: { playerId: id, path: [1, 2] },
  PLACE_TOKEN: { playerId: id, tileId: 3 },
  STAT_CHANGE: { playerId: id, stat: 'HP', from: 7, to: 4 },
  REVEAL_TAROT: { templateId: 'MAJOR_00_FOOL', orientation: 'UPRIGHT', drawerId: id },
  DRAW_HIDDEN: { deck: 'ITEM', playerId: id, remaining: 40 },
  DICE: { rollerId: id, die: 'D8', raw: 3, final: 4, steps: [{ text: '鉛心骰 +1' }] },
  FATE_FLOWING: { ms: 2000 },
  CONSTELLATION_SWITCH: { to: 'ARIES' },
  DUEL_BANNER: { attackerId: id, defenderId: 'p2', minigame: 1 },
  ITEM_USED: { playerId: id, templateId: 'ITEM_15_HANGOVER_HERB' },
  TAVERN_OWNER: { tileId: 1, ownerId: id },
  MARKET_REFILL: {},
  RELIC: { relicId: 'POPE_TWIN_KEYS', change: 'BOUGHT', playerId: id },
  DRINK: { playerId: id, amount: 2 },
  TOAST: { text: '提示', tone: 'INFO' },
  PLAYER_DIED: { playerId: id },
  PLAYER_REVIVED: { playerId: id },
  BLACKOUT: { playerId: id },
  GAME_OVER: {},
};

const script = (scriptId: string, actions: string[]) => ({ scriptId, actions });
function harness(skip = false, fail = '') {
  const log: string[] = [];
  const player = createScriptPlayer<string>({
    skip,
    play: async (a) => {
      log.push(`start ${a}`);
      await Promise.resolve();
      if (a === fail) throw new Error('壞掉');
      log.push(`end ${a}`);
    },
    ack: (scriptId) => log.push(`ack ${scriptId}`),
    idle: () => log.push('idle'),
  });
  return { log, player, done: () => new Promise((r) => setTimeout(r, 0)) };
}

describe('P3-02 演出腳本播放器', () => {
  it('A1 每種 VisualAction 都有播放內容', () => {
    for (const [kind, sample] of Object.entries(SAMPLES)) {
      const effect = effectOf({ kind, ...sample } as VisualAction, game);
      expect(effect.ms, kind).toBeGreaterThan(0);
      if (effect.type === 'walk') expect(effect.path.length, kind).toBeGreaterThan(0);
      else expect(effect.type === 'banner' ? effect.title : effect.text, kind).not.toBe('');
    }
  });

  it('A3 整段演出壓在伺服器等 ACK 的 8 秒內', () => {
    const toast: VisualAction = { kind: 'TOAST', text: '提示', tone: 'INFO' };
    const long = Array.from({ length: 10 }, () => toast);
    const each = effectOf(toast, game).ms * paceOf(long, game);
    expect(each * long.length).toBeCloseTo(SCRIPT_MAX_MS);
    expect(SCRIPT_MAX_MS).toBeLessThan(8000);
    expect(paceOf([toast], game)).toBe(1);
  });

  it('A2 跳過演出時不播放，直接回 ACK 並畫最終畫面', () => {
    const { log, player } = harness(true);
    player.push(script('s1', ['a', 'b']));
    expect(log).toEqual(['ack s1', 'idle']);
    expect(player.busy).toBe(false);
  });

  it('A3 播放中收到新腳本時排隊，不重疊', async () => {
    const { log, player, done } = harness();
    player.push(script('s1', ['a']));
    player.push(script('s2', ['b']));
    expect(player.busy).toBe(true);
    await done();
    expect(log).toEqual(['start a', 'end a', 'ack s1', 'start b', 'end b', 'ack s2', 'idle']);
  });

  it('A4 播放錯誤時直接回 ACK，之後的腳本照常播', async () => {
    const { log, player, done } = harness(false, 'a');
    player.push(script('s1', ['a', 'x']));
    player.push(script('s2', ['b']));
    await done();
    expect(log).toEqual(['start a', 'ack s1', 'start b', 'end b', 'ack s2', 'idle']);
  });
});
