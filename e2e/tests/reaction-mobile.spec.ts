/** P2-11 道具偏好與反應／擲骰視窗：範例投影直接送進手機（?fixture） */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type {
  DecisionRequest,
  PrivateView,
  PublicView,
} from '../../packages/protocol/src/index.ts';
import { expect, fullHeight, shot, test } from './table.ts';

const DIR = new URL('../../packages/protocol/fixtures/', import.meta.url);
const read = (file: string): unknown => JSON.parse(readFileSync(new URL(file, DIR), 'utf8'));

interface PhoneHooks extends Window {
  __tavernView?: (msg: unknown) => void;
  __tavernSent?: { event: string; payload: unknown }[];
}

/** 一張反應道具、一張要挑時機的反應道具、一張骰子道具 */
const ITEMS = [
  { instanceId: 'a', templateId: 'ITEM_15_HANGOVER_HERB' },
  { instanceId: 'b', templateId: 'ITEM_31_GUARDIAN_RUNE' },
  { instanceId: 'c', templateId: 'ITEM_03_FATE_REROLL' },
];
let version = 0;
async function show(page: Page, change: Partial<PrivateView>) {
  const publicView = read('view-turn-start.json') as PublicView;
  publicView.houseRules.penaltyTheme = 'PURE_BOARDGAME';
  const privateView = { ...(read('private-p1.json') as PrivateView), items: ITEMS, ...change };
  await page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
    stateVersion: ++version,
    publicView,
    privateView,
  });
}
async function open(page: Page, change: Partial<PrivateView> = {}) {
  await fullHeight(page);
  await page.goto('/?fixture');
  await show(page, change);
}
/** 進手牌分頁點開一張道具；角色頁只有第一次會出現 */
async function card(page: Page, name: RegExp, first = true) {
  if (first) await page.getByRole('button', { name: '開始冒險' }).click();
  await page.getByRole('tab', { name: /手牌/ }).click();
  await page.getByRole('button', { name }).click();
}
const sent = (page: Page) => page.evaluate(() => (window as PhoneHooks).__tavernSent);
const option = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test.describe('P2-11 反應道具偏好與擲骰視窗', () => {
  test('A1 選中哪個以伺服器回傳為準，重新整理後仍在', async ({ page }) => {
    await open(page);
    await card(page, /^解酒草/);
    await expect(page.getByRole('dialog')).toContainText('依預設');
    await option(page, '不使用').click();
    expect(await sent(page)).toEqual([
      {
        event: 'C2S_SET_REACTION_PREFS',
        payload: { prefs: { ITEM_15_HANGOVER_HERB: 'NEVER' } },
      },
    ]);
    // 伺服器還沒回傳前不先標示
    await expect(option(page, '不使用')).toHaveAttribute('aria-pressed', 'false');
    const reactionPrefs = { ITEM_15_HANGOVER_HERB: 'NEVER' as const };
    await show(page, { reactionPrefs });
    await expect(option(page, '不使用')).toHaveAttribute('aria-pressed', 'true');
    await shot(page, 'pref-sheet');

    await open(page, { reactionPrefs });
    await card(page, /^解酒草/, false);
    await expect(option(page, '不使用')).toHaveAttribute('aria-pressed', 'true');
  });

  test('A1 要挑時機的反應道具與骰子道具沒有「自動使用」', async ({ page }) => {
    await open(page);
    await card(page, /^守護符文/);
    await expect(option(page, '每次詢問')).toBeVisible();
    await expect(option(page, '自動使用')).toHaveCount(0);
    await page.getByRole('button', { name: '收起' }).click();
    await page.getByRole('button', { name: /^命運重擲/ }).click();
    await expect(option(page, '每次詢問')).toBeVisible();
    await expect(option(page, '自動使用')).toHaveCount(0);
  });

  test('A2 擲骰視窗只列伺服器給的骰子道具', async ({ page }) => {
    const decision = read('decision-DICE_ITEM_WINDOW.json') as DecisionRequest;
    await open(page, { decision });
    // 手上還有別的道具，但面板只有伺服器給的選項
    const options = page.getByRole('dialog').getByRole('listitem');
    await expect(options).toHaveCount(decision.options.length);
    for (const [i, o] of decision.options.entries())
      await expect(options.nth(i)).toContainText(o.label);
  });

  test('A3 每次詢問的面板只有題目與自己的選項；主體是別人也不顯示代理', async ({ page }) => {
    const decision: DecisionRequest = {
      ...(read('decision-REACTION_ITEM_WINDOW.json') as DecisionRequest),
      // 沉默符咒：主體是發動技能的人，詢問的是道具主人
      subjectPlayerId: 'p2',
    };
    await open(page, { decision: { ...decision, responderPlayerId: 'p1' } });
    const panel = page.getByRole('dialog');
    await expect(panel).toContainText(decision.prompt);
    await expect(panel.getByRole('status')).toHaveCount(0);
    await expect(panel).not.toContainText('玩家2');
    await expect(panel).not.toContainText('晶石 ');
    await shot(page, 'reaction-ask');
  });
});
