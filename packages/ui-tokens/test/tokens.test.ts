import { describe, expect, it } from 'vitest';
import { colors, fonts, strings } from '../src/index.ts';

/** WCAG 2.x 對比值 */
function contrast(a: string, b: string): number {
  const channel = (hex: string, i: number) => {
    const x = parseInt(hex.slice(i, i + 2), 16) / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  const lum = (hex: string) =>
    0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5);
  const la = lum(a);
  const lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

describe('ui-tokens', () => {
  it('色彩都是 6 位數十六進位', () => {
    for (const c of Object.values(colors)) expect(c).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('色彩與規格書 §11.6 一致（抽查）', () => {
    expect(colors.stage).toBe('#06090d');
    expect(colors.parchment).toBe('#f3ebd6');
    expect(colors.focusGold).toBe('#f2d279');
  });
  it('面板上的狀態文字色對比 ≥ 4.5（UI 規範第 2 節）', () => {
    for (const c of [colors.dyingText, colors.blackout, colors.crystal, colors.ghost, colors.drunk])
      expect(contrast(c, colors.panel)).toBeGreaterThanOrEqual(4.5);
  });
  it('街區色底配純白字對比 ≥ 4.5', () => {
    for (const c of [
      colors.streetCups,
      colors.streetSwords,
      colors.streetCoins,
      colors.streetWands,
    ])
      expect(contrast(colors.white, c)).toBeGreaterThanOrEqual(4.5);
  });
  it('中文字型以霞鶩文楷為主', () => {
    expect(fonts.body.startsWith('"LXGW WenKai TC"')).toBe(true);
  });
  it('遊戲名稱為繁體中文', () => {
    expect(strings.gameTitle).toBe('命運酒館');
  });
});
