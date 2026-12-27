/** 任務 P3-02：演出腳本播放（規格書 §11.4） */
import type { VisualAction } from '../../packages/protocol/src/index.ts';
import { expect, test, type Page } from '@playwright/test';

interface ScreenHooks extends Window {
  __tavernScript?: (msg: { scriptId: string; actions: VisualAction[] }) => void;
}

async function playFirst(page: Page, query: string, actions: VisualAction[]) {
  await page.goto(`/screen/?fixture=view-turn-start${query}`);
  await expect(page.locator('body')).toHaveAttribute('data-rendered-version', '1');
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
  ['script-stat', { kind: 'STAT_CHANGE', playerId: 'p1', stat: 'HP', from: 7, to: 4 }],
];
for (const [name, action] of SHOTS)
  test(`${name} 截圖 1920×1080`, async ({ page }) => {
    await playFirst(page, '&freeze', [action]);
    await expect(page.locator('body')).toHaveAttribute('data-playing', action.kind);
    await expect(page).toHaveScreenshot(`${name}.png`, { maxDiffPixelRatio: 0.01 });
  });

test('A3 依序播放，播完回到最新畫面', async ({ page }) => {
  await playFirst(page, '', [{ kind: 'TURN_START', playerId: 'p1' }, { kind: 'MARKET_REFILL' }]);
  await expect(page.locator('body')).toHaveAttribute('data-playing', 'TURN_START');
  await expect(page.locator('body')).toHaveAttribute('data-playing', 'MARKET_REFILL');
  await expect(page.locator('body')).toHaveAttribute('data-playing', 'no');
});

test('A2 跳過演出旗標下不播放', async ({ page }) => {
  await playFirst(page, '&skipAnimation', [{ kind: 'MARKET_REFILL' }]);
  await expect(page.locator('body')).toHaveAttribute('data-playing', 'no');
});
