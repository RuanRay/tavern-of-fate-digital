import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { DecisionRequest, PublicView } from '@tavern/protocol';
import manifest from '../src/assets/audio/audio-manifest.json';
import { alertCues, audible } from '../src/sound-cues.ts';

const decision = (patch: Partial<DecisionRequest> = {}) =>
  ({ public: true, kind: 'BUY_TAVERN', ...patch }) as DecisionRequest;
const view = (turnOwnerId: string, defenderId?: string) =>
  ({ game: { turnOwnerId, duel: defenderId ? { defenderId } : null } }) as PublicView;

describe('手機音效', () => {
  it('B1 清單列出的檔案都在，且沒有多的音檔', () => {
    const dir = fileURLToPath(new URL('../src/assets/audio/', import.meta.url));
    const listed = manifest.sfx.flatMap((s) => s.files);
    for (const f of listed) expect(existsSync(dir + f), f).toBe(true);
    expect(readdirSync(dir).filter((f) => f.endsWith('.m4a'))).toHaveLength(listed.length);
  });

  it('B7 非公開決策、偷看、反應道具、代理決定都不出聲', () => {
    expect(audible(decision(), false)).toBe(true);
    expect(audible(decision({ public: false }), false)).toBe(false);
    expect(audible(decision({ peek: true }), false)).toBe(false);
    expect(audible(decision({ kind: 'REACTION_ITEM_WINDOW' }), false)).toBe(false);
    expect(audible(decision(), true)).toBe(false);
  });

  it('B10 換我與被指定對決各提示一次；第一份投影不出聲', () => {
    expect(alertCues(null, view('p1'), 'p1')).toEqual([]);
    expect(alertCues(view('p2'), view('p1'), 'p1')).toEqual(['p_turn']);
    expect(alertCues(view('p1'), view('p1'), 'p1')).toEqual([]);
    expect(alertCues(view('p2'), view('p2', 'p1'), 'p1')).toEqual(['p_duel']);
  });
});
