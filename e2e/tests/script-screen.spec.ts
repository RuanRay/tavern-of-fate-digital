/** 任務 P3-02：演出腳本播放（規格書 §11.4） */
import { readFileSync } from 'node:fs';
import type { PublicView, VisualAction } from '../../packages/protocol/src/index.ts';
import { expect, test, type Page } from '@playwright/test';

// CI 上軟體繪圖一張 1920×1080 可能超過預設的 5 秒
const SHOT = { maxDiffPixelRatio: 0.01, timeout: 15_000 };

interface ScreenHooks extends Window {
  __tavernScript?: (msg: { scriptId: string; actions: VisualAction[] }) => void;
  __played?: string[];
}

async function playFirst(page: Page, query: string, actions: VisualAction[]) {
  await page.goto(`/screen/?fixture=view-turn-start${query}`);
  await expect(page.locator('body')).toHaveAttribute('data-rendered-version', '1');
  // 每段演出很短，電腦畫得慢時輪詢會漏掉：改在頁面裡記下每一次變化
  await page.evaluate(() => {
    const played: string[] = ((window as ScreenHooks).__played = []);
    new MutationObserver(() => played.push(document.body.dataset['playing'] ?? '')).observe(
      document.body,
      { attributeFilter: ['data-playing'] },
    );
  });
  await page.evaluate((msg) => (window as ScreenHooks).__tavernScript?.(msg), {
    scriptId: 's1',
    actions,
  });
}

const SHOTS: [string, VisualAction][] = [
  [
    'script-tarot',
    { kind: 'REVEAL_TAROT', templateId: 'MAJOR_00_FOOL', orientation: 'UPRIGHT', drawerId: 'p1' },
  ],
  ['script-walk', { kind: 'MOVE_TOKEN', playerId: 'p1', path: [3, 4, 5] }],
  ['script-draw', { kind: 'DRAW_HIDDEN', deck: 'ITEM', playerId: 'p1', remaining: 40 }],
  ['script-stat', { kind: 'STAT_CHANGE', playerId: 'p1', stat: 'HP', from: 7, to: 4 }],
];
for (const [name, action] of SHOTS)
  test(`${name} 截圖 1920×1080`, async ({ page }) => {
    await playFirst(page, '&freeze', [action]);
    await expect(page.locator('body')).toHaveAttribute('data-playing', action.kind);
    await expect(page).toHaveScreenshot(`${name}.png`, SHOT);
  });

test('A3 依序播放，播完回到最新畫面', async ({ page }) => {
  await playFirst(page, '', [{ kind: 'TURN_START', playerId: 'p1' }, { kind: 'MARKET_REFILL' }]);
  await expect
    .poll(() => page.evaluate(() => (window as ScreenHooks).__played), { timeout: 10_000 })
    .toEqual(['TURN_START', 'MARKET_REFILL', 'no']);
});

test('A2 跳過演出旗標下不播放', async ({ page }) => {
  await playFirst(page, '&skipAnimation', [{ kind: 'MARKET_REFILL' }]);
  await expect(page.locator('body')).toHaveAttribute('data-playing', 'no');
});

test('A1 私人牌全程沒有載入任何牌面圖', async ({ page }) => {
  const faces: string[] = [];
  // 黑市的道具是公開的，畫面本來就會載入它們的圖
  const market = (
    JSON.parse(
      readFileSync(
        new URL('../../packages/protocol/fixtures/view-turn-start.json', import.meta.url),
        'utf8',
      ),
    ) as PublicView
  ).game?.blackMarket.map((m) => m.templateId);
  page.on('request', (r) => {
    const id = /\/assets\/(?:tarot|items)\/(\w+)\.webp/.exec(r.url())?.[1];
    if (id && !market?.includes(id)) faces.push(r.url());
  });
  await playFirst(page, '', [{ kind: 'DRAW_HIDDEN', deck: 'ITEM', playerId: 'p1', remaining: 40 }]);
  await expect
    .poll(() => page.evaluate(() => (window as ScreenHooks).__played?.at(-1)), { timeout: 10_000 })
    .toBe('no');
  expect(faces).toEqual([]);
});

test('走格演出中，起點不留這位玩家的靜態棋子', async ({ page }) => {
  // p1 的棋子號碼是 4；畫面上其他的「4」在演出前後不變
  const fours = () =>
    page.evaluate(
      () =>
        ((window as Window & { __tavernTexts?: { text: string }[] }).__tavernTexts ?? []).filter(
          (t) => t.text === '4',
        ).length,
    );
  await page.goto('/screen/?fixture=view-turn-start');
  await expect(page.locator('body')).toHaveAttribute('data-rendered-version', '1');
  const before = await fours();
  await playFirst(page, '&freeze', [{ kind: 'MOVE_TOKEN', playerId: 'p1', path: [3, 4, 5] }]);
  await expect(page.locator('body')).toHaveAttribute('data-playing', 'MOVE_TOKEN');
  expect(await fours()).toBe(before - 1);
});
