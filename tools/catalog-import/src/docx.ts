import { readZipEntry } from './zip.ts';

export type Table = string[][];

const decode = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

/** 取出段落文字：w:t 串接，w:tab 轉空白，w:br 轉換行 */
function paragraphText(xml: string): string {
  let out = '';
  const re = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    if (m[1] !== undefined) out += decode(m[1]);
    else out += m[0] === '<w:tab/>' ? ' ' : '\n';
  }
  return out;
}

/** 依序取出文件中所有最外層表格（不處理巢狀表格） */
export function readDocxTables(docx: Buffer): Table[] {
  const xml = readZipEntry(docx, 'word/document.xml').toString('utf8');
  const tables: Table[] = [];
  const tblRe = /<w:tbl>([\s\S]*?)<\/w:tbl>/g;
  for (let t = tblRe.exec(xml); t; t = tblRe.exec(xml)) {
    const rows: string[][] = [];
    const trRe = /<w:tr[ >]([\s\S]*?)<\/w:tr>/g;
    const body = t[1] ?? '';
    for (let r = trRe.exec(body); r; r = trRe.exec(body)) {
      const cells: string[] = [];
      const tcRe = /<w:tc>([\s\S]*?)<\/w:tc>/g;
      const rowXml = r[1] ?? '';
      for (let c = tcRe.exec(rowXml); c; c = tcRe.exec(rowXml)) {
        const paras = (c[1] ?? '')
          .split(/<\/w:p>/)
          .map(paragraphText)
          .filter((s) => s !== '');
        cells.push(paras.join('\n').trim());
      }
      rows.push(cells);
    }
    tables.push(rows);
  }
  return tables;
}

/** 依表頭找表格；同表頭多個時取第 n 個（從 0 起算） */
export function findTables(tables: Table[], header: string[]): Table[] {
  return tables.filter((t) => header.every((h, i) => t[0]?.[i] === h));
}
