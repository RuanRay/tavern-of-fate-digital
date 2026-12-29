/** 房主手機的一鍵靜音（規格書 §11.5）與座位代行（§13.5） */
import { expect, newPhone, sit, test } from './table.ts';

// 要開 3 支手機；Windows 的 WebKit 每個操作可能要數秒
test.describe.configure({ timeout: 150_000 });

test('§11.5 只有房主手機頂部有靜音鍵，切換以伺服器回送為準', async ({
  page,
  table,
  browser,
}, info) => {
  await sit(page, table, '阿凱');
  const guest = await newPhone(browser, table, '小芸');
  await expect(guest.getByRole('button', { name: '靜音' })).toHaveCount(0);
  await page.getByRole('button', { name: '靜音', exact: true }).click();
  await expect(page.getByRole('button', { name: '取消靜音' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('lobby.png') });
  await page.getByRole('button', { name: '取消靜音' }).click();
  await expect(page.getByRole('button', { name: '靜音', exact: true })).toBeVisible();
});

test('§13.5 房主把座位標為離開，系統代行；回來後取消', async ({ page, table, browser }, info) => {
  await sit(page, table, '阿凱');
  await newPhone(browser, table, '小芸');
  await newPhone(browser, table, '大熊');
  await page.getByRole('button', { name: '開始遊戲' }).click();
  await page.getByRole('button', { name: '開始冒險' }).click();
  await expect(page.getByRole('button', { name: '靜音', exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('main.png') });
  await page.getByRole('button', { name: '設定' }).click();
  const seat = page.getByRole('button', { name: /小芸/ });
  await seat.click();
  await page.getByRole('button', { name: '已經離開：改由系統代行' }).click();
  await expect(seat).toContainText('代行中');
  await seat.click();
  await page.getByRole('button', { name: '回來了：取消代行' }).click();
  await expect(seat).not.toContainText('代行中');
});
