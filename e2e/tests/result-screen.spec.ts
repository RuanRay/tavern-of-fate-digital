/** 任務 P3-06：大螢幕結算畫面（規格書 §11.3、§13.12） */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { GameResult, PublicView } from '../../packages/protocol/src/index.ts';

interface ScreenHooks extends Window {
  __tavernView?: (msg: { stateVersion: number; publicView: PublicView }) => void;
  __tavernTexts?: { text: string; size: number; height: number }[];
}

const DIR = new URL('../../packages/protocol/fixtures/', import.meta.url);
// CI 上軟體繪圖一張 1920×1080 可能超過預設的 5 秒
const SHOT = { maxDiffPixelRatio: 0.01, timeout: 15_000 };

/** 範例的結算（淘汰勝利）改成指定的勝利方式；分數勝利時改成示意圖那樣有分數的名次 */
function gameOver(victoryType: GameResult['victoryType']) {
  const view = JSON.parse(readFileSync(new URL('view-game-over.json', DIR), 'utf8')) as PublicView;
  const r = view.game?.result;
  if (!r) throw new Error('範例沒有結算');
  r.victoryType = victoryType;
  if (victoryType !== 'ELIMINATION') {
    const rows = [
      { crystals: 14, tavernValue: 9, relicValue: 21, total: 44, drunk: 0 },
      { crystals: 11, tavernValue: 10, relicValue: 0, total: 21, drunk: 1 },
      { crystals: 8, tavernValue: 6, relicValue: 0, total: 14, drunk: 3 },
    ];
    r.scoreboard.forEach((s, i) => {
      const row = rows[i];
      if (row) Object.assign(s, row, { isGhost: false, rank: i + 1 });
    });
  }
  return view;
}

async function open(page: Page, view: PublicView) {
  await page.goto('/screen/?fixture=view-turn-start');
  await expect(page.locator('body')).toHaveAttribute('data-rendered-version', '1');
  await page.evaluate((v) => (window as ScreenHooks).__tavernView?.(v), {
    stateVersion: 2,
    publicView: view,
  });
  await expect(page.locator('body')).toHaveAttribute('data-rendered-version', '2');
}

const texts = async (page: Page) =>
  (await page.evaluate(() => (window as ScreenHooks).__tavernTexts ?? [])).map((t) => t.text);

const CASES = [
  ['RELIC_ESCORT', '聖物勝利', '由 玩家2 唸出許願台詞'],
  ['ELIMINATION', '淘汰勝利', '由 玩家2 唸出許願台詞'],
  ['HIGHEST_SCORE', '分數勝利', '由分數最低的 玩家3 朗讀結語'],
] as const;

for (const [type, label, closing] of CASES)
  test(`A1 ${label}`, async ({ page }) => {
    const view = gameOver(type);
    if (type === 'HIGHEST_SCORE') {
      // 最後一位是亡魂：不計分，也不會被選去朗讀
      const last = view.game?.result?.scoreboard.at(-1);
      if (last) last.isGhost = true;
    }
    await open(page, view);
    const shown = await texts(page);
    expect(shown).toContain(`遊戲結束・${label}`);
    expect(shown).toContain(closing);
    await expect(page).toHaveScreenshot(`result-${type}.png`, SHOT);
  });

test('A2 分數與本局紀錄照伺服器給的顯示', async ({ page }) => {
  const view = gameOver('HIGHEST_SCORE');
  const r = view.game?.result;
  if (!r) throw new Error('範例沒有結算');
  await open(page, view);
  const shown = await texts(page);
  for (const s of r.scoreboard)
    for (const n of [s.rank, s.crystals, s.tavernValue, s.relicValue, s.total, s.drunk])
      expect(shown).toContain(String(n));
  for (const value of [
    r.stats.durationText,
    r.stats.turnText,
    '12 場',
    '26 杯',
    '玩家1 11 杯',
    '玩家2、玩家1 各 1 次',
  ])
    expect(shown).toContain(value);
});
