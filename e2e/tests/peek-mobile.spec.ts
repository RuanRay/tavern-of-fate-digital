/** P2-10 偷看防窺與代理介面：範例決策直接送進手機（?fixture） */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { MINOR_BY_ID } from '../../packages/catalog/src/index.ts';
import type {
  DecisionRequest,
  PrivateView,
  PublicView,
} from '../../packages/protocol/src/index.ts';
import { expect, fullHeight, shot, test } from './table.ts';

const DIR = new URL('../../packages/protocol/fixtures/', import.meta.url);
const read = (file: string): unknown => JSON.parse(readFileSync(new URL(file, DIR), 'utf8'));
const card = MINOR_BY_ID['WANDS_06'];

interface PhoneHooks extends Window {
  __tavernView?: (msg: unknown) => void;
  __tavernSent?: { event: string; payload: unknown }[];
}
/** 偷看後決定轉不轉（女祭司、神罰） */
const peek = (): DecisionRequest => ({
  ...(read('decision-TAROT_ORIENTATION.json') as DecisionRequest),
  peek: true,
  prompt: '偷看後決定要不要轉 180 度',
  options: [
    {
      id: 'KEEP',
      label: '不轉（正位）',
      card: { kind: 'MINOR', templateId: 'WANDS_06', orientation: 'UPRIGHT' },
    },
    { id: 'ROTATE', label: '轉 180 度（變逆位）' },
  ],
});
async function open(page: Page, d: DecisionRequest) {
  await fullHeight(page);
  await page.goto('/?fixture');
  const publicView = read('view-turn-start.json') as PublicView;
  publicView.houseRules.penaltyTheme = 'PURE_BOARDGAME';
  const privateView = { ...(read('private-p1.json') as PrivateView), decision: d };
  await page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
    stateVersion: 1,
    publicView,
    privateView,
  });
}
const sent = (page: Page) => page.evaluate(() => (window as PhoneHooks).__tavernSent);
/** 斷片或神罰：p1 替 p2 決定 */
const proxied = (): DecisionRequest => ({
  ...(read('decision-CHOOSE_TARGET_PLAYER.json') as DecisionRequest),
  responderPlayerId: 'p1',
  subjectPlayerId: 'p2',
});

test.describe('P2-10 偷看與代理', () => {
  test('A1 預設遮蔽，點一下才顯示牌名與兩個朝向的效果，再點蓋回去', async ({ page }) => {
    await open(page, peek());
    const panel = page.getByRole('dialog');
    const secrets = [card?.upright.text ?? '', card?.reversed.text ?? '', '正位'];
    const hidden = async () => {
      for (const s of secrets) await expect(panel).not.toContainText(s);
    };
    await hidden();
    await shot(page, 'peek-hidden');
    await page.getByRole('button', { name: /點一下看牌/ }).click();
    for (const s of secrets) await expect(panel).toContainText(s);
    await shot(page, 'peek-shown');
    await page.getByRole('button', { name: /蓋回去/ }).click();
    await hidden();
    // 選了再按確認才送出
    await page.getByRole('button', { name: '轉 180 度' }).click();
    expect(await sent(page)).toEqual([]);
    await page.getByRole('button', { name: '確認', exact: true }).click();
    expect(await sent(page)).toMatchObject([{ payload: { choice: { optionIds: ['ROTATE'] } } }]);
  });

  test('A2 代理時頂部標示被代理者名字與座號；選自己標「（你自己）」；送出前再確認', async ({
    page,
  }) => {
    await open(page, proxied());
    await expect(page.getByRole('dialog').getByRole('status')).toContainText('3 號 玩家2');
    await shot(page, 'proxy');
    await page.getByRole('button', { name: '玩家1（你自己）' }).click();
    expect(await sent(page)).toEqual([]);
    await page.getByRole('button', { name: '確認代表 玩家2 執行此選擇？' }).click();
    expect(await sent(page)).toMatchObject([{ payload: { choice: { optionIds: ['p1'] } } }]);
  });

  test('A3 晨星聖杯持有者斷片由自己決定（主體是自己）：沒有代理標示，直接送出', async ({
    page,
  }) => {
    await open(page, read('decision-CHOOSE_TARGET_PLAYER.json') as DecisionRequest);
    await expect(page.getByText('代理中')).toHaveCount(0);
    await page.getByRole('button', { name: '玩家3' }).click();
    expect(await sent(page)).toHaveLength(1);
  });
});
