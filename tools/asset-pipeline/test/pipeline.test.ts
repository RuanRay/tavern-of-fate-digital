import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { build, type Manifest } from '../src/pipeline.ts';
import { REQUIRED_ROWS } from '../src/required.ts';

const root = mkdtempSync(join(tmpdir(), 'assets-'));
const source = join(root, 'source');

async function fake(path: string, width: number, height: number) {
  const image = sharp({ create: { width, height, channels: 3, background: '#965f15' } });
  await image.png().toFile(join(source, path));
}
const files = (dir: string): string[] =>
  readdirSync(dir)
    .flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]))
    .sort();
const bytes = (dir: string) =>
  files(dir).map((f) => [relative(dir, f), readFileSync(f).toString('base64')]);

let first: Manifest;
beforeAll(async () => {
  for (const dir of ['02_角色', '04_棋盤與格子', '05_聖物', '06_塔羅/插圖_風格B'])
    mkdirSync(join(source, dir), { recursive: true });
  await fake('02_角色/商人.png', 400, 600);
  await fake('04_棋盤與格子/格子插圖_酒館.png', 64, 64);
  await fake('05_聖物/三合一.png', 64, 64);
  await fake('06_塔羅/插圖_風格B/00_Fool.png', 600, 900);
  await fake('icon_hp.png', 32, 32);
  first = await build(source, join(root, 'a'));
  await build(source, join(root, 'b'));
}, 60_000);

describe('P3-01 素材管線', () => {
  it('A1 同一輸入跑兩次輸出位元組相同', () => {
    expect(files(join(root, 'a')).length).toBeGreaterThan(10);
    expect(bytes(join(root, 'b'))).toEqual(bytes(join(root, 'a')));
  });

  it('A2 manifest 列出每個 id 與是否為佔位', () => {
    expect(first['MAJOR_00_FOOL']).toMatchObject({ width: 512, height: 768, placeholder: false });
    expect(first['avatar_merchant']).toMatchObject({ width: 256, placeholder: false });
    expect(first['icon_hp']).toMatchObject({ file: 'art/icon_hp.webp', placeholder: false });
    // 有暫代圖但仍缺正式素材
    expect(first['relic_starshard_crown']).toMatchObject({ width: 512, placeholder: true });
    expect(first['token_knight']).toMatchObject({ file: null, placeholder: true });
    expect(Object.values(first).every((a) => typeof a.placeholder === 'boolean')).toBe(true);
    for (const id of REQUIRED_ROWS.flat()) expect(first).toHaveProperty([id]);
  });

  it('A3 缺圖清單與美術需求單項目一一對應', () => {
    const doc = readFileSync(
      new URL('../../../docs/規劃文件/UI美術需求單.md', import.meta.url),
      'utf8',
    );
    const counts = [...doc.matchAll(/^\| 第.批 \|[^|]*\| (\d+)/gm)].map((m) => Number(m[1]));
    expect(REQUIRED_ROWS.map((row) => row.length)).toEqual(counts);
    const ids = REQUIRED_ROWS.flat();
    expect(new Set(ids).size).toBe(ids.length);
  });
});
