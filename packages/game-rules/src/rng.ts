/** sfc32 亂數（規格書 §5.4）。狀態存在 state.rng，取用後一起前進，同種子同動作＝同結果。 */
import type { DieType } from '@tavern/protocol';
import type { GameState } from './state/types.ts';

export function seedFrom(seed: number[]): [number, number, number, number] {
  const s: [number, number, number, number] = [
    seed[0] ?? 0x9e3779b9,
    seed[1] ?? 0x243f6a88,
    seed[2] ?? 0xb7e15162,
    seed[3] ?? 1,
  ];
  const st = { rng: { algo: 'sfc32' as const, s } };
  for (let i = 0; i < 15; i++) nextU32(st);
  return st.rng.s;
}

export function nextU32(state: Pick<GameState, 'rng'>): number {
  const [a0, b0, c0, d0] = state.rng.s;
  let a = a0 >>> 0;
  let b = b0 >>> 0;
  let c = c0 >>> 0;
  let d = d0 >>> 0;
  const t = (((a + b) >>> 0) + d) >>> 0;
  d = (d + 1) >>> 0;
  a = b ^ (b >>> 9);
  b = (c + (c << 3)) >>> 0;
  c = ((c << 21) | (c >>> 11)) >>> 0;
  c = (c + t) >>> 0;
  state.rng.s = [a >>> 0, b >>> 0, c, d];
  return t;
}

/** 0 ≤ 結果 < n */
export function randInt(state: Pick<GameState, 'rng'>, n: number): number {
  return Math.floor((nextU32(state) / 4294967296) * n);
}

export const DIE_SIDES: Record<DieType, number> = { D4: 4, D8: 8, D12: 12 };

export function rollDie(state: Pick<GameState, 'rng'>, die: DieType = 'D8'): number {
  return randInt(state, DIE_SIDES[die]) + 1;
}

export function shuffle<T>(state: Pick<GameState, 'rng'>, arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randInt(state, i + 1);
    const tmp = a[i] as T;
    a[i] = a[j] as T;
    a[j] = tmp;
  }
  return a;
}
