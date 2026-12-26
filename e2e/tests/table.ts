/** 手機端對端測試用的牌桌：每個測試啟動一台真的伺服器（隨機埠、暫存資料目錄） */
import { test as base, expect, type Browser, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SERVER_DIR = fileURLToPath(new URL('../../apps/game-server/', import.meta.url));
const tsx = createRequire(join(SERVER_DIR, 'package.json')).resolve('tsx');

export interface Table {
  url: string;
  pin: string;
  /** 伺服器的資料目錄（檢查寫出的檔案用） */
  dataDir: string;
}

/** 固定種子時大螢幕用的密鑰 */
export const TABLE_SCREEN_KEY = 'e2e-table-key';

export const test = base.extend<{ table: Table; seed: string }>({
  /** 有給種子時開啟測試模式：固定開局、跳過演出 */
  seed: ['', { option: true }],
  table: async ({ browserName, seed }, use) => {
    const dir = mkdtempSync(join(tmpdir(), `tavern-e2e-${browserName}-`));
    const child = spawn(process.execPath, ['--import', pathToFileURL(tsx).href, 'src/main.ts'], {
      cwd: SERVER_DIR,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: '0',
        DATA_DIR: dir,
        ...(seed
          ? {
              TAVERN_E2E: '1',
              E2E_SEED: seed,
              E2E_SKIP_SCRIPTS: '1',
              SCREEN_KEY: TABLE_SCREEN_KEY,
            }
          : {}),
      },
    });
    try {
      const table = await new Promise<Table>((resolve, reject) => {
        let out = '';
        const read = (chunk: Buffer) => {
          out += chunk.toString('utf8');
          const port = /（埠 (\d+)/.exec(out)?.[1];
          const pin = /房間 PIN：(\d{4})/.exec(out)?.[1];
          if (port && pin) resolve({ url: `http://127.0.0.1:${port}/`, pin, dataDir: dir });
        };
        child.stdout.on('data', read);
        child.stderr.on('data', read);
        child.on('exit', () => reject(new Error(`伺服器沒有啟動：${out}`)));
      });
      await use(table);
    } finally {
      const gone = new Promise((resolve) => child.once('exit', resolve));
      if (child.exitCode === null && child.kill()) await gone;
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    }
  },
});
export { expect };

/** 截圖規格 390×844／360×800（裝置設定扣掉了瀏覽器列）；要在開啟頁面前設定 */
export async function fullHeight(page: Page): Promise<void> {
  const width = page.viewportSize()?.width ?? 390;
  await page.setViewportSize({ width, height: width === 360 ? 800 : 844 });
}

export async function fillJoin(page: Page, pin: string, nickname: string): Promise<void> {
  await page.getByLabel(/^房間 PIN/).fill(pin);
  await page.getByLabel('暱稱').fill(nickname);
  await page.getByLabel(/^座位 PIN/).fill('8264');
  await page.getByRole('button', { name: '加入' }).click();
}

/** 入座並通過 18 歲提醒，停在大廳 */
export async function sit(page: Page, table: Table, nickname: string): Promise<Page> {
  await page.goto(`${table.url}?pin=${table.pin}`);
  await fillJoin(page, table.pin, nickname);
  await page.getByRole('button', { name: /我已滿 18 歲/ }).click();
  await expect(page.getByText(`${nickname}（你）`)).toBeVisible();
  return page;
}

/** 另一支手機入座 */
export const newPhone = async (browser: Browser, table: Table, nickname: string) =>
  sit(await (await browser.newContext()).newPage(), table, nickname);

/** 截圖前把隨機的房號換成固定值 */
export async function shot(page: Page, name: string): Promise<void> {
  for (const el of await page.getByTestId('room-no').all())
    await el.evaluate((x) => (x.textContent = x.textContent.replace(/\d{4}/, '4827')));
  await expect(page).toHaveScreenshot(`${name}.png`, { maxDiffPixelRatio: 0.002 });
}
