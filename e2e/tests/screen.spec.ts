import { expect, test, type Page } from '@playwright/test';
import { SCREEN_KEY } from '../playwright.config.ts';

/** packages/protocol/fixtures 的公開投影（P1-38） */
const FIXTURES = [
  'view-lobby',
  'view-turn-start',
  'duel-in-progress',
  'duel-verdict',
  'view-blackout',
  'view-game-over',
];

/** fixture 模式下大螢幕掛在 window 上的測試介面（apps/screen-client/src/view-source.ts） */
interface ScreenHooks {
  __tavernTexts?: DrawnText[];
}

interface DrawnText {
  text: string;
  size: number;
  height: number;
  kind: 'stat' | 'number' | 'text';
}

/** 開 fixture 模式並等第一份投影畫完 */
async function openFixture(page: Page, name: string): Promise<void> {
  await page.goto(`/screen/?fixture=${name}`);
  await expect(page.locator('body')).toHaveAttribute('data-rendered-version', '1');
}

test.describe('大螢幕', () => {
  test('帶正確密鑰時連線並顯示大廳', async ({ page }) => {
    await page.goto(`/screen/?key=${SCREEN_KEY}`);
    await expect(page.locator('body')).toHaveAttribute('data-connection', 'connected');
    await expect(page.locator('canvas')).toBeVisible();
    // 真伺服器的 PIN 與區網 IP 每次不同，不比對截圖；大廳外觀由 view-lobby 的截圖把關
    await expect(page.locator('body')).toHaveAttribute('data-phase', 'LOBBY');
  });

  test('密鑰錯誤時拒絕連線', async ({ page }) => {
    await page.goto('/screen/?key=wrong');
    await expect(page.locator('body')).toHaveAttribute('data-connection', 'error');
  });

  for (const name of FIXTURES) {
    test(`A1 ${name} 截圖 1920×1080`, async ({ page }) => {
      await openFixture(page, name);
      expect(page.viewportSize()).toEqual({ width: 1920, height: 1080 });
      await expect(page).toHaveScreenshot(`${name}.png`, { maxDiffPixelRatio: 0.01 });
    });
  }

  test('A2 文字高度：三大數值 ≥ 36 px、其他數值 ≥ 28 px、內文 ≥ 22 px', async ({ page }) => {
    for (const name of FIXTURES.filter((f) => f !== 'view-lobby')) {
      await openFixture(page, name);
      const texts = await page.evaluate(() => (window as Window & ScreenHooks).__tavernTexts ?? []);
      // 結算畫面是獨立版面（P3-06），底下沒有棋盤，文字較少
      expect(texts.length, name).toBeGreaterThan(name === 'view-game-over' ? 30 : 50);
      const min = { stat: 36, number: 28, text: 22 };
      const bad = texts.filter((t) => t.size < min[t.kind] || t.height < min[t.kind]);
      expect(bad, name).toEqual([]);
      expect(texts.filter((t) => t.kind === 'stat').length, name).toBeGreaterThan(0);
    }
  });
});
