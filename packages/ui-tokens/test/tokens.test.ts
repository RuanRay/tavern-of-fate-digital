import { describe, expect, it } from 'vitest';
import { colors, strings } from '../src/index.ts';

describe('ui-tokens', () => {
  it('色彩都是 6 位數十六進位', () => {
    for (const c of Object.values(colors)) expect(c).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('遊戲名稱為繁體中文', () => {
    expect(strings.gameTitle).toBe('命運酒館');
  });
});
