/** P2-25M 中途加入的申請、等待與房主核准：用 ?fixture 送固定資料 */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { PrivateView, PublicView } from '../../packages/protocol/src/index.ts';
import { expect, fullHeight, shot, test } from './table.ts';

const DIR = new URL('../../packages/protocol/fixtures/', import.meta.url);
const read = (file: string): unknown => JSON.parse(readFileSync(new URL(file, DIR), 'utf8'));
interface PhoneHooks extends Window {
  __tavernView?: (msg: unknown) => void;
  __tavernJoin?: (pending: unknown) => void;
  __tavernConn?: (online: boolean) => void;
  __tavernSent?: { event: string; payload: unknown }[];
}
const sent = (page: Page) => page.evaluate(() => (window as PhoneHooks).__tavernSent);
const pending = (page: Page, status: string) =>
  page.evaluate(
    (s) => (window as PhoneHooks).__tavernJoin?.({ requestId: 'r1', status: s }),
    status,
  );

async function show(page: Page, me?: PrivateView) {
  await fullHeight(page);
  await page.goto('/?fixture');
  const view = read('view-turn-start.json') as PublicView;
  view.houseRules.penaltyTheme = 'PURE_BOARDGAME';
  await page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
    stateVersion: 1,
    publicView: view,
    ...(me ? { privateView: me } : {}),
  });
  return view;
}

async function apply(page: Page) {
  await show(page);
  await page.getByRole('button', { name: '申請中途加入' }).click();
  await page.locator('#roomPin').fill('1234');
  await page.locator('#nickname').fill('小新');
  await page.locator('#seatPin').fill('1111');
  await page.getByRole('button', { name: '送出申請' }).click();
  await pending(page, 'WAITING_HOST');
}
const REQUEST = {
  event: 'C2S_REQUEST_MIDGAME_JOIN',
  payload: { roomPin: '1234', nickname: '小新', seatPin: '1111' },
};

test.describe('P2-25M 中途加入', () => {
  test('A1 等待畫面顯示「等待房主核准」與取消', async ({ page }) => {
    await apply(page);
    expect(await sent(page)).toEqual([REQUEST]);
    await expect(page.getByText('等待房主核准')).toBeVisible();
    await shot(page, 'midgame-waiting');
    await page.getByRole('button', { name: '取消' }).click();
    await expect(page.getByRole('button', { name: '申請中途加入' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '送出申請' })).toBeVisible();
    expect(await sent(page)).toContainEqual({
      event: 'C2S_CANCEL_MIDGAME_JOIN',
      payload: { requestId: 'r1' },
    });
  });

  test('§13.11 自選模式可指定場上沒人用的角色', async ({ page }) => {
    const view = await show(page);
    view.houseRules.roleMode = 'PICK';
    await page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
      stateVersion: 2,
      publicView: view,
    });
    await page.getByRole('button', { name: '申請中途加入' }).click();
    const select = page.getByLabel('角色', { exact: true });
    const used = view.game?.players.length ?? 0;
    // 六個角色扣掉場上的，再加「不指定」
    await expect(select.locator('option')).toHaveCount(6 - used + 1);
    const wanted = (await select.locator('option').nth(1).getAttribute('value')) ?? '';
    await select.selectOption(wanted);
    await page.locator('#roomPin').fill('1234');
    await page.locator('#nickname').fill('小新');
    await page.locator('#seatPin').fill('1111');
    await page.getByRole('button', { name: '送出申請' }).click();
    expect(await sent(page)).toContainEqual({
      ...REQUEST,
      payload: { ...REQUEST.payload, roleId: wanted },
    });
  });

  test('A1 斷線重連後重送申請；被拒絕後看得到結果', async ({ page }) => {
    await apply(page);
    await page.evaluate(() => {
      (window as PhoneHooks).__tavernConn?.(false);
      (window as PhoneHooks).__tavernConn?.(true);
    });
    expect(await sent(page)).toEqual([REQUEST, REQUEST]);
    await pending(page, 'REJECTED');
    await expect(page.getByText('這次沒辦法加入')).toBeVisible();
    await expect(page.getByRole('button', { name: '取消' })).toHaveCount(0);
  });

  test('A2 房主面板只列伺服器給的可插入位置', async ({ page }) => {
    const me = read('private-p1.json') as PrivateView;
    me.isHost = true;
    me.host = {
      joinRequests: [{ requestId: 'r1', nickname: '小新', expiresAt: 0 }],
      duelVerdict: null,
      seatStatus: [],
    };
    const view = await show(page, me);
    await page.getByRole('button', { name: '開始冒險' }).click();
    await page.getByRole('button', { name: '1 位玩家申請加入' }).click();
    const options = page.getByLabel('排在誰的後面').locator('option');
    await expect(options).toHaveCount(view.game?.players.length ?? 0);
    await shot(page, 'join-requests');
    const second = view.game?.players.find((p) => p.seatIndex === 1)?.id ?? '';
    await page.getByLabel('排在誰的後面').selectOption(second);
    await page.getByRole('button', { name: '同意' }).click();
    expect(await sent(page)).toContainEqual({
      event: 'C2S_HOST_ANSWER_JOIN',
      payload: { requestId: 'r1', approve: true, insertAfterPlayerId: second },
    });
  });
});
