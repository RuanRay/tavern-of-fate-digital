/** 大螢幕公告橫幅（規格書 §13）：用 fixture 模式送固定資料 */
import { readFileSync } from 'node:fs';
import type { PublicView } from '../../packages/protocol/src/index.ts';
import { expect, test, type Page } from '@playwright/test';

const FILE = new URL('../../packages/protocol/fixtures/view-turn-start.json', import.meta.url);
interface ScreenHooks extends Window {
  __tavernView?: (msg: unknown) => void;
  __tavernTexts?: { text: string }[];
}
const texts = (page: Page) =>
  page.evaluate(() => (window as ScreenHooks).__tavernTexts?.map((t) => t.text) ?? []);

test('公告：新的才顯示，幾秒後收起', async ({ page }) => {
  await page.goto('/screen/?fixture=view-turn-start');
  await expect(page.locator('body')).toHaveAttribute('data-rendered-version', '1');
  const view = JSON.parse(readFileSync(FILE, 'utf8')) as PublicView;
  view.notices = [
    ...(view.notices ?? []),
    { seq: 90, kind: 'SEAT_TAKEOVER', text: '座位 2 玩家2 已換機', at: 0 },
    { seq: 91, kind: 'HOST_DELEGATE', text: '由 玩家3 暫代房主', at: 0 },
  ];
  await page.evaluate((msg) => (window as ScreenHooks).__tavernView?.(msg), {
    stateVersion: 2,
    publicView: view,
  });
  await expect(page.locator('body')).toHaveAttribute('data-rendered-version', '2');
  expect(await texts(page)).toEqual(
    expect.arrayContaining(['座位 2 玩家2 已換機', '由 玩家3 暫代房主']),
  );
  // CI 用軟體繪圖，拍兩張穩定截圖超過預設的 5 秒
  await expect(page).toHaveScreenshot('notice.png', { maxDiffPixelRatio: 0.01, timeout: 15_000 });
  // 橫幅 8 秒後收起
  await expect.poll(() => texts(page), { timeout: 15_000 }).not.toContain('由 玩家3 暫代房主');
});
