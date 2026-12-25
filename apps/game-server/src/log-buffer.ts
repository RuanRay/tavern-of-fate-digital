/** 伺服器最近 500 行日誌（規格書 §15.4），只留在記憶體，回報問題時寫進主機的報告資料夾 */
import { format } from 'node:util';

const LIMIT = 500;
const lines: string[] = [];

for (const level of ['log', 'warn', 'error'] as const) {
  const real = console[level].bind(console);
  console[level] = (...args: unknown[]) => {
    // 大螢幕金鑰不進報告（報告可能交給開發者）
    const text = format(...args).replace(/key=[^\s&]+/g, 'key=***');
    lines.push(...text.split('\n').map((l) => `[${level}] ${l}`));
    lines.splice(0, lines.length - LIMIT);
    real(...args);
  };
}

export const recentLogs = (): string[] => [...lines];
