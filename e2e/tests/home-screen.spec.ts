/** 大螢幕首頁的鍵盤操作：↑↓ 選、Enter 按、Esc 返回 */
import type { Page } from '@playwright/test';
import { expect, TABLE_SCREEN_KEY, test } from './table.ts';

interface ScreenHooks extends Window {
  __tavernButtons?: { label: string }[];
}
const labels = (page: Page) =>
  page.evaluate(() => (window as ScreenHooks).__tavernButtons?.map((b) => b.label) ?? []);

test.describe('大螢幕首頁', () => {
  test.use({ seed: '1,2,3,4' });

  test('鍵盤可以開關設定、進大廳、回首頁', async ({ page, table }) => {
    await page.goto(`${table.url}screen/?key=${TABLE_SCREEN_KEY}`);
    await expect.poll(() => labels(page)).toEqual(['設定', '離開', '開新局']);
    // 還沒選任何一項時 Enter 沒有作用
    await page.keyboard.press('Enter');
    expect(await labels(page)).toHaveLength(3);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect.poll(() => labels(page)).toContain('關閉');
    await page.keyboard.press('Escape');
    await expect.poll(() => labels(page)).toEqual(['設定', '離開', '開新局']);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect.poll(() => labels(page)).toContain('返回首頁');
    await page.keyboard.press('Escape');
    await expect.poll(() => labels(page)).toContain('開新局');
  });
});
