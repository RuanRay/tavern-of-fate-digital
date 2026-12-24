/** P2-19M 換手機接上戰績：流程走真的伺服器，截圖用 ?fixture 送固定資料 */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, fullHeight, shot, sit, test, type Table } from './table.ts';

interface PhoneHooks extends Window {
  __tavernView?: (msg: unknown) => void;
  __tavernProfiles?: (list: unknown) => void;
}
/** 固定時間（倒數與日期要能截圖比對） */
const AT = Date.UTC(2026, 0, 2, 12);

const LOBBY = new URL('../../packages/protocol/fixtures/view-lobby.json', import.meta.url);
/** 固定資料的加入畫面（尚未入座） */
async function joinScreen(page: Page) {
  await fullHeight(page);
  await page.goto('/?fixture');
  await page.evaluate(
    (publicView) => (window as PhoneHooks).__tavernView?.({ stateVersion: 1, publicView }),
    JSON.parse(readFileSync(LOBBY, 'utf8')) as unknown,
  );
}

async function freshPhone(browser: import('@playwright/test').Browser, table: Table) {
  const page = await (await browser.newContext()).newPage();
  await page.goto(table.url);
  return page;
}
const stored = (page: Page) => page.evaluate(() => localStorage.getItem('tavern.profileId'));
const sheet = (page: Page) => page.getByRole('dialog', { name: '接上舊戰績' });

test.use({ timezoneId: 'Asia/Taipei' });

test.describe('P2-19M 換手機接上戰績', () => {
  test('A1 轉移碼、戰績 PIN、不接上三種選擇都能完成', async ({ page, table, browser }) => {
    // 房主先把舊手機「阿凱」請離：之後它沒有入座，但保有玩家資料
    await sit(page, table, '房主');
    const oldPhone = await freshPhone(browser, table);
    await sit(oldPhone, table, '阿凱');
    const old = await stored(oldPhone);
    await oldPhone.getByRole('button', { name: '我的戰績' }).click();
    await oldPhone.getByLabel(/設定戰績 PIN/).fill('4321');
    await oldPhone.getByRole('button', { name: '儲存戰績 PIN' }).click();
    await expect(oldPhone.getByText('戰績 PIN 已儲存')).toBeVisible();
    await oldPhone.getByRole('button', { name: '收起' }).click();
    await page.getByRole('button', { name: '房主設定' }).click();
    const row = page.getByRole('listitem').filter({ hasText: '阿凱' });
    await row.getByRole('button', { name: '請離' }).click();
    await row.getByRole('button', { name: '確定' }).click();
    await expect(oldPhone.getByText('你已被請離座位，可以重新加入')).toBeVisible();
    await oldPhone.getByRole('button', { name: '我的戰績' }).click();
    await oldPhone.getByRole('button', { name: '轉移到新手機' }).click();
    const code = (await oldPhone.getByTestId('transfer-code').innerText()).trim();

    const byCode = await freshPhone(browser, table);
    await byCode.getByRole('button', { name: '用轉移碼' }).click();
    await sheet(byCode).getByLabel('轉移碼').fill(code);
    await sheet(byCode).getByRole('button', { name: '接上' }).click();
    await expect(sheet(byCode).getByText(/已接上 阿凱/)).toBeVisible();
    expect(await stored(byCode)).toBe(old);

    const byPin = await freshPhone(browser, table);
    await byPin.getByRole('button', { name: '用戰績 PIN' }).click();
    await sheet(byPin).getByRole('button', { name: /阿凱/ }).click();
    await sheet(byPin).getByLabel('戰績 PIN').fill('4321');
    await sheet(byPin).getByRole('button', { name: '接上' }).click();
    await expect(sheet(byPin).getByText(/已接上 阿凱/)).toBeVisible();
    expect(await stored(byPin)).toBe(old);

    const skip = await freshPhone(browser, table);
    await skip.getByRole('button', { name: '不接上' }).click();
    await expect(skip.getByText('要接上以前的戰績嗎？')).toBeHidden();
    expect(await stored(skip)).toBeNull();
  });

  test('A1 加入畫面詢問要不要接上，接上面板可收起', async ({ page }) => {
    await joinScreen(page);
    await page.getByRole('button', { name: '用轉移碼' }).click();
    await expect(sheet(page).getByLabel('轉移碼')).toBeVisible();
    await sheet(page).getByRole('button', { name: '收起' }).click();
    await shot(page, 'link-ask');
  });

  test('A2 轉移碼倒數顯示，逾時後提示', async ({ page, table }) => {
    await page.clock.setFixedTime(AT);
    await sit(page, table, '阿凱');
    await page.getByRole('button', { name: '我的戰績' }).click();
    await page.getByRole('button', { name: '轉移到新手機' }).click();
    const hint = page.getByText(/在新手機輸入/);
    await expect(hint).toBeVisible();
    const first = await hint.innerText();
    await page.clock.setFixedTime(AT + 61_000);
    await expect(hint).not.toHaveText(first);
    await page.clock.setFixedTime(AT + 11 * 60_000);
    await expect(page.getByText('轉移碼已過期')).toBeVisible();
  });

  test('A3 PIN 錯誤次數提示', async ({ page, table, browser }) => {
    await sit(page, table, '阿凱');
    await page.getByRole('button', { name: '我的戰績' }).click();
    await page.getByLabel(/設定戰績 PIN/).fill('4321');
    await page.getByRole('button', { name: '儲存戰績 PIN' }).click();
    await expect(page.getByText('戰績 PIN 已儲存')).toBeVisible();

    const fresh = await freshPhone(browser, table);
    await fresh.getByRole('button', { name: '用戰績 PIN' }).click();
    await sheet(fresh).getByRole('button', { name: /阿凱/ }).click();
    await sheet(fresh).getByLabel('戰績 PIN').fill('0000');
    await sheet(fresh).getByRole('button', { name: '接上' }).click();
    await expect(sheet(fresh).getByRole('alert')).toHaveText('戰績 PIN 錯誤');
    await expect(sheet(fresh).getByText(/已錯 1 次，連續錯 5 次會鎖定 10 分鐘/)).toBeVisible();
  });

  test('戰績 PIN 畫面', async ({ page }) => {
    await joinScreen(page);
    await page.getByRole('button', { name: '用戰績 PIN' }).click();
    await page.evaluate((list) => (window as PhoneHooks).__tavernProfiles?.(list), {
      profiles: [
        { profileId: 'a', nickname: '阿凱', lastSeenAt: AT },
        { profileId: 'b', nickname: '小芸', lastSeenAt: AT },
      ],
    });
    await sheet(page).getByRole('button', { name: /小芸/ }).click();
    await shot(page, 'link-pin');
  });
});
