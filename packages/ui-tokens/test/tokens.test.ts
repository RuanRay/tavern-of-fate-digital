import { describe, expect, it } from 'vitest';
import { colors, fonts, strings } from '../src/index.ts';

describe('ui-tokens', () => {
  it('色彩都是 6 位數十六進位', () => {
    for (const c of Object.values(colors)) expect(c).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('色彩與規格書 §11.6 一致（抽查）', () => {
    expect(colors.stage).toBe('#06090d');
    expect(colors.parchment).toBe('#f3ebd6');
    expect(colors.focusGold).toBe('#f2d279');
  });
  it('中文字型以霞鶩文楷為主', () => {
    expect(fonts.body.startsWith('"LXGW WenKai TC"')).toBe(true);
  });
  it('遊戲名稱為繁體中文', () => {
    expect(strings.gameTitle).toBe('命運酒館');
  });
});
