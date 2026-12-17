import { describe, expect, it } from 'vitest';

const FILES = import.meta.glob<string>('../src/**/*.{vue,ts}', {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** 去掉註解；註解可以用中文 */
const code = (text: string) =>
  text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|\s)\/\/.*$/gm, '');

describe('P2-07 文字', () => {
  it('A6 元件中無寫死中文（字串全來自 ui-tokens）', () => {
    expect(Object.keys(FILES).length).toBeGreaterThan(5);
    const bad = Object.entries(FILES).flatMap(([file, text]) =>
      code(text)
        .split('\n')
        .filter((line) => /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/.test(line))
        .map((line) => `${file}: ${line.trim()}`),
    );
    expect(bad).toEqual([]);
  });
});
