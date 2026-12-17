import { expect, test } from '@playwright/test';

/**
 * 大螢幕重畫時間。測試機沒有顯示卡，1920×1080 用 CPU 算圖，畫面靜止時一格也要約 60 ms，
 * 所以只量「收到投影 → 場景重畫完成」的時間，不含顯示輸出（使用者 2026-12-17 決定；實機試玩時再確認）。
 * 由 screen-perf 專案在其他測試跑完後單獨執行，避免平行負載影響計時。
 */
test.describe('大螢幕效能', () => {
  test('A5 收到新 S2C_VIEW 後 100 ms 內畫面更新', async ({ page }) => {
    await page.goto('/screen/?fixture=view-turn-start');
    await expect(page.locator('body')).toHaveAttribute('data-rendered-version', '1');
    const elapsed = await page.evaluate(() => {
      const send = (window as Window & { __tavernView?: (msg: unknown) => void }).__tavernView;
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
