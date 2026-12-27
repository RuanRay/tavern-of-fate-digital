/** 任務 P3-08：規則速查、卡牌圖鑑與第一局教學提示 */
import { readFileSync } from 'node:fs';
import type { PrivateView, PublicView } from '../../packages/protocol/src/index.ts';
import { expect, fullHeight, shot, test } from './table.ts';

const DIR = new URL('../../packages/protocol/fixtures/', import.meta.url);
const read = (file: string): unknown => JSON.parse(readFileSync(new URL(file, DIR), 'utf8'));
interface PhoneHooks extends Window {
  __tavernView?: (msg: unknown) => void;
}

async function open(page: import('@playwright/test').Page) {
  await fullHeight(page);
  await page.goto('/?fixture');
  const view = read('view-turn-start.json') as PublicView;
  view.houseRules.penaltyTheme = 'PURE_BOARDGAME';
  await page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
    stateVersion: 1,
    publicView: view,
    privateView: read('private-p1.json') as PrivateView,
  });
}

test('A3 教學提示可關閉且不再出現', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('note')).toBeVisible();
  await shot(page, 'tutorial-hint');
  await page.getByRole('button', { name: '知道了' }).click();
  await expect(page.getByRole('note')).toHaveCount(0);
  await open(page);
  await expect(page.getByRole('heading', { name: '命運替你抽到' })).toBeVisible();
  await expect(page.getByRole('note')).toHaveCount(0);
});

test('A2 情報分頁開啟圖鑑，熱區 ≥ 44 px、文字 ≥ 14 px', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: '開始冒險' }).click();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.getByRole('tab', { name: '情報' }).click();
  await page.getByRole('button', { name: '卡牌圖鑑' }).click();
  await page.getByText('道具（42）').click();
  await shot(page, 'codex-items');
  const bad = await page.evaluate(() => ({
    small: Array.from(document.querySelectorAll('dialog button, dialog summary'))
      .filter((el) => el.getBoundingClientRect().height < 44)
      .map((el) => el.outerHTML),
    tiny: Array.from(document.querySelectorAll('dialog[open] *'))
      .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 14)
      .map((el) => el.outerHTML),
  }));
  expect(bad).toEqual({ small: [], tiny: [] });
  await page.getByRole('button', { name: '收起' }).click();
  await page.getByRole('button', { name: '規則速查' }).click();
  await expect(page.getByText('小遊戲（8）')).toBeVisible();
});
