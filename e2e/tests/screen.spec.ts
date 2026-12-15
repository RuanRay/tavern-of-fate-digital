import { expect, test } from '@playwright/test';
import { SCREEN_KEY } from '../playwright.config.ts';

test.describe('大螢幕', () => {
  test('帶正確密鑰時連線並顯示大廳', async ({ page }) => {
    await page.goto(`/screen/?key=${SCREEN_KEY}`);
    await expect(page.locator('body')).toHaveAttribute('data-connection', 'connected');
    await expect(page.locator('canvas')).toBeVisible();
    // Phaser 畫面允許 1% 像素差（04_驗證與測試規範 §8）
    await expect(page).toHaveScreenshot('lobby.png', { maxDiffPixelRatio: 0.01 });
  });

  test('密鑰錯誤時拒絕連線', async ({ page }) => {
    await page.goto('/screen/?key=wrong');
    await expect(page.locator('body')).toHaveAttribute('data-connection', 'error');
  });
});
