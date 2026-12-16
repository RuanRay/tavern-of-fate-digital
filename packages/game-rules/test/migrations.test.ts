import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  applyAction,
  checkInvariants,
  makeRand,
  migrateState,
  randomAction,
  type MigrationFn,
} from '../src/index.ts';
import v3Sample from './fixtures/saves/v3-sample.json' with { type: 'json' };

describe('狀態遷移框架（P1-34）', () => {
  it('A1 v3 樣本經 migrateState 回傳 ok、migratedFrom=null，且可繼續 applyAction 到遊戲結束', () => {
    const res = migrateState(v3Sample);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.migratedFrom).toBeNull();
    expect(res.state.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(res.state.playerCount).toBe(4);
    expect(res.state.stats.actionCount).toBeGreaterThan(0);

    let state = res.state;
    const rand = makeRand(42);
    let steps = 0;
    while (state.phase !== 'GAME_OVER' && steps < 20000) {
      const action = randomAction(state, rand);
      expect(action).not.toBeNull();
      if (!action) break;
      const applied = applyAction(state, action);
      expect(applied.error).toBeNull();
      state = applied.state;
      steps += 1;
    }

    expect(state.phase).toBe('GAME_OVER');
    expect(state.result).not.toBeNull();
  });

  it('A2 遷移鏈範例：假 v2 物件經假的 v2→v3 函式後與預期相同', () => {
    const { stats: expectedStats, ...rest } = v3Sample;
    const fakeV2: Record<string, unknown> = {
      ...rest,
      schemaVersion: 2,
    };

    const fakeMigrations: Record<number, MigrationFn> = {
      2: (raw) => ({
        ...raw,
        schemaVersion: 3,
        stats: expectedStats,
      }),
    };

    const res = migrateState(fakeV2, fakeMigrations);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.migratedFrom).toBe(2);
    expect(res.state).toEqual(v3Sample);

    // 亦驗證多步串接：v1 → v2 → v3
    const { eliminationCandidateId: expectedElim, ...restV1 } = rest;
    const fakeV1: Record<string, unknown> = {
      ...restV1,
      schemaVersion: 1,
    };
    const chainedMigrations: Record<number, MigrationFn> = {
      1: (raw) => ({
        ...raw,
        schemaVersion: 2,
        eliminationCandidateId: expectedElim,
      }),
      2: (raw) => ({
        ...raw,
        schemaVersion: 3,
        stats: expectedStats,
      }),
    };

    const chainedRes = migrateState(fakeV1, chainedMigrations);
    expect(chainedRes.ok).toBe(true);
    if (!chainedRes.ok) return;

    expect(chainedRes.migratedFrom).toBe(1);
    expect(chainedRes.state).toEqual(v3Sample);
  });

  it('A3 schemaVersion 大於目前版本回傳 ok:false 且 reason 含「較新版本」', () => {
    const newer = { ...v3Sample, schemaVersion: CURRENT_SCHEMA_VERSION + 1 };
    const res = migrateState(newer);
    expect(res.ok).toBe(false);
    if (res.ok) return;

    expect(res.reason).toContain('較新版本');

    const muchNewer = { ...v3Sample, schemaVersion: 99 };
    const res99 = migrateState(muchNewer);
    expect(res99.ok).toBe(false);
    if (res99.ok) return;

    expect(res99.reason).toContain('較新版本');
  });

  it('A4 損毀資料（非物件、缺 players）回傳 ok:false，不丟錯', () => {
    const { players: _omitted, ...withoutPlayers } = v3Sample;
    void _omitted;

    const corruptedInputs: unknown[] = [
      null,
      undefined,
      123,
      'not-an-object',
      [],
      {},
      { schemaVersion: '3' },
      { schemaVersion: 0 },
      { schemaVersion: 3 },
      withoutPlayers,
      { ...v3Sample, schemaVersion: 1 },
    ];

    for (const input of corruptedInputs) {
      const res = migrateState(input);
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.reason.length).toBeGreaterThan(0);
      }
    }
  });

  it('A5 checkInvariants 在遷移後的狀態上通過', () => {
    const v3Res = migrateState(v3Sample);
    expect(v3Res.ok).toBe(true);
    if (v3Res.ok) {
      expect(checkInvariants(v3Res.state)).toEqual([]);
    }

    const { stats: expectedStats, ...rest } = v3Sample;
    const fakeV2: Record<string, unknown> = {
      ...rest,
      schemaVersion: 2,
    };
    const v2Res = migrateState(fakeV2, {
      2: (raw) => ({
        ...raw,
        schemaVersion: 3,
        stats: expectedStats,
      }),
    });
    expect(v2Res.ok).toBe(true);
    if (v2Res.ok) {
      expect(checkInvariants(v2Res.state)).toEqual([]);
    }
  });
});
