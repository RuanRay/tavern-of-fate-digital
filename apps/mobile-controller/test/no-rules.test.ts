import { expect, it } from 'vitest';

const FILES = import.meta.glob<string>('../src/**/*.{vue,ts}', {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** 引用規則引擎由 pnpm guard 與 depcheck 擋下；這裡只查規則用的數值（生命、晶石、價格、距離…）拿來比大小；顯示不需要比較 */
const COMPARE =
  /\b(hp|maxHp|drunk|crystals|soulFire|price|tileId|distance|score|itemCount|majorCount)\b\s*(<=?|>=?|===?|!==?)\s*[\w(]/;

it('P2-08 A5 程式中沒有規則判斷：不比較生命、價格、距離', () => {
  expect('p.hp <= 2').toMatch(COMPARE);
  const bad = Object.entries(FILES).flatMap(([file, text]) =>
    text
      .split('\n')
      .filter((line) => COMPARE.test(line))
      .map((line) => `${file}: ${line.trim()}`),
  );
  expect(bad).toEqual([]);
});
