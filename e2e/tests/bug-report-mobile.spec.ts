/** 手機回報問題表單（規格書 §15.4） */
import { readFileSync } from 'node:fs';
import type { PrivateView, PublicView } from '../../packages/protocol/src/index.ts';
import { expect, fullHeight, shot, test } from './table.ts';

const DIR = new URL('../../packages/protocol/fixtures/', import.meta.url);
const read = (file: string): unknown => JSON.parse(readFileSync(new URL(file, DIR), 'utf8'));
interface PhoneHooks extends Window {
  __tavernView?: (msg: unknown) => void;
}

test('回報問題表單', async ({ page }) => {
  await fullHeight(page);
  await page.goto('/?fixture');
  const view = read('view-turn-start.json') as PublicView;
  view.houseRules.penaltyTheme = 'PURE_BOARDGAME';
  await page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
    stateVersion: 1,
    publicView: view,
    privateView: read('private-p1.json') as PrivateView,
  });
  await page.getByRole('button', { name: '開始冒險' }).click();
  await page.getByRole('button', { name: '設定' }).click();
  await page.getByRole('button', { name: '回報問題' }).click();
  await expect(page.getByRole('button', { name: '送出回報' })).toBeVisible();
  await shot(page, 'bug-report');
});
