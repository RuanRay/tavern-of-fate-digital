/** 任務 P3-03：完整 HUD（規格書 §11.3、示意圖 Cards 畫板） */
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { PublicView } from '../../packages/protocol/src/index.ts';

// CI 上軟體繪圖一張 1920×1080 可能超過預設的 5 秒
const SHOT = { maxDiffPixelRatio: 0.01, timeout: 15_000 };

interface ScreenHooks extends Window {
  __tavernView?: (msg: { stateVersion: number; publicView: PublicView }) => void;
  __tavernTexts?: { text: string; size: number; height: number; kind: string }[];
  __tavernGlows?: unknown[];
}

const DIR = new URL('../../packages/protocol/fixtures/', import.meta.url);

/** 四張卡擺出示意圖的狀態：行動中；離線代行＋瀕死；全佔＋聖物＋公開大牌；斷片代理；醉意 5 */
function everyState(): PublicView {
  const view = JSON.parse(readFileSync(new URL('view-turn-start.json', DIR), 'utf8')) as PublicView;
  const g = view.game;
  if (!g) throw new Error('範例沒有遊戲');
  const [a, b, c, d] = [...g.players].sort((x, y) => x.seatIndex - y.seatIndex);
  if (!a || !b || !c || !d) throw new Error('範例不是四人');
  g.turnOwnerId = a.id;
  Object.assign(b, { connected: false, bot: true, hp: 2 });
  Object.assign(c, {
    tavernCount: 4,
    fullDistricts: ['CUPS_ST', 'WANDS_ST'],
    majorCount: 2,
    publicMajors: ['MAJOR_20_JUDGEMENT', 'MAJOR_00_FOOL'].map((templateId, i) => ({
      instanceId: `m${i}`,
      templateId,
      orientation: 'UPRIGHT',
    })),
    relic: { relicId: 'POPE_TWIN_KEYS', escortMode: 'DIRECT', passedTempleCheckpoint: false },
  });
  Object.assign(d, { drunk: 5 });
  g.proxy = { responderId: c.id, subjectId: d.id };
  view.log = [
    { seq: 1, text: '玩家1 抽了一張小牌', tone: 'INFO' },
    { seq: 2, text: '玩家2 受到傷害', tone: 'BAD' },
    { seq: 3, text: '玩家3 得到 2 晶石', tone: 'GOOD' },
  ];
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
const texts = (page: Page) => page.evaluate(() => (window as ScreenHooks).__tavernTexts ?? []);

test('A1 玩家卡各種狀態都能顯示', async ({ page }) => {
  await open(page, everyState());
  const shown = (await texts(page)).map((t) => t.text);
  for (const s of ['行動中', '離線', '瀕死', '全', '聖物', '審', '愚', '由 3 號代理', '代理'])
    expect(shown, s).toContain(s);
  await expect(page).toHaveScreenshot('hud-states.png', SHOT);
});

test('A2 文字高度：三大數值 ≥ 36 px、其他數值 ≥ 28 px、內文 ≥ 22 px', async ({ page }) => {
  await open(page, everyState());
  const min: Record<string, number> = { stat: 36, number: 28, text: 22 };
  const all = await texts(page);
  expect(all.filter((t) => t.size < (min[t.kind] ?? 22) || t.height < (min[t.kind] ?? 22))).toEqual(
    [],
  );
});

test('A3 只有兩處金色發光', async ({ page }) => {
  await open(page, everyState());
  expect(await page.evaluate(() => (window as ScreenHooks).__tavernGlows?.length)).toBe(2);
});

test('事件紀錄 8 秒後淡出', async ({ page }) => {
  await open(page, everyState());
  const has = async () => (await texts(page)).some((t) => t.text === '玩家2 受到傷害');
  expect(await has()).toBe(true);
  await expect.poll(has, { timeout: 12_000 }).toBe(false);
});

test('A1 公開決策倒數條跟著時間走', async ({ page }) => {
  const at = Date.parse('2026-01-01T00:00:00Z');
  await page.clock.setFixedTime(at);
  const view = everyState();
  const g = view.game;
  const responder = g?.players.find((p) => p.seatIndex === 2);
  if (!g || !responder) throw new Error('範例沒有 3 號');
  g.waiting = {
    kind: 'DECISION',
    playerId: responder.id,
    prompt: '跟注？',
    deadline: { endsAt: at + 6000, totalMs: 20_000 },
  };
  await open(page, view);
  const body = page.locator('body');
  await expect(body).toHaveAttribute('data-countdown', '6');
  await expect(page).toHaveScreenshot('hud-countdown.png', SHOT);
  await page.clock.setFixedTime(at + 3000);
  await expect(body).toHaveAttribute('data-countdown', '3');
});

test('偷看時大螢幕只寫是誰在看', async ({ page }) => {
  const view = everyState();
  const g = view.game;
  const who = g?.players.find((p) => p.seatIndex === 2);
  if (!g || !who) throw new Error('範例沒有 3 號');
  g.waiting = {
    kind: 'DECISION',
    playerId: who.id,
    prompt: '偷看後決定要不要轉 180 度',
    peek: true,
  };
  // 事件紀錄 8 秒後淡出，截得慢時內容會不同：這張不放紀錄
  view.log = [];
  await open(page, view);
  expect((await texts(page)).map((t) => t.text)).toContain(`${who.nickname}正在看命運之牌`);
  await expect(page).toHaveScreenshot('hud-peek.png', SHOT);
});
