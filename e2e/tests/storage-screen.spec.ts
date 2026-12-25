/** 存檔提示（規格書 §13.7）：遊戲中放在紀錄框，大廳放在開始提示下方 */
import { readFileSync } from 'node:fs';
import type { PublicView } from '../../packages/protocol/src/index.ts';
import { expect, test } from '@playwright/test';

const DIR = new URL('../../packages/protocol/fixtures/', import.meta.url);
interface ScreenHooks extends Window {
  __tavernView?: (msg: unknown) => void;
  __tavernTexts?: { text: string }[];
}

for (const [fixture, warning, words, name] of [
  ['view-turn-start', 'SAVE_FAILED', '目前無法存檔', 'storage-failed'],
  ['view-lobby', 'LOW_DISK', '磁碟空間不足，請房主清理舊存檔', 'storage-low'],
] as const) {
  test(`存檔提示：${warning}`, async ({ page }) => {
    await page.goto(`/screen/?fixture=${fixture}`);
    await expect(page.locator('body')).toHaveAttribute('data-rendered-version', '1');
    const view = JSON.parse(readFileSync(new URL(`${fixture}.json`, DIR), 'utf8')) as PublicView;
    view.storageWarning = warning;
    await page.evaluate((msg) => (window as ScreenHooks).__tavernView?.(msg), {
      stateVersion: 2,
      publicView: view,
    });
    await expect(page.locator('body')).toHaveAttribute('data-rendered-version', '2');
    const texts = await page.evaluate(
      () => (window as ScreenHooks).__tavernTexts?.map((t) => t.text) ?? [],
    );
    expect(texts).toContain(words);
    await expect(page).toHaveScreenshot(`${name}.png`, { maxDiffPixelRatio: 0.01 });
  });
}
