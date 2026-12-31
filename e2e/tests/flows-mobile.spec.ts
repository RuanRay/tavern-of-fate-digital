/** P2-15 必要流程（04 §8）。A3 斷網在 reconnect-mobile，A4 換機接管在 takeover-mobile */
import type { Browser, Page } from '@playwright/test';
import { expect, newPhone, sit, TABLE_SCREEN_KEY, test, type Table } from './table.ts';

/** 第一位玩家擲一次骰就遇到決策，回應後進入對決（非騙子骰） */
const SEED = '867,2,3,4';
const NAMES = ['阿凱', '小芸', '大熊', '米娜'];

async function joinFour(page: Page, table: Table, browser: Browser): Promise<Page[]> {
  const phones = [await sit(page, table, '阿凱')];
  for (const name of NAMES.slice(1)) phones.push(await newPhone(browser, table, name));
  return phones;
}

async function startGame(phones: Page[]): Promise<void> {
  await phones[0]?.getByRole('button', { name: '開始遊戲' }).click();
  for (const p of phones) await p.getByRole('button', { name: '開始冒險' }).click();
}

/** 符合條件的那支手機（畫面更新需要一點時間，所以輪詢） */
async function phoneWhere(phones: Page[], test: (p: Page) => Promise<boolean>): Promise<Page> {
  let found: Page | undefined;
  await expect
    .poll(
      async () => {
        for (const p of phones) if (await test(p)) found = p;
        return found !== undefined;
      },
      { timeout: 20_000 },
    )
    .toBe(true);
  if (!found) throw new Error('沒有符合的手機');
  return found;
}

/** 擲骰直到出現決策，回傳要回應的那支手機 */
async function rollToDecision(phones: Page[]): Promise<Page> {
  const roll = (p: Page) => p.getByRole('button', { name: '擲骰' });
  const mine = await phoneWhere(
    phones,
    async (p) => (await roll(p).count()) > 0 && (await roll(p).isEnabled()),
  );
  await roll(mine).click();
  return phoneWhere(phones, (p) => p.getByRole('dialog').isVisible());
}

/** 一個測試要開 4 支手機（A2 再加大螢幕）；Windows 的 WebKit 每個操作可能要數秒 */
test.describe.configure({ timeout: 150_000 });

const answerFirst = (p: Page) => p.getByRole('dialog').locator('.choice').first().click();

test.describe('P2-15 必要流程', () => {
  test('A1 4 支手機加入、選角、開局', async ({ page, table, browser }) => {
    const phones = await joinFour(page, table, browser);
    await page.getByRole('button', { name: '房主設定' }).click();
    await page.getByRole('button', { name: /^自選/ }).click();
    await page.getByRole('button', { name: '回到大廳' }).click();
    for (const p of phones) {
      await p.getByRole('button', { name: '選擇角色' }).click();
      await p.locator('.role-card:enabled').first().click();
      await p.getByRole('button', { name: /^就選/ }).click();
      await expect(p.getByRole('button', { name: /你選了/ })).toBeVisible();
    }
    await page.getByRole('button', { name: '開始遊戲' }).click();
    for (const p of phones) await expect(p.getByRole('button', { name: '開始冒險' })).toBeVisible();
  });

  test('A6 裝置矩陣 4 種都有設定', ({ page }, info) => {
    expect(page.viewportSize()?.width).toBe(info.project.use.viewport?.width);
    expect(info.config.projects.map((p) => p.name)).toEqual(
      expect.arrayContaining(['screen', 'mobile-ios', 'mobile-android', 'mobile-small']),
    );
  });
});

test.describe('P2-15 固定種子', () => {
  test.use({ seed: SEED });

  test('A2 跑到第一個決策並回應，大螢幕更新', async ({ page, table, browser }) => {
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      isMobile: false,
      hasTouch: false,
      deviceScaleFactor: 1,
    });
    const screen = await context.newPage();
    await screen.goto(`${table.url}screen/?key=${TABLE_SCREEN_KEY}`);
    const phones = await joinFour(page, table, browser);
    await startGame(phones);
    const body = screen.locator('body');
    const version = async () => Number(await body.getAttribute('data-rendered-version'));

    const who = await rollToDecision(phones);
    const before = await version();
    await answerFirst(who);
    await expect(who.getByRole('dialog')).toHaveCount(0);
    // 大螢幕先播完演出才畫新投影，最長等於伺服器的 ACK 上限（§11.4，25 秒）
    await expect.poll(version, { timeout: 27_000 }).toBeGreaterThan(before);
  });

  for (const [name, second, outcome] of [
    ['一致 → 對決結束', '對方贏了', null],
    ['不一致 → 等待裁決', '我贏了', '回報不一致或逾時，等待裁決'],
  ] as const) {
    test(`A5 對決回報${name}`, async ({ page, table, browser }) => {
      const phones = await joinFour(page, table, browser);
      await startGame(phones);
      await answerFirst(await rollToDecision(phones));
      const won = (p: Page) => p.getByRole('button', { name: '我贏了' });
      const first = await phoneWhere(phones, (p) => won(p).isVisible());
      const other = await phoneWhere(
        phones.filter((p) => p !== first),
        (p) => won(p).isVisible(),
      );
      await won(first).click();
      await expect(first.getByText('已回報；對方回報前可以改')).toBeVisible();
      await other.getByRole('button', { name: second }).click();
      if (outcome) {
        // 當事人是房主時，房主畫面上是裁決面板，不是等待文字
        await expect(won(first)).toHaveCount(0);
        await phoneWhere(phones, (p) => p.getByText(outcome).first().isVisible());
      } else {
        for (const p of [first, other]) {
          await expect(won(p)).toHaveCount(0);
          await expect(p.getByText(/等待裁決/)).toHaveCount(0);
        }
      }
    });
  }
});
