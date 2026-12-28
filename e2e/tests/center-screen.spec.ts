/** 任務 P3-05：星座與月相、黑市展示列（規格書 §11.3） */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { PublicView } from '../../packages/protocol/src/index.ts';

interface ScreenHooks extends Window {
  __tavernView?: (msg: { stateVersion: number; publicView: PublicView }) => void;
  __tavernTexts?: { text: string; size: number; height: number }[];
}

const DIR = new URL('../../packages/protocol/fixtures/', import.meta.url);
const view = JSON.parse(readFileSync(new URL('view-turn-start.json', DIR), 'utf8')) as PublicView;

/** 月軌與「月相 x／12」方框那一塊（棋盤內庭下方） */
const MOON_AREA = { x: 730, y: 620, width: 460, height: 240 };

async function open(page: Page) {
  await page.goto('/screen/?fixture=view-turn-start');
  await expect(page.locator('body')).toHaveAttribute('data-rendered-version', '1');
}

test('A1 月相 1～12 各一張', async ({ page }) => {
  test.setTimeout(180_000);
  await open(page);
  const g = view.game;
  if (!g) throw new Error('範例沒有遊戲');
  for (let position = 1; position <= 12; position++) {
    g.moon = { position, max: 12 };
    await page.evaluate((msg) => (window as ScreenHooks).__tavernView?.(msg), {
      stateVersion: position + 1,
      publicView: view,
    });
    await expect(page.locator('body')).toHaveAttribute(
      'data-rendered-version',
      String(position + 1),
    );
    await expect(page).toHaveScreenshot(`moon-${position}.png`, {
      clip: MOON_AREA,
      maxDiffPixelRatio: 0.005,
      timeout: 15_000,
    });
  }
});

test('A2 黑市價格字 ≥ 28 px', async ({ page }) => {
  await open(page);
  const texts = await page.evaluate(() => (window as ScreenHooks).__tavernTexts ?? []);
  const prices = view.game?.blackMarket.map((m) => String(m.price)) ?? [];
  expect(prices.length).toBe(5);
  // 黑市標題之後依序是 5 組「名稱、價格」（棋盤格的「黑市」畫在前面）
  const title = texts.map((t) => t.text).lastIndexOf('黑市');
  const drawn = prices.map((_, i) => texts[title + 2 + i * 2]);
  expect(drawn.map((t) => t?.text)).toEqual(prices);
  for (const t of drawn) {
    expect(t?.size).toBeGreaterThanOrEqual(28);
    expect(t?.height).toBeGreaterThanOrEqual(28);
  }
});
