import { expect, fillJoin, fullHeight, newPhone, shot, sit, test } from './table.ts';

test.describe('手機', () => {
  test('開啟後連線並顯示歡迎畫面', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: '命運酒館' })).toBeVisible();
    await expect(page.getByText('已連線')).toBeVisible();
    // 手機 DOM 允許 0.2% 像素差（04_驗證與測試規範 §8）
    await expect(page).toHaveScreenshot('welcome.png', { maxDiffPixelRatio: 0.002 });
  });

  test('畫面不會水平捲動', async ({ page }) => {
    await page.goto('/');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe('P2-07 加入與大廳', () => {
  test.beforeEach(({ page }) => fullHeight(page));

  test('A1 PIN 錯誤顯示伺服器回的錯誤文字', async ({ page, table }) => {
    await page.goto(table.url);
    const wrong = table.pin === '0000' ? '1111' : '0000';
    await expect(page.getByRole('button', { name: '加入' })).toBeDisabled();
    await fillJoin(page, wrong, '阿凱');
    await expect(page.getByRole('alert')).toHaveText('房間 PIN 錯誤');
  });

  test('A3 開局條件不足時按鈕停用並顯示原因；條件足夠後開局，手機顯示自己的角色', async ({
    page,
    table,
    browser,
  }, testInfo) => {
    await sit(page, table, '阿凱');
    const start = page.getByRole('button', { name: '開始遊戲' });
    await expect(start).toBeDisabled();
    await expect(page.getByText('至少 3 人才能開始')).toBeVisible();
    expect(await start.evaluate((el) => getComputedStyle(el).filter)).toContain('grayscale(1)');
    const second = await newPhone(browser, table, '小芸');
    await expect(second.getByRole('button', { name: '開始遊戲' })).toHaveCount(0);
    await newPhone(browser, table, '大熊');
    await shot(page, 'lobby-host');
    await start.click();
    await expect(page.getByRole('heading', { name: '命運替你抽到' })).toBeVisible();
    await expect(second.getByRole('heading', { name: '命運替你抽到' })).toBeVisible();
    await expect(page.getByText(/發動技能時要喊出台詞/)).toBeVisible();
    await expect(page.getByRole('term')).toHaveCount(2);
    // 角色是隨機的，不設基準；附在報告裡供人檢查
    const path = testInfo.outputPath('role.png');
    await page.screenshot({ path });
    await testInfo.attach('role', { path });
  });

  test('A4 18 歲提醒需按「我已滿 18 歲」才能進入', async ({ page, table }) => {
    await page.goto(`${table.url}?pin=4827`);
    await expect(page.getByText('請輸入暱稱')).toBeVisible();
    await shot(page, 'join');
    await fillJoin(page, table.pin, '阿凱');
    const ok = page.getByRole('button', { name: /我已滿 18 歲/ });
    await expect(ok).toBeVisible();
    await expect(page.getByText('阿凱（你）')).toHaveCount(0);
    await shot(page, 'age');
    await ok.click();
    await expect(page.getByText('阿凱（你）')).toBeVisible();
  });

  test('A5 重新整理後回到大廳原座位', async ({ page, table, browser }) => {
    await sit(page, table, '阿凱');
    const second = await newPhone(browser, table, '小芸');
    await second.reload();
    await expect(second.getByText('小芸（你）')).toBeVisible();
    await expect(page.getByRole('listitem')).toHaveText([/阿凱.*準備好了/, /小芸.*準備好了/]);
  });

  test('手機熱區 ≥ 44 px、文字 ≥ 14 px、不會水平捲動', async ({ page, table }) => {
    await page.goto(table.url);
    const check = () =>
      page.evaluate(() => {
        const small = Array.from(document.querySelectorAll('button, input'))
          .filter((el) => el.getBoundingClientRect().height < 44)
          .map((el) => el.outerHTML);
        const tiny = Array.from(document.querySelectorAll('body *'))
          .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 14)
          .map((el) => el.outerHTML);
        const overflow = document.documentElement.scrollWidth - window.innerWidth;
        return { small, tiny, overflow: Math.max(0, overflow) };
      });
    const clean = { small: [], tiny: [], overflow: 0 };
    await expect(page.getByRole('button', { name: '加入' })).toBeVisible();
    expect(await check()).toEqual(clean);
    await sit(page, table, '名字剛好十二個字的玩家');
    expect(await check()).toEqual(clean);
  });
});
