/** P2-21M 手機紀錄分頁：用 ?fixture 送固定資料 */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { LogEntry, PrivateView, PublicView } from '../../packages/protocol/src/index.ts';
import { expect, fullHeight, shot, test } from './table.ts';

const DIR = new URL('../../packages/protocol/fixtures/', import.meta.url);
const read = (file: string): unknown => JSON.parse(readFileSync(new URL(file, DIR), 'utf8'));
interface PhoneHooks extends Window {
  __tavernView?: (msg: unknown) => void;
}
const entry = (seq: number, text: string, extra: Partial<LogEntry> = {}): LogEntry => ({
  seq,
  text,
  tone: 'INFO',
  ...extra,
});
const many = Array.from({ length: 30 }, (_, i) => entry(i + 1, `公開事件 ${i + 1}`));

async function send(page: Page, version: number, publicLog: LogEntry[], privateLog: LogEntry[]) {
  const view = read('view-turn-start.json') as PublicView;
  view.houseRules.penaltyTheme = 'PURE_BOARDGAME';
  view.log = publicLog;
  const me = read('private-p1.json') as PrivateView;
  me.log = privateLog;
  await page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
    stateVersion: version,
    publicView: view,
    privateView: me,
  });
}
async function openInfo(page: Page, publicLog: LogEntry[], privateLog: LogEntry[]) {
  await fullHeight(page);
  await page.goto('/?fixture');
  await send(page, 1, publicLog, privateLog);
  await page.getByRole('button', { name: '開始冒險' }).click();
  await page.getByRole('tab', { name: '情報' }).click();
}

test.describe('P2-21M 紀錄', () => {
  test('A1 私有紀錄標示僅你可見，依序號合併、最新在上，可展開卡面原文', async ({ page }) => {
    await openInfo(
      page,
      [entry(1, '試煉之地開始'), entry(3, '玩家2 受到傷害', { tone: 'BAD' })],
      [entry(2, '你抽到了解酒草', { card: { kind: 'ITEM', templateId: 'ITEM_15_HANGOVER_HERB' } })],
    );
    const rows = page.getByTestId('log').locator('li');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText('玩家2 受到傷害');
    await expect(rows.nth(1)).toContainText('僅你可見');
    await expect(rows.nth(0)).not.toContainText('僅你可見');
    await rows.nth(1).locator('summary').click();
    await expect(rows.nth(1).locator('details p').last()).toBeVisible();
    await page.getByTestId('log').scrollIntoViewIfNeeded();
    await shot(page, 'log');
  });

  test('A2 往下看時有新紀錄，畫面停在原本那一筆', async ({ page }) => {
    await openInfo(page, many, []);
    const box = page.getByTestId('log');
    await box.evaluate((el) => (el.scrollTop = 200));
    const target = box.getByText('公開事件 22', { exact: true });
    const before = await target.boundingBox();
    await send(page, 2, [...many, entry(31, '新事件')], []);
    await expect(box.getByText('新事件')).toBeAttached();
    await expect
      .poll(async () => Math.abs(((await target.boundingBox())?.y ?? 0) - (before?.y ?? 0)))
      .toBeLessThan(2);
  });
});
