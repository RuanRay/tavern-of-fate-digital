import { expect, test, type Page } from '@playwright/test';
import { SCREEN_KEY } from '../playwright.config.ts';

/** packages/protocol/fixtures 的公開投影（P1-38） */
const FIXTURES = [
  'view-lobby',
  'view-turn-start',
  'duel-in-progress',
  'duel-verdict',
  'view-blackout',
  'view-game-over',
];

/** fixture 模式下大螢幕掛在 window 上的測試介面（apps/screen-client/src/view-source.ts） */
interface ScreenHooks {
  __tavernView?: (msg: unknown) => void;
  __tavernTexts?: DrawnText[];
}

interface DrawnText {
  text: string;
  size: number;
  height: number;
  kind: 'stat' | 'number' | 'text';
}

/** 開 fixture 模式並等第一份投影畫完 */
async function openFixture(page: Page, name: string): Promise<void> {
  await page.goto(`/screen/?fixture=${name}`);
  await expect(page.locator('body')).toHaveAttribute('data-rendered-version', '1');
}

test.describe('大螢幕', () => {
  test('帶正確密鑰時連線並顯示大廳', async ({ page }) => {
    await page.goto(`/screen/?key=${SCREEN_KEY}`);
    await expect(page.locator('body')).toHaveAttribute('data-connection', 'connected');
    await expect(page.locator('canvas')).toBeVisible();
    // Phaser 畫面允許 1% 像素差（04_驗證與測試規範 §8）
    await expect(page).toHaveScreenshot('lobby.png', { maxDiffPixelRatio: 0.01 });
  });

  test('密鑰錯誤時拒絕連線', async ({ page }) => {
    await page.goto('/screen/?key=wrong');
    await expect(page.locator('body')).toHaveAttribute('data-connection', 'error');
  });

  for (const name of FIXTURES) {
    test(`A1 ${name} 截圖 1920×1080`, async ({ page }) => {
      await openFixture(page, name);
      expect(page.viewportSize()).toEqual({ width: 1920, height: 1080 });
      await expect(page).toHaveScreenshot(`${name}.png`, { maxDiffPixelRatio: 0.01 });
    });
  }

  test('A2 文字高度：三大數值 ≥ 36 px、其他數值 ≥ 28 px、內文 ≥ 22 px', async ({ page }) => {
    for (const name of FIXTURES.filter((f) => f !== 'view-lobby')) {
      await openFixture(page, name);
      const texts = await page.evaluate(
        () => (window as unknown as ScreenHooks).__tavernTexts ?? [],
      );
      expect(texts.length, name).toBeGreaterThan(50);
      const min = { stat: 36, number: 28, text: 22 };
      const bad = texts.filter((t) => t.size < min[t.kind] || t.height < min[t.kind]);
      expect(bad, name).toEqual([]);
      expect(texts.filter((t) => t.kind === 'stat').length, name).toBeGreaterThan(0);
    }
  });

  test('A5 收到新 S2C_VIEW 後 100 ms 內畫面更新', async ({ page }) => {
    await openFixture(page, 'view-turn-start');
    const elapsed = await page.evaluate(async () => {
      const send = (window as unknown as ScreenHooks).__tavernView;
      if (!send) throw new Error('fixture 模式沒有提供 __tavernView');
      const t0 = performance.now();
      send({
        stateVersion: 2,
        publicView: {
          phase: 'LOBBY',
          paused: false,
          screenOnline: true,
          houseRules: {
            penaltyTheme: 'ALCOHOL_STANDARD',
            decisionTimeoutSec: 30,
            roleMode: 'RANDOM',
          },
          lobby: {
            roomPin: '4321',
            joinUrls: ['http://192.168.1.10:5174/?pin=4321'],
            seats: [],
            canStart: false,
            startBlockReason: '至少 3 人才能開始',
            resumable: [],
          },
          game: null,
          log: [],
          endCountdown: null,
          resumeWaiting: null,
        },
      });
      // 等到下一次畫面真的畫出來（兩個 animation frame）
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return {
        ms: performance.now() - t0,
        version: document.body.dataset['renderedVersion'],
        phase: document.body.dataset['phase'],
      };
    });
    expect(elapsed.version).toBe('2');
    expect(elapsed.phase).toBe('LOBBY');
    expect(elapsed.ms).toBeLessThan(100);
  });
});
