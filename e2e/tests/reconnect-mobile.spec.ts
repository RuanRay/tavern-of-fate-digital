/** P2-13 斷線、重連摘要、換機接管。摘要等用 ?fixture 模擬；斷網另有一項走真伺服器 */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { PrivateView, PublicView } from '../../packages/protocol/src/index.ts';
import { expect, fullHeight, newPhone, shot, sit, test } from './table.ts';

const DIR = new URL('../../packages/protocol/fixtures/', import.meta.url);
const read = (file: string): unknown => JSON.parse(readFileSync(new URL(file, DIR), 'utf8'));
interface PhoneHooks extends Window {
  __tavernView?: (msg: unknown) => void;
  __tavernSent?: { event: string; payload: unknown }[];
  __tavernConn?: (online: boolean) => void;
  __tavernRevoke?: (reason: 'TAKEOVER') => void;
}
const view = () => {
  const v = read('view-turn-start.json') as PublicView;
  v.houseRules.penaltyTheme = 'PURE_BOARDGAME';
  return v;
};
let version = 0;
async function show(page: Page, publicView: PublicView, privateView?: PrivateView) {
  await page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
    stateVersion: ++version,
    publicView,
    privateView,
  });
}
const conn = (page: Page, up: boolean) =>
  page.evaluate((v) => (window as PhoneHooks).__tavernConn?.(v), up);
const sent = (page: Page) => page.evaluate(() => (window as PhoneHooks).__tavernSent);
async function openMain(page: Page) {
  await fullHeight(page);
  await page.goto('/?fixture');
  await show(page, view(), read('private-p1.json') as PrivateView);
  await page.getByRole('button', { name: '開始冒險' }).click();
}

test.describe('P2-13 斷線重連', () => {
  test('A1 斷線 5 秒恢復 → 回到最新畫面並顯示摘要', async ({ page }) => {
    await openMain(page);
    const reconnect = page.getByRole('button', { name: '重新連線' });
    await conn(page, false);
    // 前 3 秒只鎖按鈕，不蓋遮罩
    await page.waitForTimeout(1500);
    await expect(reconnect).toHaveCount(0);
    await expect(page.getByRole('button', { name: '擲骰' })).toBeDisabled();
    await expect(reconnect).toBeVisible({ timeout: 3000 });
    await shot(page, 'offline');
    // 遮罩不擋手牌分頁
    await page.getByRole('tab', { name: '手牌' }).click();
    await page.waitForTimeout(1500);

    await conn(page, true);
    const next = view();
    const me = next.game?.players.find((p) => p.id === 'p1');
    if (!me) throw new Error('範例沒有自己');
    me.hp = 4;
    me.crystals = 9;
    await show(page, next, read('private-p1.json') as PrivateView);
    await expect(reconnect).toHaveCount(0);
    const summary = page.getByRole('status').filter({ hasText: '斷線期間的變化' });
    await expect(summary).toContainText('生命 7 → 4');
    await expect(summary).toContainText('晶石 7 → 9');
    await expect(summary).not.toContainText('醉意');
    await shot(page, 'summary');
    await expect(summary).toHaveCount(0, { timeout: 4000 });
  });

  test('A3 真伺服器：斷網 5 秒恢復 → 回到最新畫面', async ({ page, table, browser }) => {
    test.setTimeout(150_000); // 第二支手機在 Windows 的 WebKit 開得很慢
    let offline = false;
    const cuts: (() => Promise<void>)[] = [];
    await page.route(/socket\.io/, (route) => (offline ? route.abort() : route.continue()));
    await page.routeWebSocket(/socket\.io/, (ws) => {
      if (offline) return void ws.close();
      ws.connectToServer();
      cuts.push(() => ws.close());
    });
    await sit(page, table, '阿凱');

    offline = true;
    for (const cut of cuts) await cut();
    const reconnect = page.getByRole('button', { name: '重新連線' });
    await expect(reconnect).toBeVisible({ timeout: 6000 });
    await newPhone(browser, table, '小芸');
    await page.waitForTimeout(2000);
    await expect(page.getByRole('listitem').filter({ hasText: '小芸' })).toHaveCount(0);

    offline = false;
    await reconnect.click();
    await expect(reconnect).toHaveCount(0);
    await expect(page.getByRole('listitem').filter({ hasText: '小芸' })).toBeVisible();
  });

  test('A1 有待決事項時斷線，「重新連線」仍按得到；恢復後面板重開', async ({ page }) => {
    await openMain(page);
    const decision = read('decision-BUY_TAVERN.json') as NonNullable<PrivateView['decision']>;
    decision.responderPlayerId = 'p1';
    await show(page, view(), { ...(read('private-p1.json') as PrivateView), decision });
    await expect(page.getByRole('dialog')).toBeVisible();
    await conn(page, false);
    await page.getByRole('button', { name: '重新連線' }).click({ timeout: 6000 });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await conn(page, true);
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('A2 座位被接手 → 顯示說明，原畫面收掉', async ({ page }) => {
    await openMain(page);
    await page.evaluate(() => (window as PhoneHooks).__tavernRevoke?.('TAKEOVER'));
    await expect(page.getByRole('heading', { name: '此座位已由另一支手機接手' })).toBeVisible();
    await expect(page.getByRole('button', { name: '擲骰' })).toHaveCount(0);
    await shot(page, 'revoked');
  });

  test('A3 遊戲中可開接管畫面：6 位數接管碼與座位 PIN', async ({ page }) => {
    await fullHeight(page);
    await page.goto('/?fixture');
    await show(page, view());
    await page.getByRole('button', { name: '換手機接管座位' }).click();
    const code = page.getByLabel(/接管碼/);
    const pin = page.getByLabel(/座位 PIN/);
    await expect(code).toHaveAttribute('maxlength', '6');
    await expect(pin).toHaveAttribute('maxlength', '4');
    await code.fill('123456');
    await pin.fill('0000');
    await shot(page, 'takeover');
    await page.getByRole('button', { name: '接管', exact: true }).click();
    expect(await sent(page)).toEqual([
      { event: 'C2S_CLAIM_SEAT_TAKEOVER', payload: { takeoverCode: '123456', seatPin: '0000' } },
    ]);
  });
});
