/** 把原始美術縮放、裁切、打包成遊戲用檔案；不生成、不修改美術內容（任務 P3-01） */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import sharp, { type Sharp } from 'sharp';
import { ITEMS, MAJOR_TAROT, MINOR_TAROT, ROLES } from '@tavern/catalog';
import { REQUIRED_ROWS } from './required.ts';

export interface Asset {
  /** 相對於輸出資料夾；null 表示完全沒有圖 */
  file: string | null;
  width: number;
  height: number;
  /** true＝還缺正式素材（file 可能是暫代圖） */
  placeholder: boolean;
}
export type Manifest = Record<string, Asset>;

const CELL = 256;
const ATLAS_COLUMNS = 6;
const SUITS: Record<string, string> = {
  CUPS: 'Cups',
  SWORDS: 'Swords',
  WANDS: 'Wands',
  PENTACLES: 'Pents',
};
const SHEETS = [
  { file: '格子插圖_特殊格', id: 'tile_special', count: 10 },
  { file: '格子插圖_酒館', id: 'tile_tavern', count: 8 },
];
/** 三合一圖是 2×2，左上起：聖杯、雙鑰、天冠 */
const RELICS = ['relic_morningstar_chalice', 'relic_pope_twin_keys', 'relic_starshard_crown'];

/** 資料夾內第一個檔名符合的圖；沒有資料夾或沒有檔案回傳 undefined */
function find(dir: string, match: (name: string) => boolean): string | undefined {
  if (!existsSync(dir)) return undefined;
  const name = readdirSync(dir)
    .filter((n) => /\.(png|jpe?g|webp)$/i.test(n))
    .sort()
    .find(match);
  return name ? join(dir, name) : undefined;
}
const stem = (name: string) => name.replace(/\.[^.]+$/, '');

/** 從方形拼圖取一格；格子大小依來源寬度換算 */
async function cell(path: string, grid: number, index: number): Promise<Sharp> {
  const { width } = await sharp(path).metadata();
  const size = Math.floor(width / grid);
  return sharp(path).extract({
    left: (index % grid) * size,
    top: Math.floor(index / grid) * size,
    width: size,
    height: size,
  });
}

/** 全身像的頭部：寬度一半的正方形，靠上置中 */
async function avatar(path: string): Promise<Sharp> {
  const { width, height } = await sharp(path).metadata();
  const size = Math.floor(width / 2);
  return sharp(path).extract({
    left: Math.floor(width / 4),
    top: Math.floor(height * 0.04),
    width: size,
    height: size,
  });
}

export async function build(source: string, out: string): Promise<Manifest> {
  const manifest: Manifest = {};
  const frames: { id: string; data: Buffer }[] = [];

  async function add(id: string, image: Sharp | undefined, file: string, placeholder = false) {
    if (!image) {
      manifest[id] = { file: null, width: 0, height: 0, placeholder: true };
      return;
    }
    const { data, info } = await image.webp({ quality: 85 }).toBuffer({ resolveWithObject: true });
    mkdirSync(dirname(join(out, file)), { recursive: true });
    writeFileSync(join(out, file), data);
    manifest[id] = { file, width: info.width, height: info.height, placeholder };
  }
  const resized = (path: string | undefined, width: number) =>
    path ? sharp(path).resize({ width, withoutEnlargement: true }) : undefined;

  const tarot = join(source, '06_塔羅/插圖_風格B');
  for (const card of [...MAJOR_TAROT, ...MINOR_TAROT]) {
    const prefix =
      'number' in card
        ? `${String(card.number).padStart(2, '0')}_`
        : `${SUITS[card.suit]}${String(card.rank).padStart(2, '0')}`;
    const path = find(tarot, (n) => n.startsWith(prefix));
    await add(card.templateId, resized(path, 512), `tarot/${card.templateId}.webp`);
  }
  for (const item of ITEMS) {
    const prefix = `${String(item.number).padStart(2, '0')}_`;
    const path = find(join(source, '01_道具卡/印刷檔'), (n) => n.startsWith(prefix));
    await add(item.templateId, resized(path, 384), `items/${item.templateId}.webp`);
  }

  for (const role of ROLES) {
    const path = find(join(source, '02_角色'), (n) => stem(n) === role.name);
    const image = path ? (await avatar(path)).resize(CELL, CELL) : undefined;
    const id = `avatar_${role.id.toLowerCase()}`;
    await add(id, image, `avatars/${id}.webp`);
    if (path)
      frames.push({ id, data: await (await avatar(path)).resize(CELL, CELL).png().toBuffer() });
  }
  for (const sheet of SHEETS) {
    const path = find(join(source, '04_棋盤與格子'), (n) => stem(n) === sheet.file);
    for (let i = 0; i < sheet.count; i++) {
      const id = `${sheet.id}_${String(i + 1).padStart(2, '0')}`;
      const image = path ? (await cell(path, 4, i)).resize(CELL, CELL) : undefined;
      await add(id, image, `tiles/${id}.webp`);
      if (path)
        frames.push({
          id,
          data: await (await cell(path, 4, i)).resize(CELL, CELL).png().toBuffer(),
        });
    }
  }

  const board = find(join(source, '04_棋盤與格子'), (n) => stem(n) === '棋盤底圖');
  await add('board_background', resized(board, 1024), 'board/background.webp');
  for (const [id, name] of [
    ['back_item', '道具牌背'],
    ['back_constellation', '星座牌背'],
  ] as const) {
    const path = find(join(source, '03_牌背'), (n) => n.startsWith(name));
    await add(id, resized(path, 512), `backs/${id}.webp`);
  }

  const relicSheet = find(join(source, '05_聖物'), () => true);
  const tarotBack = find(source, (n) => stem(n) === '牌背設計2');
  for (const id of REQUIRED_ROWS.flat()) {
    // 正式素材交來後，檔名等於 id 就會自動取代暫代圖
    const delivered = find(source, (n) => stem(n) === id);
    const relic = RELICS.indexOf(id);
    if (delivered) await add(id, sharp(delivered), `art/${id}.webp`);
    else if (relic >= 0 && relicSheet)
      await add(id, (await cell(relicSheet, 2, relic)).resize(512, 512), `art/${id}.webp`, true);
    else if (id === 'tarot_back' && tarotBack)
      // 需求單：沿用「牌背設計2」，只裁成塔羅比例
      await add(id, sharp(tarotBack).resize(512, 878), `art/${id}.webp`);
    else await add(id, undefined, '');
  }

  if (frames.length > 0) await atlas(out, frames);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

/** 棋盤用的小圖打成一張圖集（Phaser 的 JSON Hash 格式） */
async function atlas(out: string, frames: { id: string; data: Buffer }[]) {
  const at = (i: number) => ({
    x: (i % ATLAS_COLUMNS) * CELL,
    y: Math.floor(i / ATLAS_COLUMNS) * CELL,
  });
  const image = sharp({
    create: {
      width: ATLAS_COLUMNS * CELL,
      height: Math.ceil(frames.length / ATLAS_COLUMNS) * CELL,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  }).composite(frames.map((f, i) => ({ input: f.data, left: at(i).x, top: at(i).y })));
  writeFileSync(join(out, 'atlas-board.webp'), await image.webp({ quality: 85 }).toBuffer());
  const json = {
    frames: Object.fromEntries(
      frames.map((f, i) => [f.id, { frame: { ...at(i), w: CELL, h: CELL } }]),
    ),
    meta: { image: 'atlas-board.webp' },
  };
  writeFileSync(join(out, 'atlas-board.json'), `${JSON.stringify(json, null, 2)}\n`);
}
