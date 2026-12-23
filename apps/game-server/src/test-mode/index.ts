/** 端對端測試旗標（P2-15）：只在 TAVERN_E2E=1 時由 main.ts 讀取 */
export function testModeOptions(env: NodeJS.ProcessEnv): {
  seed?: number[];
  scriptAckMs?: number;
} {
  if (env['TAVERN_E2E'] !== '1') return {};
  const seed = env['E2E_SEED']?.split(',').map(Number);
  return {
    ...(seed ? { seed } : {}),
    // 跳過演出：不等大螢幕播完就把投影送給手機
    ...(env['E2E_SKIP_SCRIPTS'] === '1' ? { scriptAckMs: 0 } : {}),
  };
}
