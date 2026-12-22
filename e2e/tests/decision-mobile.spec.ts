/** P2-09 決策面板：範例決策直接送進手機（?fixture），檢查送出的指令與截圖 */
import { readdirSync, readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type {
  DecisionRequest,
  PrivateView,
  PublicView,
} from '../../packages/protocol/src/index.ts';
import { expect, fullHeight, shot, test } from './table.ts';

const DIR = new URL('../../packages/protocol/fixtures/', import.meta.url);
const read = (file: string): unknown => JSON.parse(readFileSync(new URL(file, DIR), 'utf8'));
const KINDS = readdirSync(DIR)
  .filter((f) => f.startsWith('decision-'))
  .map((f) => f.slice('decision-'.length, -'.json'.length));
const decision = (kind: string) => read(`decision-${kind}.json`) as DecisionRequest;
const NOW = 1_800_000_000_000;

interface PhoneHooks extends Window {
  __tavernView?: (msg: unknown) => void;
  __tavernSent?: { event: string; payload: unknown }[];
  __tavernClose?: (decisionId: string) => void;
}
let version = 0;
async function show(page: Page, d: DecisionRequest | null) {
  const publicView = read('view-turn-start.json') as PublicView;
  publicView.houseRules.penaltyTheme = 'PURE_BOARDGAME';
  const privateView = { ...(read('private-p1.json') as PrivateView), decision: d };
  await page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
    stateVersion: ++version,
    publicView,
    privateView,
  });
}
/** 時鐘固定住，倒數的秒數在截圖裡才不會變 */
async function open(page: Page, d: DecisionRequest) {
  await fullHeight(page);
  await page.clock.setFixedTime(NOW);
  await page.goto('/?fixture');
  await show(page, { ...d, endsAt: NOW + 30_000 });
}
const sent = (page: Page) => page.evaluate(() => (window as PhoneHooks).__tavernSent);
const response = (d: DecisionRequest, optionIds: string[]) => ({
  event: 'C2S_DECISION_RESPONSE',
  payload: { decisionId: d.decisionId, choice: { optionIds } },
});

test.describe('P2-09 決策面板', () => {
  for (const kind of KINDS)
    test(`A5 ${kind} 截圖；熱區 ≥ 44 px、文字 ≥ 14 px、不會水平捲動`, async ({ page }) => {
      await open(page, decision(kind));
      const panel = page.getByRole('dialog');
      await expect(panel.getByRole('timer')).toHaveText('30 秒');
      await shot(page, `decision-${kind}`);
      const bad = await panel.evaluate((root) => ({
        small: Array.from(root.querySelectorAll('button'))
          .filter((el) => el.getBoundingClientRect().height < 44)
          .map((el) => el.outerHTML),
        tiny: Array.from(root.querySelectorAll('*'))
          .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 14)
          .map((el) => el.outerHTML),
        overflow: Math.max(0, root.scrollWidth - root.clientWidth),
      }));
      expect(bad).toEqual({ small: [], tiny: [], overflow: 0 });
    });

  test('A3 點了就送出一次；重複點擊不再送出；CLOSED 後面板關閉', async ({ page }) => {
    const d = decision('CHOOSE_TARGET_PLAYER');
    await open(page, d);
    const option = page.getByRole('dialog').getByRole('button').first();
    await option.click();
    await option.click({ force: true });
    await expect(option).toBeDisabled();
    expect(await sent(page)).toEqual([response(d, [d.options[0]?.id ?? ''])]);
    await page.evaluate((id) => (window as PhoneHooks).__tavernClose?.(id), d.decisionId);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('A3 投影裡沒有決策了面板就關；按返回鍵關不掉', async ({ page }) => {
    await open(page, decision('TAROT_ORIENTATION'));
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeVisible();
    await show(page, null);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('高代價選項短按不送出，長按才送；可不選的決策用確認送出', async ({ page }) => {
    const buy = decision('BUY_TAVERN');
    await open(page, buy);
    const pay = page.getByRole('button', { name: /買下/ });
    await pay.click();
    expect(await sent(page)).toEqual([]);
    await pay.hover();
    await page.mouse.down();
    await page.waitForTimeout(800);
    await page.mouse.up();
    await expect(pay).toBeDisabled();
    const option = decision('CHOOSE_OPTION');
    await show(page, option);
    await page.getByRole('button', { name: '確認' }).click();
    expect(await sent(page)).toEqual([response(buy, ['BUY']), response(option, [])]);
  });

  test('A4 倒數歸零顯示「已由系統代行」', async ({ page }) => {
    await open(page, decision('PAY_TO_PASS'));
    await page.clock.setFixedTime(NOW + 31_000);
    await expect(page.getByText('已由系統代行')).toBeVisible();
    for (const b of await page.getByRole('dialog').getByRole('button').all())
      await expect(b).toBeDisabled();
  });
});
