import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { AudioSettings, PublicView, VisualAction } from '@tavern/protocol';
import manifest from '../src/assets/audio/audio-manifest.json';
import { actionCue, createPicker, musicFor, musicLevel, viewCues } from '../src/audio/cues.ts';
import { createSound } from '../src/audio/player.ts';

type Game = NonNullable<PublicView['game']>;
const view = (game: Partial<Game> = {}, extra: Partial<PublicView> = {}): PublicView => ({
  phase: 'IN_GAME',
  paused: false,
  screenOnline: true,
  houseRules: {} as PublicView['houseRules'],
  lobby: null,
  game: {
    players: [],
    blackMarket: [],
    duel: null,
    isFinalRound: false,
    result: null,
    ...game,
  } as Game,
  log: [],
  endCountdown: null,
  resumeWaiting: null,
  notices: [],
  ...extra,
});
const market = [{ id: 'r', kind: 'RELIC' }] as Game['blackMarket'];
const holder = [{ id: 'p1', connected: true, relic: {} }] as object[] as Game['players'];

describe('大螢幕音訊', () => {
  it('B1 清單列出的檔案都在，且沒有多的音檔', () => {
    const dir = fileURLToPath(new URL('../src/assets/audio/', import.meta.url));
    const listed = [...manifest.music.map((m) => m.file), ...manifest.sfx.flatMap((s) => s.files)];
    for (const f of listed) expect(existsSync(dir + f), f).toBe(true);
    expect(readdirSync(dir).filter((f) => f.endsWith('.ogg'))).toHaveLength(listed.length);
  });

  it('B2 B3 依階段選曲；黑市出現聖物不換曲，有人持有才換', () => {
    expect(musicFor(view({}, { phase: 'LOBBY', game: null }))).toBe('music_lobby');
    expect(musicFor(view({}, { phase: 'GAME_OVER' }))).toBe('music_lobby');
    expect(musicFor(view({ blackMarket: market }))).toBe('music_game');
    expect(musicFor(view({ players: holder }))).toBe('music_relic');
    expect(musicFor(view({ isFinalRound: true }))).toBe('music_relic');
    expect(viewCues(view(), view({ blackMarket: market }))).toEqual(['relic_show']);
  });

  it('B4 變化版不連續重複；同一 id 120 ms 內只播一次', () => {
    const pick = createPicker(() => 0);
    const files = ['a', 'b'];
    expect(pick('x', files, 0)).toBe('a');
    expect(pick('x', files, 100)).toBeNull();
    expect(pick('x', files, 200)).toBe('b');
    expect(pick('x', files, 400)).toBe('a');
  });

  it('B5 B6 命運流轉與蓋牌抽牌的聲音和內容無關', () => {
    const fate = manifest.sfx.find((s) => s.id === 'fate');
    expect(fate?.files).toHaveLength(1);
    expect(actionCue({ kind: 'FATE_FLOWING', ms: 1 })).toBe('fate');
    expect(actionCue({ kind: 'FATE_FLOWING', ms: 99_000 })).toBe('fate');
    for (const deck of ['MINOR', 'MAJOR', 'ITEM'] as const) {
      const a: VisualAction = { kind: 'DRAW_HIDDEN', deck, playerId: 'p1', remaining: 1 };
      expect(actionCue(a)).toBe('draw');
    }
  });

  it('B8 停錶小遊戲進行中音樂為 0，結束後恢復；暫停 30%', () => {
    const duel = { stage: 'PLAY', minigame: 3 } as Game['duel'];
    expect(musicLevel(view({ duel }), false)).toBe(0);
    expect(musicLevel(view(), false)).toBe(1);
    expect(musicLevel(view({}, { paused: true }), true)).toBe(0.3);
  });

  it('B10 第一份與重新連線後的投影不補播', () => {
    expect(viewCues(null, view({ isFinalRound: true, blackMarket: market }))).toEqual([]);
  });

  it('B9 A1 沒有音訊環境、下載或解碼失敗都不丟錯', async () => {
    const settings: AudioSettings = { master: 80, music: 60, sfx: 80, muted: false };
    const base = { settings, serverNow: Date.now, onLock: () => undefined };
    const none = createSound(base);
    none.view(view());
    none.play('turn');
    const param = () => ({
      value: 0,
      cancelScheduledValues: () => undefined,
      setValueAtTime: () => undefined,
      linearRampToValueAtTime: () => undefined,
    });
    const context: unknown = {
      state: 'running',
      currentTime: 0,
      destination: {},
      createGain: () => ({ gain: param(), connect: () => undefined }),
      decodeAudioData: () => Promise.reject(new Error('不是音檔')),
    };
    const broken = createSound({
      ...base,
      context: () => context as AudioContext,
      load: () => Promise.reject(new Error('404')),
    });
    broken.view(view());
    broken.play('turn');
    await new Promise((r) => setTimeout(r, 0));
    expect(broken.locked).toBe(false);
  });
});
