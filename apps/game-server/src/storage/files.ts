/** 靜態檔案（已建置的前端頁面）的讀取。伺服器其他地方不直接用 node:fs（任務 P2-16）。 */
import { createReadStream, statSync, type ReadStream } from 'node:fs';

export function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

export const openFile = (path: string): ReadStream => createReadStream(path);
