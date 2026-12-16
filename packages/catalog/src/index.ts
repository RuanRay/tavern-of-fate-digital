/**
 * 卡表（規格書 §9）：schema、原文資料、查詢與棋盤索引、印刷清單解析。
 */
export * from './schema.ts';
export * from './data.ts';
export * from './lookup.ts';
export const BOARD_TILE_COUNT = 28;
export const MOVEMENT_DIE_SIDES = 8;
export const TAROT_MAJOR_COUNT = 22;
export const TAROT_MINOR_COUNT = 56;
export const ITEM_TEMPLATE_COUNT = 42;
export const ITEM_CARD_TOTAL = 91;
export const RELIC_COUNT = 3;
export const ITEM_PRICE_BY_RARITY = { 普通: 3, 稀有: 5, 史詩: 7, 傳說: 9 } as const;

export interface PrintListRow {
  number: string;
  name: string;
  rarity: string;
  category: string;
  copies: number;
  fileName: string;
}

export interface PrintList {
  rows: PrintListRow[];
  /** CSV 最後的「合計」列；沒有時為 null */
  declaredTotal: number | null;
}

/** 解析 docs/rules/印刷清單.csv（欄位：編號,名稱,等級,類別,張數,檔名；最後一列為合計） */
export function parsePrintList(csv: string): PrintList {
  const lines = csv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '');
  const [header, ...body] = lines;
  if (header?.trim() !== '編號,名稱,等級,類別,張數,檔名') {
    throw new Error(`印刷清單欄位不符：${header ?? '(空白)'}`);
  }
  const rows: PrintListRow[] = [];
  let declaredTotal: number | null = null;
  body.forEach((line, i) => {
    const cells = line.split(',');
    const [number, name, rarity, category, copies, fileName] = cells;
    if (cells.length === 6 && !number && name === '合計') {
      declaredTotal = Number(copies);
      return;
    }
    if (cells.length !== 6 || !number || !name || !rarity || !category || !copies || !fileName) {
      throw new Error(`印刷清單第 ${i + 2} 列格式錯誤：${line}`);
    }
    rows.push({ number, name, rarity, category, copies: Number(copies), fileName });
  });
  return { rows, declaredTotal };
}
