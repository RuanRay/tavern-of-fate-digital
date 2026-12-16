/**
 * 受保護路徑（CLAUDE.md §3.1）。CI 檢查與 Claude Code hook 共用這份清單。
 * 修改這份清單本身也受保護。
 */
export const PROTECTED_PATHS = [
  /^packages\/game-rules\/test\/scenarios\//,
  /^packages\/game-rules\/src\/invariants\.ts$/,
  /^packages\/game-rules\/test\/fixtures\/saves\//,
  /^packages\/protocol\/src\//,
  /^packages\/catalog\/data\/.*\.source\.json$/,
  /^packages\/catalog\/src\/schema\.ts$/,
  /^docs\/rules\//,
  /^CLAUDE\.md$/,
  /^scripts\/(check-protected-paths|protected-paths)\.mjs$/,
  /^eslint\.config\.js$/,
  /^\.dependency-cruiser\.cjs$/,
  /^\.github\/workflows\//,
  /^\.claude\/(settings\.json|hooks\/)/,
  /^e2e\/__screenshots__\//,
  // 第四版已完成並保留的部分（使用者 2026-12-16：已實作的部分保留）。
  // 修改需任務卡明寫「允許修改」並由人類核准（contract-change 標籤）。
  /^packages\/game-rules\/src\//,
  /^packages\/game-rules\/test\/engine\.test\.ts$/,
  /^packages\/catalog\/data\//,
  /^packages\/catalog\/src\//,
  /^tools\/catalog-import\/src\//,
  // 守則與驗收文件、測試數下限
  /^scripts\/(guard\.mjs|test-baseline\.json)$/,
  // 守則、驗收總表與任務卡本身（防止實作 AI 改寫驗收項目來「完成」任務）
  /^docs\/tasks\/(0\d_|P\d)/,
  /^docs\/agent\//,
  /^docs\/spec\//,
];

/** @param {string} relativePath 以倉庫根目錄為基準、使用 / 分隔的路徑 */
export function isProtected(relativePath) {
  return PROTECTED_PATHS.some((re) => re.test(relativePath));
}
