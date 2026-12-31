/** 示意圖補上的手機功能：黑市價格、下一位、對決獎懲、改暱稱、不喝酒通知 */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type {
  DecisionRequest,
  PrivateView,
  PublicView,
} from '../../packages/protocol/src/index.ts';
import { expect, test } from './table.ts';

const read = (name: string): unknown =>
  JSON.parse(
    readFileSync(new URL(`../../packages/protocol/fixtures/${name}.json`, import.meta.url), 'utf8'),
  );

interface PhoneHooks extends Window {
  __tavernView?: (msg: unknown) => void;
  __tavernSent?: { event: string; payload: unknown }[];
}
let version = 0;
async function show(
  page: Page,
  name: string,
  edit: (view: PublicView, me: PrivateView) => void,
): Promise<void> {
  const publicView = read(name) as PublicView;
  const privateView = read('private-p1') as PrivateView;
  publicView.houseRules.penaltyTheme = 'PURE_BOARDGAME';
  edit(publicView, privateView);
  await page.goto('/?fixture');
  await page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
    stateVersion: ++version,
    publicView,
    privateView,
  });
}
const sent = (page: Page) => page.evaluate(() => (window as PhoneHooks).__tavernSent);

test('黑市：折扣劃掉原價、買後剩幾晶石、買不起的變灰並說明', async ({ page }) => {
  const d = read('decision-BLACK_MARKET_BUY') as DecisionRequest;
  const [none, first, second] = d.options;
  if (!none || !first || !second) throw new Error('範例的選項不夠');
  first.buy = { price: 3, basePrice: 5, crystalsLeft: 9, discard: 1 };
  second.buy = { price: 3, crystalsLeft: 9, discard: 0 };
  await show(page, 'view-turn-start', (view, me) => {
    if (view.game)
      view.game.blackMarket = [
        { id: 'r1', kind: 'RELIC', templateId: 'STARSHARD_CROWN', price: 16 },
      ];
    me.decision = {
      ...d,
      options: [none, first, second],
      excluded: [{ id: 'r1', reason: '晶石不足' }],
      endsAt: Date.now() + 30_000,
    };
  });
  const panel = page.getByRole('dialog');
  await expect(panel.locator('s')).toHaveText(['5']);
  await expect(panel.getByRole('button', { name: /晶石不足/ })).toBeDisabled();
  await panel.getByRole('button', { name: first.label }).click();
  await expect(panel).toContainText('買後剩 9 晶石・手牌會超過上限，需再棄 1 張');
  await expect(panel.getByRole('button', { name: /按住購買/ })).toContainText('-3 晶石');
  await panel.getByRole('button', { name: second.label }).click();
  await expect(panel).not.toContainText('需再棄');
  // 看了不想買：回到貨架挑別的，還在黑市裡，沒有送出「不買」
  await expect(panel.getByRole('button', { name: none.label, exact: true })).toHaveCount(0);
  await panel.getByRole('button', { name: '不買這個，返回黑市' }).click();
  await expect(panel.getByRole('button', { name: /按住購買/ })).toHaveCount(0);
  await expect(panel.getByRole('button', { name: first.label })).toBeEnabled();
  expect((await sent(page)) ?? []).toEqual([]);
  await panel.getByRole('button', { name: none.label, exact: true }).click();
  await expect.poll(async () => (await sent(page))?.length).toBe(1);
});

test('等待時提示下一位是你；對決顯示輸贏結果', async ({ page }) => {
  await show(page, 'view-turn-start', (view, me) => {
    if (view.game) view.game.nextPlayerId = me.playerId;
    me.available = null;
  });
  await page.getByRole('button', { name: '開始冒險' }).click();
  await expect(page.getByText('下一位是你')).toBeVisible();

  const stakes = '輸家失去 3 生命並喝 1；贏家 +1 晶石';
  await show(page, 'duel-in-progress', (view, me) => {
    if (view.game?.duel) view.game.duel.stakes = stakes;
    me.available = null;
  });
  await expect(page.getByText(stakes)).toBeVisible();
});

test('大廳改暱稱；房主看得到誰不喝酒', async ({ page }) => {
  await show(page, 'view-lobby', (_view, me) => {
    if (me.host) me.host.noAlcohol = ['小芸', '大熊'];
  });
  await expect(page.getByText('小芸、大熊不喝酒')).toBeVisible();
  await page.getByRole('button', { name: '改暱稱' }).click();
  const input = page.getByRole('textbox', { name: '暱稱' });
  await expect(input).toBeFocused();
  await input.fill('  ');
  await expect(page.getByRole('button', { name: '儲存' })).toBeDisabled();
  await input.fill('阿凱二號');
  await page.getByRole('button', { name: '儲存' }).click();
  await expect(input).toBeHidden();
  expect(await sent(page)).toEqual([{ event: 'C2S_RENAME', payload: { nickname: '阿凱二號' } }]);
});

test('年齡提醒：不喝酒的玩家通知房主', async ({ page }) => {
  await show(page, 'view-lobby', (view, me) => {
    view.houseRules.penaltyTheme = 'ALCOHOL_STANDARD';
    me.isHost = false;
    me.host = null;
  });
  await page.getByRole('button', { name: '我不喝酒，通知房主' }).click();
  await expect(page.getByRole('status')).toContainText('已通知房主');
  expect(await sent(page)).toEqual([{ event: 'C2S_NO_ALCOHOL', payload: {} }]);
});
