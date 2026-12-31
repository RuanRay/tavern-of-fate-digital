import { EventEmitter } from 'node:events';
import type Phaser from 'phaser';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

vi.mock('phaser', () => ({ default: { Core: { Events: { POST_RENDER: 'postrender' } } } }));
const { IDLE_MS, restWhenIdle } = await import('../src/idle.ts');

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', { addEventListener: () => undefined });
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 16));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('靜止時休息，0.25 秒後醒來一次；有動靜或動畫時不休息', () => {
  const events = new EventEmitter();
  const loop = {
    running: true,
    sleep: () => (loop.running = false),
    wake: () => (loop.running = true),
  };
  let playing = false;
  const stir = restWhenIdle({ loop, events } as Partial<Phaser.Game> as Phaser.Game, () => playing);
  const frame = () => events.emit('postrender');

  frame();
  expect(loop.running).toBe(false);
  vi.advanceTimersByTime(IDLE_MS);
  expect(loop.running).toBe(true);

  frame();
  stir();
  vi.advanceTimersByTime(16);
  expect(loop.running).toBe(true);
  frame();
  expect(loop.running).toBe(true);

  vi.advanceTimersByTime(1000);
  playing = true;
  frame();
  expect(loop.running).toBe(true);
});
