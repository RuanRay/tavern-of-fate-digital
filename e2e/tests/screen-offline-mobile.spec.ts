/** 大螢幕離線黃條（規格書 §11.7）：用 ?fixture 送固定資料 */
import { readFileSync } from 'node:fs';
import type { PrivateView, PublicView } from '../../packages/protocol/src/index.ts';
import { expect, fullHeight, shot, test } from './table.ts';

const DIR = new URL('../../packages/protocol/fixtures/', import.meta.url);
const read = (file: string): unknown => JSON.parse(readFileSync(new URL(file, DIR), 'utf8'));
interface PhoneHooks extends Window {
  __tavernView?: (msg: unknown) => void;
}

test('§11.7 大螢幕離線時手機顯示黃條，回來後消失', async ({ page }) => {
  await fullHeight(page);
  await page.goto('/?fixture');
  const view = read('view-turn-start.json') as PublicView;
  view.houseRules.penaltyTheme = 'PURE_BOARDGAME';
  const me = read('private-p1.json') as PrivateView;
  const show = (stateVersion: number, screenOnline: boolean) =>
    page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
      stateVersion,
      publicView: { ...view, screenOnline },
      privateView: me,
    });
  await show(1, true);
  await page.getByRole('button', { name: '開始冒險' }).click();
  await expect(page.getByText('大螢幕離線')).toHaveCount(0);
  await show(2, false);
  await expect(page.getByText('大螢幕離線')).toBeVisible();
  await shot(page, 'screen-offline');
  await show(3, true);
  await expect(page.getByText('大螢幕離線')).toHaveCount(0);
});
