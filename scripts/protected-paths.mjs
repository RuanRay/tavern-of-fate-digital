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
];

/** @param {string} relativePath 以倉庫根目錄為基準、使用 / 分隔的路徑 */
export function isProtected(relativePath) {
  return PROTECTED_PATHS.some((re) => re.test(relativePath));
}
