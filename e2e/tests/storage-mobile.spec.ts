/** 手機大廳的存檔提示（規格書 §13.7）：只給房主 */
import { readFileSync } from 'node:fs';
import type { PrivateView, PublicView } from '../../packages/protocol/src/index.ts';
import { expect, fullHeight, shot, test } from './table.ts';

const DIR = new URL('../../packages/protocol/fixtures/', import.meta.url);
const read = (file: string): unknown => JSON.parse(readFileSync(new URL(file, DIR), 'utf8'));
interface PhoneHooks extends Window {
  __tavernView?: (msg: unknown) => void;
}

test('磁碟空間不足：房主大廳顯示提示', async ({ page }) => {
  await fullHeight(page);
  await page.goto('/?fixture');
  const view = read('view-lobby.json') as PublicView;
  view.houseRules.penaltyTheme = 'PURE_BOARDGAME';
  view.storageWarning = 'LOW_DISK';
  const me = read('private-p1.json') as PrivateView;
  me.isHost = true;
  await page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
    stateVersion: 1,
    publicView: view,
    privateView: me,
  });
  await expect(page.getByText('磁碟空間不足')).toBeVisible();
  await shot(page, 'lobby-low-disk');
});
