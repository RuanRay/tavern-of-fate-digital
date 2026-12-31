import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { PublicGameView, PublicView, VisualAction } from '@tavern/protocol';
import { effectOf, HOLD_MS, paceOf, SCRIPT_MAX_MS, stepsOf, tidy } from '../src/effects.ts';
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
      expect(
        stepsOf(effect).reduce((a, b) => a + b, 0),
        kind,
      ).toBeGreaterThan(0);
      if (effect.type === 'walk') expect(effect.path.length, kind).toBeGreaterThan(0);
      else if (effect.type === 'banner' || effect.type === 'flip')
        expect(effect.title, kind).not.toBe('');
      else if (effect.type === 'fly') expect(effect.label, kind).not.toBe('');
      else expect(effect.type === 'float' ? effect.text : '', kind).not.toBe('');
    }
  });

  it('A3 整段演出壓在伺服器等 ACK 的 25 秒內', () => {
    const toast: VisualAction = { kind: 'TOAST', text: '提示', tone: 'INFO' };
    const long = Array.from({ length: 10 }, () => toast);
    const each = (stepsOf(effectOf(toast, game))[0] ?? 0) * paceOf(long, game);
    expect(each * long.length).toBeCloseTo(SCRIPT_MAX_MS);
    expect(SCRIPT_MAX_MS).toBeLessThan(25_000);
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

describe('P3-04 翻牌、私人牌、喝酒提示', () => {
  const act = (kind: VisualAction['kind']) => ({ kind, ...SAMPLES[kind] }) as VisualAction;

  it('A1 私人牌的演出只有牌庫種類與張數，沒有任何牌面', () => {
    expect(effectOf(act('DRAW_HIDDEN'), game)).toEqual({
      type: 'fly',
      playerId: id,
      label: '道具 +1',
      sub: '牌庫剩 40 張',
      back: 'backs/back_item.webp',
    });
  });

  it('A2 公開牌翻面後停 3.5 秒', () => {
    const effect = effectOf(act('REVEAL_TAROT'), game);
    expect(effect).toMatchObject({ type: 'flip', holdMs: HOLD_MS });
    expect(HOLD_MS).toBe(3500);
    expect(stepsOf(effect)).toEqual([200, 3700]);
  });

  it('A3 擲骰後的等待只顯示「命運流轉中」，沒有進度', () => {
    expect(effectOf(act('FATE_FLOWING'), game)).toMatchObject({ title: '命運流轉中', sub: '' });
  });

  it('喝酒用中央面板停 3 秒，原因併進同一個面板；純桌遊保留文字', () => {
    const why: VisualAction = { kind: 'TOAST', text: '玩家1喝 2（墓園）', tone: 'BAD' };
    const other: VisualAction = { kind: 'TOAST', text: '玩家1倒下', tone: 'BAD' };
    const [drink, ...rest] = tidy([act('DRINK'), why, other]);
    if (!drink) throw new Error('喝酒提示不見了');
    expect(effectOf(drink, game)).toMatchObject({ drink: 2, note: '墓園', ms: 3000 });
    expect(rest).toEqual([other]);
    expect(tidy([act('DRINK'), why], 'PURE_BOARDGAME')).toHaveLength(2);
  });

  it('喝酒提示跟房規走；代行座位標示代行', () => {
    const drink = act('DRINK');
    expect(effectOf(drink, game, 'ALCOHOL_STANDARD')).toMatchObject({ text: '玩家1喝 2 杯' });
    expect(effectOf(drink, game, 'NON_ALCOHOL_PARTY')).toMatchObject({
      text: '玩家1喝 2 口飲料或做 2 個小懲罰',
    });
    expect(effectOf(drink, game, 'PURE_BOARDGAME')).toEqual({ type: 'none' });
    const bot = structuredClone(game);
    for (const p of bot.players) p.bot = true;
    expect(effectOf(drink, bot)).toMatchObject({ text: '玩家1喝酒（代行）' });
  });
});
