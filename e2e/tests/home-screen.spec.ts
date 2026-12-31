/** 大螢幕首頁的鍵盤操作：↑↓ 選、Enter 按、Esc 返回 */
import type { Page } from '@playwright/test';
import { expect, newPhone, TABLE_SCREEN_KEY, test } from './table.ts';

interface ScreenHooks extends Window {
  __tavernButtons?: { label: string; x: number; y: number; w: number; h: number }[];
  __tavernTexts?: { text: string }[];
}
const labels = (page: Page) =>
  page.evaluate(() => (window as ScreenHooks).__tavernButtons?.map((b) => b.label) ?? []);

const HOME = ['戰績與玩家', '設定', '離開', '開新局'];
const texts = (page: Page) =>
  page.evaluate(() => (window as ScreenHooks).__tavernTexts?.map((t) => t.text) ?? []);

test.describe('大螢幕首頁', () => {
  test.use({ seed: '1,2,3,4' });

  test('鍵盤可以開關設定、進大廳、回首頁', async ({ page, table }) => {
    await page.goto(`${table.url}screen/?key=${TABLE_SCREEN_KEY}`);
    await expect.poll(() => labels(page)).toEqual(HOME);
    // 還沒選任何一項時 Enter 沒有作用
    await page.keyboard.press('Enter');
    expect(await labels(page)).toEqual(HOME);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect.poll(() => labels(page)).toContain('關閉');
    await page.keyboard.press('Escape');
    await expect.poll(() => labels(page)).toEqual(HOME);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect.poll(() => labels(page)).toContain('返回首頁');
    await page.keyboard.press('Escape');
    await expect.poll(() => labels(page)).toContain('開新局');
  });

  test('遊戲中從設定離開，回首頁後可以接續', async ({ page, browser, table }) => {
    test.setTimeout(90_000);
    for (const name of ['阿凱', '小芸', '大熊']) await newPhone(browser, table, name);
    await page.goto(`${table.url}screen/?key=${TABLE_SCREEN_KEY}`);
    const press = async (label: string) => {
      await expect.poll(() => labels(page)).toContain(label);
      const b = await page.evaluate(
        (name) => (window as ScreenHooks).__tavernButtons?.find((x) => x.label === name),
        label,
      );
      if (b) await page.mouse.click(b.x + b.w / 2, b.y + b.h / 2);
    };
    await press('開新局');
    await press('開始遊戲');
    await expect(page.locator('body')).toHaveAttribute('data-phase', 'IN_GAME');
    await press('設定');
    await expect.poll(() => labels(page)).toContain('離開遊戲');
    await press('離開遊戲');
    // 第一次只是詢問
    await expect.poll(() => labels(page)).toContain('確定離開（保留進度）');
    await expect(page.locator('body')).toHaveAttribute('data-phase', 'IN_GAME');
    await press('確定離開（保留進度）');
    await expect(page.locator('body')).toHaveAttribute('data-phase', 'RESUME_LOBBY');
    await press('繼續上一局');
    await press('開始接續');
    await expect(page.locator('body')).toHaveAttribute('data-phase', 'IN_GAME');
  });

  test('戰績與玩家列出來過的人', async ({ page, browser, table }) => {
    await newPhone(browser, table, '阿凱');
    await page.goto(`${table.url}screen/?key=${TABLE_SCREEN_KEY}`);
    await expect.poll(() => labels(page)).toEqual(HOME);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect.poll(() => texts(page)).toContain('阿凱');
    expect(await texts(page)).toContain('局數');
    await page.keyboard.press('Escape');
    await expect.poll(() => labels(page)).toEqual(HOME);
  });
});
