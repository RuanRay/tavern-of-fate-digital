/** P2-18 存檔管理、我的戰績、清除戰績：用 ?fixture 送固定資料 */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { PrivateView, PublicView } from '../../packages/protocol/src/index.ts';
import { expect, fullHeight, shot, sit, test } from './table.ts';

const DIR = new URL('../../packages/protocol/fixtures/', import.meta.url);
const read = (file: string): unknown => JSON.parse(readFileSync(new URL(file, DIR), 'utf8'));
interface PhoneHooks extends Window {
  __tavernView?: (msg: unknown) => void;
  __tavernSaves?: (list: unknown) => void;
  __tavernRecords?: (records: unknown) => void;
  __tavernSent?: { event: string; payload: unknown }[];
}
const sent = (page: Page) => page.evaluate(() => (window as PhoneHooks).__tavernSent);
/** 固定時間（畫面上的日期要能截圖比對） */
const AT = Date.UTC(2026, 0, 2, 12);

async function openSheet(page: Page, name: '我的戰績' | '存檔管理') {
  await fullHeight(page);
  await page.goto('/?fixture');
  const view = read('view-turn-start.json') as PublicView;
  view.houseRules.penaltyTheme = 'PURE_BOARDGAME';
  const me = read('private-p1.json') as PrivateView;
  me.isHost = true;
  await page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
    stateVersion: 1,
    publicView: view,
    privateView: me,
  });
  await page.getByRole('button', { name: '開始冒險' }).click();
  await page.getByRole('button', { name: '設定' }).click();
  await page.getByRole('button', { name }).click();
}

test.use({ timezoneId: 'Asia/Taipei' });

test.describe('P2-18 戰績與存檔', () => {
  test('A1 進行中的存檔不能勾選，並說明原因；其他存檔可多筆刪除', async ({ page }) => {
    await openSheet(page, '存檔管理');
    const save = (saveId: string, names: string[], extra: object) => ({
      saveId,
      savedAt: AT,
      createdAt: AT,
      nicknames: names,
      status: 'OK',
      finished: false,
      active: false,
      round: 3,
      ...extra,
    });
    await page.evaluate((list) => (window as PhoneHooks).__tavernSaves?.(list), {
      retentionDays: 90,
      saves: [
        save('now', ['阿凱', '小芸'], { active: true }),
        save('old', ['大熊', '米娜'], { finished: true }),
        save('half', ['阿明'], {}),
      ],
    });
    const sheet = page.getByRole('dialog', { name: '存檔管理' });
    await expect(sheet.getByRole('checkbox', { name: /阿凱/ })).toBeDisabled();
    await expect(sheet.getByText('進行中的這一局不能刪除')).toBeVisible();
    const remove = sheet.getByRole('button', { name: /刪除選取的存檔/ });
    await expect(remove).toBeDisabled();
    await sheet.getByRole('checkbox', { name: /大熊/ }).check();
    await sheet.getByRole('checkbox', { name: /阿明/ }).check();
    await shot(page, 'saves');
    await remove.click();
    await sheet.getByRole('button', { name: '確定' }).click();
    expect(await sent(page)).toContainEqual({
      event: 'C2S_HOST_DELETE_SAVE',
      payload: { saveIds: ['old', 'half'] },
    });
  });

  test('A2 清除全部戰績需輸入 CLEAR 才可按', async ({ page }) => {
    await openSheet(page, '我的戰績');
    const clear = page.getByRole('button', { name: '清除全部戰績' });
    const input = page.getByLabel(/請輸入 CLEAR/);
    await expect(clear).toBeDisabled();
    await input.fill('clear');
    await expect(clear).toBeDisabled();
    await input.fill('CLEAR');
    await clear.click();
    expect(await sent(page)).toContainEqual({
      event: 'C2S_HOST_CLEAR_ALL_RECORDS',
      payload: { confirm: 'CLEAR' },
    });
  });

  test('A3 戰績顯示勝負、喝酒、對決勝敗', async ({ page }) => {
    await openSheet(page, '我的戰績');
    await page.evaluate((r) => (window as PhoneHooks).__tavernRecords?.(r), {
      profileId: 'x',
      nickname: '阿凱',
      games: 7,
      wins: 3,
      totalDrinks: 12,
      duelsWon: 5,
      duelsLost: 2,
      hasPin: false,
      recent: [
        {
          gameId: 'g1',
          endedAt: AT,
          rank: 1,
          playerCount: 4,
          victoryType: 'RELIC_ESCORT',
          roleId: 'TEMPLAR',
        },
      ],
    });
    const sheet = page.getByRole('dialog', { name: '我的戰績' });
    for (const [label, value] of [
      ['勝', '3'],
      ['負', '4'],
      ['喝了', '12'],
      ['對決勝', '5'],
      ['對決敗', '2'],
    ] as const)
      await expect(
        sheet.locator('dl > div').filter({ has: page.getByText(label, { exact: true }) }),
      ).toContainText(value);
    await expect(sheet.getByText('第 1 名／4 人')).toBeVisible();
    await shot(page, 'records');
  });

  test('加入後記住玩家資料 ID，重連與再次加入時帶上', async ({ page, table }) => {
    await sit(page, table, '阿凱');
    const id = await page.evaluate(() => localStorage.getItem('tavern.profileId'));
    expect(id).toMatch(/^[0-9a-f]+$/);
    await page.getByRole('button', { name: '我的戰績' }).click();
    await expect(page.getByText('還沒有戰績')).toBeVisible();
  });
});
