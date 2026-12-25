/** 房主換機接管（規格書 §13.2）：真伺服器走完整流程；截圖用固定的接管碼 */
import { readFileSync } from 'node:fs';
import type { PrivateView, PublicView } from '../../packages/protocol/src/index.ts';
import { expect, fullHeight, newPhone, shot, sit, test } from './table.ts';

const DIR = new URL('../../packages/protocol/fixtures/', import.meta.url);
const read = (file: string): unknown => JSON.parse(readFileSync(new URL(file, DIR), 'utf8'));
interface PhoneHooks extends Window {
  __tavernView?: (msg: unknown) => void;
  __tavernTakeover?: (code: unknown) => void;
  __tavernSent?: { event: string; payload: unknown }[];
}

test.describe('換機接管（房主）', () => {
  // 要開 4 支手機；Windows 的 WebKit 每個操作可能要數秒
  test.describe.configure({ timeout: 150_000 });

  test('A4 房主發碼 → 新手機掃碼接手 → 原手機登出', async ({ page, table, browser }) => {
    await sit(page, table, '阿凱');
    const old = await newPhone(browser, table, '小芸');
    await newPhone(browser, table, '大熊');
    await page.getByRole('button', { name: '開始遊戲' }).click();
    await page.getByRole('button', { name: '開始冒險' }).click();
    await page.getByRole('button', { name: '設定' }).click();
    await page.getByRole('button', { name: /小芸/ }).click();
    await page.getByRole('button', { name: '發出接管碼' }).click();
    const code = await page.getByTestId('takeover-code').innerText();
    await expect(page.getByRole('img', { name: '接管用的 QR Code' })).toBeVisible();
    await expect(old.getByRole('heading', { name: '此座位已由另一支手機接手' })).toBeVisible();

    const next = await (await browser.newContext()).newPage();
    await next.goto(`${table.url}?takeover=${code}`);
    await next.getByLabel(/座位 PIN/).fill('8264');
    await next.getByRole('button', { name: '接管', exact: true }).click();
    await next.getByRole('button', { name: /我已滿 18 歲/ }).click();
    await expect(next.getByRole('heading', { name: '命運替你抽到' })).toBeVisible();
    await expect(page.getByText('新手機已接手')).toBeVisible();
  });

  test('接管碼畫面與取消', async ({ page }) => {
    await fullHeight(page);
    // 固定時間，QR 與倒數才能截圖比對
    await page.clock.setFixedTime(new Date('2026-01-01T00:00:00Z'));
    await page.goto('/?fixture');
    const view = read('view-turn-start.json') as PublicView;
    view.houseRules.penaltyTheme = 'PURE_BOARDGAME';
    const me = read('private-p1.json') as PrivateView;
    me.isHost = true;
    const seat = view.game?.players[1];
    if (!seat) throw new Error('範例沒有第二個座位');
    seat.connected = false;
    await page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
      stateVersion: 1,
      publicView: view,
      privateView: me,
    });
    await page.getByRole('button', { name: '開始冒險' }).click();
    await page.getByRole('button', { name: '設定' }).click();
    await page.evaluate((code) => (window as PhoneHooks).__tavernTakeover?.(code), {
      seatIndex: seat.seatIndex,
      takeoverCode: '123456',
      expiresAt: Date.parse('2026-01-01T00:05:00Z'),
    });
    await expect(page.getByTestId('takeover-code')).toHaveText('123456');
    await expect(page.getByText('剩 5:00')).toBeVisible();
    await shot(page, 'host-takeover');
    await page.getByRole('button', { name: '取消接管碼' }).click();
    await expect(page.getByTestId('takeover-code')).toHaveCount(0);
  });

  test('§13.2 房主可勾選重設座位 PIN', async ({ page }) => {
    await fullHeight(page);
    await page.goto('/?fixture');
    const view = read('view-turn-start.json') as PublicView;
    view.houseRules.penaltyTheme = 'PURE_BOARDGAME';
    const me = read('private-p1.json') as PrivateView;
    me.isHost = true;
    const seat = view.game?.players[1];
    if (!seat) throw new Error('範例沒有第二個座位');
    seat.connected = false;
    await page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
      stateVersion: 1,
      publicView: view,
      privateView: me,
    });
    await page.getByRole('button', { name: '開始冒險' }).click();
    await page.getByRole('button', { name: '設定' }).click();
    await page.getByRole('button', { name: new RegExp(seat.nickname) }).click();
    await page.getByRole('checkbox', { name: /重設座位 PIN/ }).check();
    await shot(page, 'host-takeover-reset');
    await page.getByRole('button', { name: '發出接管碼' }).click();
    const sent = await page.evaluate(() => (window as PhoneHooks).__tavernSent);
    expect(sent).toContainEqual({
      event: 'C2S_HOST_SEAT_TAKEOVER',
      payload: { seatIndex: seat.seatIndex, resetPin: true },
    });
    await page.evaluate((code) => (window as PhoneHooks).__tavernTakeover?.(code), {
      seatIndex: seat.seatIndex,
      takeoverCode: '654321',
      expiresAt: Date.now() + 300_000,
    });
    await expect(page.getByText(/輸入一組新的 4 位座位 PIN/)).toBeVisible();
  });
});
