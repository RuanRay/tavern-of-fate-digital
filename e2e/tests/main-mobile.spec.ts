import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { PrivateView, PublicView } from '../../packages/protocol/src/index.ts';
import { itemTemplate, MAJOR_BY_ID } from '../../packages/catalog/src/index.ts';
import { expect, fullHeight, newPhone, shot, sit, test } from './table.ts';

/** 手機掛在 window 上的測試介面，只在網址帶 ?fixture 時提供（connection.ts） */
interface PhoneHooks {
  __tavernView?: (msg: { stateVersion: number; publicView: unknown; privateView: unknown }) => void;
  __tavernSent?: { event: string; payload: unknown }[];
}

const read = (name: string): unknown =>
  JSON.parse(
    readFileSync(new URL(`../../packages/protocol/fixtures/${name}.json`, import.meta.url), 'utf8'),
  );
/** 用純桌遊模式，跳過 18 歲提醒 */
const pub = (name: string) => {
  const v = read(name) as PublicView;
  v.houseRules.penaltyTheme = 'PURE_BOARDGAME';
  return v;
};
const mine = (change: Partial<PrivateView> = {}) => ({
  ...(read('private-p1') as PrivateView),
  ...change,
});
/** 輪到自己的自由行動時段 */
const myTurn = () => {
  const v = pub('view-turn-start');
  if (!v.game) throw new Error('範例沒有遊戲');
  v.game.turnOwnerId = 'p1';
  v.game.waiting = { kind: 'FREE_ACTION', playerId: 'p1', window: 'A' };
  return v;
};

/** 兩張大牌：一張盲蓋、一張已公開（審判逆位） */
const withMajors = () => {
  const me = mine();
  if (!me.available) throw new Error('範例沒有可用動作');
  return mine({
    majors: [
      { instanceId: 'm1', isPublic: false, templateId: null, orientation: null },
      {
        instanceId: 'm2',
        isPublic: true,
        templateId: 'MAJOR_20_JUDGEMENT',
        orientation: 'REVERSED',
      },
    ],
    available: {
      ...me.available,
      majors: [
        { instanceId: 'm1', usable: true },
        { instanceId: 'm2', usable: true },
      ],
    },
  });
};

let version = 0;
async function show(page: Page, publicView: PublicView, privateView: PrivateView) {
  await page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
    stateVersion: ++version,
    publicView,
    privateView,
  });
}
/** 用範例投影開啟主畫面 */
async function open(page: Page, publicView: PublicView, privateView: PrivateView) {
  await fullHeight(page);
  await page.goto('/?fixture');
  await show(page, publicView, privateView);
  await page.getByRole('button', { name: '開始冒險' }).click();
}
const sent = (page: Page) => page.evaluate(() => (window as PhoneHooks).__tavernSent);
async function press(page: Page, name: RegExp, ms: number) {
  await page.getByRole('button', { name }).hover();
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

test.describe('P2-08 主畫面', () => {
  test('A1 非自己回合時行動按鈕全部停用並顯示「等待 某某」；輪到自己才能擲骰', async ({
    page,
    table,
    browser,
  }) => {
    const phones = [
      await sit(page, table, '阿凱'),
      await newPhone(browser, table, '小芸'),
      await newPhone(browser, table, '大熊'),
    ];
    await page.getByRole('button', { name: '開始遊戲' }).click();
    for (const p of phones) await p.getByRole('button', { name: '開始冒險' }).click();
    const turns = await Promise.all(
      phones.map(async (p) => {
        await expect(p.getByRole('button', { name: '擲骰' })).toBeVisible();
        return p.getByText('輪到你了').isVisible();
      }),
    );
    expect(turns.filter(Boolean)).toHaveLength(1);
    const owner = ['阿凱', '小芸', '大熊'][turns.indexOf(true)] ?? '';
    for (const [i, p] of phones.entries()) {
      const main = p.getByRole('main');
      if (turns[i]) {
        await expect(p.getByRole('button', { name: '擲骰' })).toBeEnabled();
        continue;
      }
      await expect(p.getByText(`等待 ${owner}`)).toBeVisible();
      for (const b of await main.getByRole('button').all()) await expect(b).toBeDisabled();
    }
    // 真的送到伺服器：擲骰前的提示只在伺服器更新狀態後消失（之後可能要做決定，也可能直接能結束回合）
    const me = phones[turns.indexOf(true)] ?? page;
    const beforeRoll = me.getByText('先打大牌、用道具，或直接擲骰');
    await expect(beforeRoll).toBeVisible();
    await me.getByRole('button', { name: '擲骰' }).click();
    await expect(beforeRoll).toHaveCount(0);
  });

  test('A2 手牌顯示道具與盲蓋大牌，點開顯示卡表原文', async ({ page }) => {
    await open(page, myTurn(), withMajors());
    await page.getByRole('tab', { name: '手牌' }).click();
    await expect(page.getByRole('listitem')).toHaveCount(4);
    await shot(page, 'main-hand');
    for (const [id, usable] of [
      ['ITEM_26_BEAR_TRAP', true],
      ['ITEM_31_GUARDIAN_RUNE', false],
    ] as const) {
      const card = itemTemplate(id);
      await page.getByRole('button', { name: card.name }).click();
      const sheet = page.getByRole('dialog');
      await expect(sheet.getByText(card.text, { exact: true })).toBeVisible();
      const use = sheet.getByRole('button', { name: '使用', exact: true });
      if (usable) await expect(use).toBeEnabled();
      else {
        await expect(use).toBeDisabled();
        await expect(sheet.getByText('這張道具不能主動使用')).toBeVisible();
        await shot(page, 'main-hand-card');
      }
      await sheet.getByRole('button', { name: '收起' }).click();
    }
    // 沒公開的大牌不顯示牌名；已公開的顯示該朝向的原文
    await page.getByRole('button', { name: /^盲蓋大牌/ }).click();
    await expect(page.getByText('打出前，你也不知道牌面與正逆位。')).toBeVisible();
    await page.getByRole('button', { name: '收起' }).click();
    const judgement = MAJOR_BY_ID['MAJOR_20_JUDGEMENT'];
    await page.getByRole('button', { name: judgement?.name ?? '' }).click();
    await expect(page.getByRole('dialog')).toContainText(judgement?.reversed.text ?? '');
  });

  test('A3 打大牌需長按 0.6 秒；道具在面板按「使用」送出', async ({ page }) => {
    await open(page, myTurn(), withMajors());
    await page.getByRole('button', { name: /現在可用，去手牌看看/ }).click();
    await page.getByRole('button', { name: /^盲蓋大牌/ }).click();
    await press(page, /打出這張大牌/, 250);
    await page.waitForTimeout(600);
    expect(await sent(page)).toEqual([]);
    await press(page, /打出這張大牌/, 800);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: /捕獸夾/ }).click();
    await page.getByRole('button', { name: '使用', exact: true }).click();
    expect(await sent(page)).toEqual([
      { event: 'C2S_ACTION', payload: { type: 'PLAY_MAJOR', instanceId: 'm1' } },
      { event: 'C2S_ACTION', payload: { type: 'USE_ITEM', instanceId: 'i88' } },
    ]);
  });

  test('A3 結束回合需長按 0.6 秒，短按不送出', async ({ page }) => {
    const base = mine().available;
    if (!base) throw new Error('範例沒有可用動作');
    const available = { ...base, canRoll: false, canEndTurn: true };
    await open(page, myTurn(), mine({ available }));
    await press(page, /結束回合/, 250);
    await page.waitForTimeout(600);
    expect(await sent(page)).toEqual([]);
    await press(page, /結束回合/, 800);
    expect(await sent(page)).toEqual([{ event: 'C2S_ACTION', payload: { type: 'END_TURN' } }]);
  });

  test('命運流轉中不顯示在等誰', async ({ page }) => {
    const v = pub('view-turn-start');
    if (v.game) v.game.waiting = { kind: 'FATE_FLOWING' };
    await open(page, v, mine({ available: null }));
    await expect(page.getByText('命運流轉中')).toBeVisible();
    await expect(page.getByText(/^等待 /)).toHaveCount(0);
  });

  test('撤銷：只有房主的選單有入口；被詢問的人可以同意或拒絕', async ({ page }) => {
    await open(page, myTurn(), mine());
    await page.getByRole('button', { name: '設定' }).click();
    await page.getByRole('button', { name: '撤銷上一個動作' }).click();
    expect(await sent(page)).toEqual([{ event: 'C2S_HOST_UNDO', payload: {} }]);
    await page.getByRole('button', { name: '收起' }).click();

    const undoRequest = { requestId: 'u1', actionText: '擲骰' };
    await show(page, myTurn(), mine({ isHost: false, undoRequest }));
    await page.getByRole('button', { name: '同意' }).click();
    expect((await sent(page))?.at(-1)).toEqual({
      event: 'C2S_UNDO_RESPONSE',
      payload: { requestId: 'u1', accept: true },
    });
    await show(page, myTurn(), mine({ isHost: false }));
    await page.getByRole('button', { name: '設定' }).click();
    await expect(page.getByRole('button', { name: '撤銷上一個動作' })).toHaveCount(0);
    await page.getByRole('button', { name: '我的角色' }).click();
    await expect(page.getByRole('heading', { name: '命運替你抽到' })).toBeVisible();
  });

  const SHOTS: [string, () => PublicView, () => PrivateView][] = [
    ['main-my-turn', myTurn, () => mine()],
    ['main-waiting', () => pub('view-turn-start'), () => mine({ available: null })],
    ['main-duel', () => pub('duel-in-progress'), () => mine({ available: null })],
    ['main-game-over', () => pub('view-game-over'), () => mine({ available: null, items: [] })],
  ];
  for (const [name, v, p] of SHOTS)
    test(`A4 ${name} 截圖；熱區 ≥ 44 px、文字 ≥ 14 px、不會水平捲動`, async ({ page }) => {
      await open(page, v(), p());
      await shot(page, name);
      const check = () =>
        page.evaluate(() => ({
          small: Array.from(document.querySelectorAll('button'))
            .filter((el) => el.getBoundingClientRect().height < 44)
            .map((el) => el.outerHTML),
          tiny: Array.from(document.querySelectorAll('body *'))
            .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 14)
            .map((el) => el.outerHTML),
          overflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        }));
      const clean = { small: [], tiny: [], overflow: 0 };
      expect(await check()).toEqual(clean);
      for (const tab of ['手牌', '情報']) {
        await page.getByRole('tab', { name: tab }).click();
        expect(await check()).toEqual(clean);
      }
    });

  test('A4 情報分頁截圖（有亡魂的中局）', async ({ page }) => {
    await open(page, pub('view-blackout'), mine({ available: null }));
    await page.getByRole('tab', { name: '情報' }).click();
    // 只數頂部與玩家清單：紀錄內容也會出現「亡魂」
    await expect(page.locator('header, li.row').getByText('亡魂')).toHaveCount(2);
    await shot(page, 'main-info');
  });
});
