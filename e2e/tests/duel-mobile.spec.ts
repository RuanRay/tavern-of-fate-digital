/** P2-12 對決回報、裁決、騙子骰點數：範例投影直接送進手機（?fixture） */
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
/** 玩家4（攻）對玩家1（守），拍七，回報階段 */
function duelView(change: Partial<NonNullable<NonNullable<PublicView['game']>['duel']>> = {}) {
  const v = read('duel-in-progress.json') as PublicView;
  v.houseRules.penaltyTheme = 'PURE_BOARDGAME';
  if (!v.game?.duel) throw new Error('範例沒有對決');
  Object.assign(v.game.duel, change);
  return v;
}
/** first：角色頁只有同一支手機第一次會出現 */
async function open(
  page: Page,
  publicView: PublicView,
  change: Partial<PrivateView> = {},
  first = true,
) {
  await fullHeight(page);
  await page.goto('/?fixture');
  // 對決進行中沒有人處於自由行動時段
  const privateView = {
    ...(read('private-p1.json') as PrivateView),
    available: null,
    ...change,
  };
  await page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
    stateVersion: 1,
    publicView,
    privateView,
  });
  if (first) await page.getByRole('button', { name: '開始冒險' }).click();
}
const sent = (page: Page) => page.evaluate(() => (window as PhoneHooks).__tavernSent);
async function hold(page: Page, name: string) {
  await page.getByRole('button', { name }).hover();
  await page.mouse.down();
  await page.waitForTimeout(800);
  await page.mouse.up();
}

test.describe('P2-12 手機對決', () => {
  test('A1 當事人看到小遊戲名稱與線下規則，回報送出攻守方', async ({ page }) => {
    const view = duelView();
    await open(page, view);
    await expect(page.getByRole('heading', { name: '拍七' })).toBeVisible();
    await expect(page.getByText(view.game?.duel?.minigameRules ?? '')).toBeVisible();
    await shot(page, 'duel-report');
    // 自己是守方
    await page.getByRole('button', { name: '我贏了' }).click();
    await page.getByRole('button', { name: '對方贏了' }).click();
    expect((await sent(page))?.map((m) => m.payload)).toEqual([
      { duelId: 'u1', winner: 'DEFENDER' },
      { duelId: 'u1', winner: 'ATTACKER' },
    ]);
  });

  test('A2 非當事人看不到回報按鈕與面板', async ({ page }) => {
    await open(page, duelView(), { playerId: 'p2', isHost: false, host: null });
    await expect(page.getByRole('button', { name: '擲骰' })).toBeVisible();
    await expect(page.getByRole('button', { name: '我贏了' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: '拍七' })).toHaveCount(0);
  });

  test('A3 騙子骰點數只在本人手機；另一支手機的 DOM 沒有那個數字', async ({ page, context }) => {
    const view = duelView({
      minigame: 7,
      minigameTitle: '騙子骰',
      minigameRules: '各蓋 1 顆 D8，輪流喊「兩顆合計至少 X」，直到有人喊「抓」',
    });
    // 用畫面上不會出現的數字，才驗得出有沒有外流
    await open(page, view, { liarDie: 97 });
    await expect(page.getByTestId('liar-die')).toHaveText('97');
    await shot(page, 'duel-liar');
    await hold(page, '開杯');
    expect((await sent(page))?.map((m) => m.event)).toEqual(['C2S_DUEL_OPEN_CUPS']);

    const other = await context.newPage();
    await open(other, view, { playerId: 'p2', liarDie: null, isHost: false, host: null }, false);
    await expect(other.getByRole('button', { name: '擲骰' })).toBeVisible();
    expect(await other.content()).not.toContain('97');
  });

  test('A4 裁決者面板顯示雙方回報，長按才送出裁決', async ({ page }) => {
    const view = duelView({ stage: 'VERDICT', adjudicatorId: 'p2' });
    await open(page, view, {
      playerId: 'p2',
      isHost: false,
      host: null,
      duelVerdict: {
        duelId: 'u1',
        attackerId: 'p4',
        defenderId: 'p1',
        reports: { attacker: 'ATTACKER', defender: 'TIE' },
      },
    });
    await expect(page.getByText('玩家4 回報：玩家4 獲勝')).toBeVisible();
    await expect(page.getByText('玩家1 回報：平手')).toBeVisible();
    await expect(page.getByRole('button', { name: '我贏了' })).toHaveCount(0);
    await shot(page, 'duel-verdict');
    await hold(page, '重新比一次');
    expect((await sent(page))?.map((m) => m.payload)).toEqual([
      { duelId: 'u1', winner: 'REMATCH' },
    ]);
  });
});
