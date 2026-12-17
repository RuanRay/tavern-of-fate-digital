import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * 資料目錄（規格書 §13.7）。
 * MVP：專案根目錄的 data/；Electron 版由主程序以 DATA_DIR 傳入 app.getPath('userData')/data。
 * 不得寫死路徑，也不得寫進安裝目錄。
 */
export function resolveDataDir(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): string {
  const dir = env['DATA_DIR'] ? resolve(env['DATA_DIR']) : resolve(cwd, 'data');
  mkdirSync(resolve(dir, 'saves'), { recursive: true });
  return dir;
}
