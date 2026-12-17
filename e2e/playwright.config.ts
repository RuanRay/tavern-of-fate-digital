import { defineConfig, devices } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 3100;
export const SCREEN_KEY = 'e2e-screen-key';

// 本機沒有 Playwright 下載的 Chromium 時，可用 PW_CHROME_CHANNEL=chrome 改用已安裝的 Chrome
const chromeChannel = process.env['PW_CHROME_CHANNEL'];
const chromium = chromeChannel ? { channel: chromeChannel } : {};

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: true,
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? [['list'], ['html', { open: 'never' }]] : 'list',
  // 基準截圖與平台無關的路徑；第一次執行時建立（見 README「截圖基準」）
  snapshotPathTemplate: '{testDir}/../__screenshots__/{projectName}/{arg}{ext}',
  updateSnapshots: 'missing',
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'retain-on-failure' },
  projects: [
    {
      name: 'screen',
      testMatch: /screen\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], ...chromium, viewport: { width: 1920, height: 1080 } },
    },
    { name: 'mobile-ios', testMatch: /mobile\.spec\.ts/, use: { ...devices['iPhone 14'] } },
    {
      name: 'mobile-android',
      testMatch: /mobile\.spec\.ts/,
      use: { ...devices['Pixel 7'], ...chromium },
    },
    {
      name: 'mobile-small',
      testMatch: /mobile\.spec\.ts/,
      use: {
        ...devices['Desktop Chrome'],
        ...chromium,
        viewport: { width: 360, height: 800 },
        hasTouch: true,
        isMobile: true,
      },
    },
    {
      // 計時測試：等其他專案跑完才單獨執行
      name: 'screen-perf',
      testMatch: /screen-perf\.spec\.ts/,
      dependencies: ['screen', 'mobile-ios', 'mobile-android', 'mobile-small'],
      use: { ...devices['Desktop Chrome'], ...chromium, viewport: { width: 1920, height: 1080 } },
    },
  ],
  webServer: {
    // 先執行 pnpm build（根目錄 pnpm e2e 會自動建置）
    command: 'pnpm --filter @tavern/game-server start',
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      NODE_ENV: 'production',
      PORT: String(PORT),
      DATA_DIR: join(tmpdir(), 'tavern-e2e-data'),
      TAVERN_E2E: '1',
      SCREEN_KEY,
    },
  },
});
