/** 一鍵回報問題（規格書 §15.4）：手機送出 → 大螢幕回傳截圖並顯示提示 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, newPhone, TABLE_SCREEN_KEY, test } from './table.ts';

interface ScreenHooks extends Window {
  __tavernTexts?: { text: string }[];
}

test.describe('回報問題', () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ seed: '1,2,3,4' });

  test('報告資料夾有大螢幕截圖與描述', async ({ page, table, browser }) => {
    await page.goto(`${table.url}screen/?key=${TABLE_SCREEN_KEY}`);
    await expect(page.locator('body')).toHaveAttribute('data-connection', 'connected');
    const host = await newPhone(browser, table, '阿凱');
    await newPhone(browser, table, '小芸');
    await newPhone(browser, table, '大熊');
    await host.getByRole('button', { name: '開始遊戲' }).click();
    await host.getByRole('button', { name: '開始冒險' }).click();
    await host.getByRole('button', { name: '設定' }).click();
    await host.getByRole('button', { name: '回報問題' }).click();
    await host.getByLabel(/發生了什麼事/).fill('畫面卡住');
    await host.getByRole('button', { name: '送出回報' }).click();
    await expect(host.getByText('已記錄問題回報')).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as ScreenHooks).__tavernTexts?.some((t) => t.text === '已記錄問題回報'),
        ),
      )
      .toBe(true);

    const reports = join(table.dataDir, 'reports');
    const dir = join(reports, readdirSync(reports)[0] ?? '');
    // 伺服器最多等大螢幕 10 秒
    await expect.poll(() => existsSync(join(dir, 'screen.png')), { timeout: 12_000 }).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8'))).toMatchObject({
      description: '畫面卡住',
      screenshots: { screen: 'OK' },
    });
    expect(readFileSync(join(dir, 'screen.png')).length).toBeGreaterThan(20_000);
  });
});
