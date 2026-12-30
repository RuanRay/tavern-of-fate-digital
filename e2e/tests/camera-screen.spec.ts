/** 任務 P3-09：棋盤鏡頭 */
import type { VisualAction } from '../../packages/protocol/src/index.ts';
import { expect, test, type Page } from '@playwright/test';

interface ScreenHooks extends Window {
  __tavernScript?: (msg: { scriptId: string; actions: VisualAction[] }) => void;
}
const LEFT_CARD = { x: 40, y: 40, width: 392, height: 840 };
const BOARD = { x: 448, y: 0, width: 1024, height: 1080 };

async function open(page: Page, query: string) {
  await page.goto(`/screen/?fixture=view-turn-start${query}`);
  await expect(page.locator('body')).toHaveAttribute('data-rendered-version', '1');
}
async function play(page: Page, actions: VisualAction[]) {
  await page.evaluate((msg) => (window as ScreenHooks).__tavernScript?.(msg), {
    scriptId: 's1',
    actions,
  });
  await expect(page.locator('body')).toHaveAttribute('data-playing', 'no', { timeout: 15_000 });
}
const GRAVEYARD: VisualAction[] = [{ kind: 'PLACE_TOKEN', playerId: 'p1', tileId: 14 }];

test('C1 鏡頭移動時玩家卡不動，棋盤有動', async ({ page }) => {
  await open(page, '&camera');
  const cards = await page.screenshot({ clip: LEFT_CARD });
  const board = await page.screenshot({ clip: BOARD });
  await play(page, GRAVEYARD);
  expect((await page.screenshot({ clip: LEFT_CARD })).equals(cards)).toBe(true);
  expect((await page.screenshot({ clip: BOARD })).equals(board)).toBe(false);
});

test('C6 關掉鏡頭跟隨後永遠是全景', async ({ page }) => {
  await open(page, '&camera');
  await page.keyboard.press('c');
  const overview = await page.screenshot({ clip: BOARD });
  await play(page, GRAVEYARD);
  expect((await page.screenshot({ clip: BOARD })).equals(overview)).toBe(true);
});
