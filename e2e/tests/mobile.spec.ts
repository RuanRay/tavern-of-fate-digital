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

  test('A2 自選模式：已被選的角色停用並顯示「已被選」', async ({ page, table, browser }) => {
    await sit(page, table, '阿凱');
    const second = await newPhone(browser, table, '小芸');
    await page.getByRole('button', { name: '房主設定' }).click();
    await page.getByRole('button', { name: /^自選/ }).click();
    await page.getByRole('button', { name: '回到大廳' }).click();

    await second.getByRole('button', { name: '選擇角色' }).click();
    await second.getByRole('button', { name: /賭徒/ }).click();
    await second.getByRole('button', { name: '就選賭徒' }).click();
    await expect(second.getByRole('button', { name: /你選了賭徒/ })).toBeVisible();
    await expect(page.getByRole('listitem')).toHaveText([/阿凱.*選角色中/, /小芸.*賭徒/]);

    await page.getByRole('button', { name: '選擇角色' }).click();
    const taken = page.getByRole('button', { name: /賭徒/ });
    await expect(taken).toBeDisabled();
    await expect(taken).toContainText('已被選：小芸');
    await page.getByRole('button', { name: /吟遊詩人/ }).click();
    await shot(page, 'pick-role');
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

  test('A4 無酒精模式不擋，大廳改顯示不喝酒的說明；房主可從提醒畫面切換', async ({
    page,
    table,
    browser,
  }) => {
    await page.goto(table.url);
    await fillJoin(page, table.pin, '阿凱');
    await page.getByRole('button', { name: '改成無酒精模式' }).click();
    await expect(page.getByText('阿凱（你）')).toBeVisible();
    const second = await (await browser.newContext()).newPage();
    await second.goto(table.url);
    await fillJoin(second, table.pin, '小芸');
    await expect(second.getByText('小芸（你）')).toBeVisible();
    await expect(second.getByText(/本局不喝酒/)).toBeVisible();
    await expect(second.getByRole('button', { name: /我已滿 18 歲/ })).toHaveCount(0);
  });

  test('A7 可停用小遊戲；少於 2 種時無法儲存並顯示原因', async ({ page, table }) => {
    await sit(page, table, '阿凱');
    await page.getByRole('button', { name: '房主設定' }).click();
    await page.getByRole('button', { name: /自訂小遊戲/ }).click();
    const boxes = page.getByRole('checkbox');
    await expect(boxes).toHaveCount(8);
    for (let i = 1; i < 8; i++) await boxes.nth(i).uncheck();
    const save = page.getByRole('button', { name: '儲存', exact: true });
    await expect(save).toBeDisabled();
    await expect(page.getByText('至少保留 2 種可用小遊戲')).toBeVisible();
    await shot(page, 'minigames');
    await boxes.nth(1).check();
    await save.click();
    await expect(page.getByText('可用 2 種')).toBeVisible();
    await page.reload();
    await expect(page.getByText(/小遊戲 2 種/)).toBeVisible();
  });

  test('LOB-04 自訂小遊戲文字存到伺服器；只填一半不能儲存', async ({ page, table }) => {
    await sit(page, table, '阿凱');
    const open = async () => {
      await page.getByRole('button', { name: '房主設定' }).click();
      await page.getByRole('button', { name: /自訂小遊戲/ }).click();
      await page.getByText('改名稱或玩法').first().click();
    };
    await open();
    await page.getByLabel('自訂名稱（20 字內）').first().fill('剪刀石頭布');
    const save = page.getByRole('button', { name: '儲存', exact: true });
    await expect(save).toBeDisabled();
    await page.getByLabel('自訂玩法（200 字內）').first().fill('三戰兩勝');
    await save.click();
    await page.getByRole('button', { name: /^45 秒/ }).click();
    await expect(page.getByRole('button', { name: /^45 秒/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.reload();
    await expect(page.getByText(/決策時限 45 秒/)).toBeVisible();
    await open();
    await expect(page.getByLabel('自訂玩法（200 字內）').first()).toHaveValue('三戰兩勝');
  });

  test('LOB-03 請離與轉讓房主都要再確認一次', async ({ page, table, browser }) => {
    await sit(page, table, '阿凱');
    const second = await newPhone(browser, table, '小芸');
    const third = await newPhone(browser, table, '大熊');
    await page.getByRole('button', { name: '房主設定' }).click();
    await shot(page, 'host-settings');

    const bear = page.getByRole('listitem').filter({ hasText: '大熊' });
    await bear.getByRole('button', { name: '請離' }).click();
    await bear.getByRole('button', { name: '取消' }).click();
    await expect(bear).toBeVisible();
    await bear.getByRole('button', { name: '請離' }).click();
    await bear.getByRole('button', { name: '確定' }).click();
    await expect(bear).toHaveCount(0);
    await expect(third.getByText('你已被請離座位，可以重新加入')).toBeVisible();
    await expect(third.getByRole('button', { name: '加入' })).toBeVisible();

    const yun = page.getByRole('listitem').filter({ hasText: '小芸' });
    await yun.getByRole('button', { name: '轉讓房主' }).click();
    await yun.getByRole('button', { name: '確定' }).click();
    await expect(second.getByRole('button', { name: '房主設定' })).toBeVisible();
    await expect(page.getByText('阿凱（你）')).toBeVisible();
    await expect(page.getByRole('button', { name: '房主設定' })).toHaveCount(0);
  });

  test('A5 重新整理後回到大廳原座位', async ({ page, table, browser }) => {
    await sit(page, table, '阿凱');
    const second = await newPhone(browser, table, '小芸');
    await second.reload();
    await expect(second.getByText('小芸（你）')).toBeVisible();
    await expect(page.getByRole('listitem')).toHaveText([/阿凱.*準備好了/, /小芸.*準備好了/]);
  });

  test('手機熱區 ≥ 44 px、文字 ≥ 14 px、不會水平捲動', async ({ page, table, browser }) => {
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
    await newPhone(browser, table, '這也是剛好十二字的玩家');
    await page.getByRole('button', { name: '房主設定' }).click();
    await page.getByRole('button', { name: /^自選/ }).click();
    expect(await check()).toEqual(clean);
    await page.getByRole('button', { name: /自訂小遊戲/ }).click();
    expect(await check()).toEqual(clean);
    await page.getByRole('button', { name: '不儲存，返回' }).click();
    await page.getByRole('button', { name: '回到大廳' }).click();
    await page.getByRole('button', { name: '選擇角色' }).click();
    expect(await check()).toEqual(clean);
  });
});
