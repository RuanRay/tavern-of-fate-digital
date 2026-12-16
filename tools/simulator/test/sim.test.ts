import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { makeRand, randomAction } from '@tavern/game-rules';
import { playGame, replay, stateHash, toFailure } from '../src/run.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TSX = createRequire(import.meta.url).resolve('tsx/cli');

const GAMES = (count: number, base: number) =>
  Array.from({ length: count }, (_, i) => ({ n: 3 + (i % 4), seed: base + i }));

describe('模擬器重播與確定性（P1-37）', () => {
  it('A1 有錯誤時產生失敗紀錄，重播在同一步重現同一錯誤', () => {
    // 第 30 步送出一個不存在的決策 ID，模擬引擎拒絕動作
    const run = playGame(4, 7, {
      pick: (s, rand, step) =>
        step === 30
          ? { type: 'DECIDE', playerId: 'p1', decisionId: 'no-such-decision', optionIds: ['X'] }
          : randomAction(s, rand),
    });
    expect(run.error).toMatch(/^動作被拒/);
    expect(run.actions).toHaveLength(31);

    const file = toFailure(run);
    const restored = JSON.parse(JSON.stringify(file)) as typeof file;
    expect(restored.engineVersion).toMatch(/^\d+\.\d+\.\d+$/);
    const r = replay(restored);
    expect(r.step).toBe(31);
    expect(r.error).toBe(run.error);
    expect(stateHash(r.state)).toBe(stateHash(run.state));
  });

  it('A2 隨機 100 局：用種子與動作紀錄重播後，最終雜湊相同', { timeout: 600_000 }, () => {
    const rand = makeRand(20261216);
    for (const { n } of GAMES(100, 0)) {
      const seed = 1 + rand(1_000_000);
      const run = playGame(n, seed);
      expect(run.error, `${n} 人 種子 ${seed}`).toBeNull();
      const r = replay(run);
      expect(r.error).toBeNull();
      expect(stateHash(r.state), `${n} 人 種子 ${seed}`).toBe(stateHash(run.state));
    }
  });

  it('A3 每局中途隨機一步做 JSON 往返後繼續，結果雜湊與不中斷相同', { timeout: 600_000 }, () => {
    const rand = makeRand(34);
    for (const { n, seed } of GAMES(40, 500)) {
      const plain = playGame(n, seed);
      const at = rand(Math.max(1, plain.actions.length));
      const tripped = playGame(n, seed, { roundTripAt: at });
      expect(tripped.actions).toEqual(plain.actions);
      expect(stateHash(tripped.state), `${n} 人 種子 ${seed} 第 ${at} 步往返`).toBe(
        stateHash(plain.state),
      );
    }
  });

  it('A4 --json 輸出勝利比例、平均行動數、平均毫秒（機器可讀）', { timeout: 120_000 }, () => {
    const out = execFileSync(process.execPath, [TSX, 'src/main.ts', '--per', '1', '--json'], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, INIT_CWD: ROOT },
    });
    const r = JSON.parse(out) as {
      total: number;
      failed: number;
      victoryRatio: Record<string, number>;
      avgActions: number;
      avgMs: number;
    };
    expect(r.total).toBe(4);
    expect(r.failed).toBe(0);
    const ratios = Object.values(r.victoryRatio);
    expect(ratios.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 3);
    expect(r.avgActions).toBeGreaterThan(0);
    expect(r.avgMs).toBeGreaterThan(0);
  });
});
