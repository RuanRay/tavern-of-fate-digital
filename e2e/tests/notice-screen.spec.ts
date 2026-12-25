/** 大螢幕公告橫幅（規格書 §13）：用 fixture 模式送固定資料 */
import { readFileSync } from 'node:fs';
import type { PublicView } from '../../packages/protocol/src/index.ts';
import { expect, test, type Page } from '@playwright/test';

const FILE = new URL('../../packages/protocol/fixtures/view-turn-start.json', import.meta.url);
interface ScreenHooks extends Window {
  __tavernView?: (msg: unknown) => void;
  __tavernTexts?: { text: string }[];
  __hideBanner?: () => void;
}
const texts = (page: Page) =>
  page.evaluate(() => (window as ScreenHooks).__tavernTexts?.map((t) => t.text) ?? []);

test('公告：新的才顯示，幾秒後收起', async ({ page }) => {
  // 攔下橫幅的 8 秒計時器，拍完圖再手動觸發：截圖不受機器快慢影響
  await page.addInitScript(() => {
    const real = window.setTimeout.bind(window);
    Object.assign(window, {
      setTimeout: (fn: () => void, ms?: number) => {
        if (ms !== 8000) return real(fn, ms);
        (window as ScreenHooks).__hideBanner = fn;
        return 0;
      },
    });
  });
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
  await expect(page).toHaveScreenshot('notice.png', { maxDiffPixelRatio: 0.01 });
  await page.evaluate(() => (window as ScreenHooks).__hideBanner?.());
  expect(await texts(page)).not.toContain('由 玩家3 暫代房主');
});
