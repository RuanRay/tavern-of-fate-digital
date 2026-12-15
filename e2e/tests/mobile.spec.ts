import { expect, test } from '@playwright/test';

test.describe('手機', () => {
  test('開啟後連線並顯示歡迎畫面', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: '命運酒館' })).toBeVisible();
    await expect(page.getByText('已連線')).toBeVisible();
    // 手機 DOM 允許 0.2% 像素差（04_驗證與測試規範 §8）
    await expect(page).toHaveScreenshot('welcome.png', { maxDiffPixelRatio: 0.002 });
  });

  test('畫面不會水平捲動', async ({ page }) => {
    await page.goto('/');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
