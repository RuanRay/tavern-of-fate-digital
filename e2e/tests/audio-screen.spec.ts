/** 任務 P3-07：大螢幕音量、靜音與 M 鍵（規格書 §11.5） */
import { expect, test, type Page } from '@playwright/test';
import type { AudioSettings } from '../../packages/protocol/src/index.ts';
import { SCREEN_KEY } from '../playwright.config.ts';

interface ScreenHooks extends Window {
  __tavernAudio?: (audio: AudioSettings) => void;
  __tavernTexts?: { text: string }[];
}

const AUDIO: AudioSettings = { master: 80, music: 60, sfx: 80, muted: false };

const texts = async (page: Page) =>
  (await page.evaluate(() => (window as ScreenHooks).__tavernTexts ?? [])).map((t) => t.text);

const send = (page: Page, audio: AudioSettings) =>
  page.evaluate((a) => (window as ScreenHooks).__tavernAudio?.(a), audio);

test('A1 沒有音檔時不丟錯，靜音圖示常駐、音量圖示短暫顯示', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // 結算畫面沒有會淡出的事件紀錄，截圖才穩定
  await page.goto('/screen/?fixture=view-game-over');
  await expect(page.locator('body')).toHaveAttribute('data-rendered-version', '1');

  await send(page, AUDIO);
  expect(await texts(page)).not.toContain('音量 80');
  await send(page, { ...AUDIO, master: 40 });
  expect(await texts(page)).toContain('音量 40');
  await expect.poll(() => texts(page)).not.toContain('音量 40');

  await send(page, { ...AUDIO, muted: true });
  await expect(page.locator('body')).toHaveAttribute('data-muted', 'yes');
  // 超過短暫顯示的 1.5 秒後仍在
  await page.waitForTimeout(2000);
  expect(await texts(page)).toContain('靜音');
  // CI 上軟體繪圖一張 1920×1080 可能超過預設的 5 秒
  await expect(page).toHaveScreenshot('audio-muted.png', {
    maxDiffPixelRatio: 0.01,
    timeout: 15_000,
  });
  expect(errors).toEqual([]);
});

test('A2 M 鍵切換靜音並同步給伺服器', async ({ page }) => {
  await page.goto(`/screen/?key=${SCREEN_KEY}`);
  const body = page.locator('body');
  await expect(body).toHaveAttribute('data-muted', /yes|no/);
  const before = await body.getAttribute('data-muted');
  const after = before === 'yes' ? 'no' : 'yes';
  // 畫面只在收到伺服器回送的設定後才改變
  await page.keyboard.press('m');
  await expect(body).toHaveAttribute('data-muted', after);
  await page.reload();
  await expect(body).toHaveAttribute('data-muted', after);
  await page.keyboard.press('M');
  await expect(body).toHaveAttribute('data-muted', before ?? 'no');
});
