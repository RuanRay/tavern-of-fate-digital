/** P2-20M 暫停、提前結束、結算後的房主選項：用 ?fixture 送固定資料 */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { PrivateView, PublicView } from '../../packages/protocol/src/index.ts';
import { expect, fullHeight, shot, test } from './table.ts';

const DIR = new URL('../../packages/protocol/fixtures/', import.meta.url);
const read = (file: string): unknown => JSON.parse(readFileSync(new URL(file, DIR), 'utf8'));
interface PhoneHooks extends Window {
  __tavernView?: (msg: unknown) => void;
  __tavernSent?: { event: string; payload: unknown }[];
}
const sent = (page: Page) => page.evaluate(() => (window as PhoneHooks).__tavernSent);
const AT = Date.UTC(2026, 0, 2, 12);

async function show(
  page: Page,
  isHost: boolean,
  change: Partial<PublicView> = {},
  file = 'view-turn-start.json',
) {
  await fullHeight(page);
  await page.goto('/?fixture');
  const view = read(file) as PublicView;
  view.houseRules.penaltyTheme = 'PURE_BOARDGAME';
  const me = read('private-p1.json') as PrivateView;
  me.isHost = isHost;
  await page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
    stateVersion: 1,
    publicView: view,
    privateView: me,
  });
  await page.getByRole('button', { name: '開始冒險' }).click();
  // 進主畫面後才套用暫停或倒數（遮罩會蓋住角色畫面）
  await page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
    stateVersion: 2,
    publicView: { ...view, ...change },
    privateView: me,
  });
}

test.describe('P2-20M 暫停與提前結束', () => {
  test('A1 輸入 END 才能送出提前結束', async ({ page }) => {
    await show(page, true);
    await page.getByRole('button', { name: '設定' }).click();
    const end = page.getByRole('button', { name: '提前結束本局' });
    const input = page.getByLabel(/請輸入 END/);
    await expect(end).toBeDisabled();
    await input.fill('end');
    await expect(end).toBeDisabled();
    await input.fill('END');
    await end.click();
    expect(await sent(page)).toContainEqual({
      event: 'C2S_HOST_END_GAME',
      payload: { confirm: 'END' },
    });
  });

  test('A2 倒數中房主可取消', async ({ page }) => {
    await page.clock.setFixedTime(AT);
    await show(page, true, { endCountdown: { endsAt: AT + 10_000 } });
    await expect(page.getByText('房主即將結束本局，剩 10 秒')).toBeVisible();
    await shot(page, 'end-countdown');
    await page.getByRole('button', { name: '取消結束' }).click();
    expect(await sent(page)).toContainEqual({
      event: 'C2S_HOST_END_GAME',
      payload: { cancel: true },
    });
  });

  test('A3 暫停遮罩擋住所有操作，返回鍵關不掉', async ({ page }) => {
    await show(page, false, { paused: true });
    const mask = page.getByRole('dialog', { name: '暫停中' });
    await expect(mask).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(mask).toBeVisible();
    await expect(page.getByRole('button', { name: '繼續遊戲' })).toHaveCount(0);
    await expect(page.locator('.tabs button').first().click({ timeout: 1000 })).rejects.toThrow();
    await shot(page, 'paused');
  });

  test('A3 房主在遮罩上可以繼續', async ({ page }) => {
    await show(page, true, { paused: true });
    await page.getByRole('button', { name: '繼續遊戲' }).click();
    expect(await sent(page)).toContainEqual({
      event: 'C2S_HOST_PAUSE',
      payload: { paused: false },
    });
  });

  test('A4 結算後只有房主看到再來一局與回到大廳', async ({ page }) => {
    await show(page, true, {}, 'view-game-over.json');
    await shot(page, 'game-over');
    await page.getByRole('button', { name: '再來一局' }).click();
    await page.getByRole('button', { name: '回到大廳' }).click();
    const events = (await sent(page))?.map((s) => s.event);
    expect(events).toEqual(['C2S_HOST_START_GAME', 'C2S_HOST_RETURN_LOBBY']);
  });

  test('A4 非房主結算後看不到這兩顆按鈕', async ({ page }) => {
    await show(page, false, {}, 'view-game-over.json');
    await expect(page.getByRole('button', { name: '再來一局' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '回到大廳' })).toHaveCount(0);
  });
});
