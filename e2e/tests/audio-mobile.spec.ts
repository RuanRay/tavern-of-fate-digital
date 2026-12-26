/** 任務 P2-26M：房主音量面板與手機提示音設定（規格書 §11.5） */
import { readFileSync } from 'node:fs';
import type { PrivateView, PublicView } from '../../packages/protocol/src/index.ts';
import { expect, fullHeight, shot, sit, test } from './table.ts';

const DIR = new URL('../../packages/protocol/fixtures/', import.meta.url);
const read = (file: string): unknown => JSON.parse(readFileSync(new URL(file, DIR), 'utf8'));
interface PhoneHooks extends Window {
  __tavernView?: (msg: unknown) => void;
  __tavernAudio?: (audio: unknown) => void;
  __tavernSent?: { event: string; payload: { music?: number } }[];
}

test('A1 拖動滑桿時節流送出（≤ 5 次／秒）', async ({ page }) => {
  await fullHeight(page);
  await page.goto('/?fixture');
  const view = read('view-lobby.json') as PublicView;
  view.houseRules.penaltyTheme = 'PURE_BOARDGAME';
  const me = read('private-p1.json') as PrivateView;
  await page.evaluate((msg) => (window as PhoneHooks).__tavernView?.(msg), {
    stateVersion: 1,
    publicView: view,
    privateView: me,
  });
  await page.evaluate(() =>
    (window as PhoneHooks).__tavernAudio?.({ master: 80, music: 60, sfx: 80, muted: false }),
  );
  await page.getByRole('button', { name: '音量' }).click();
  await shot(page, 'audio-panel');
  // 一秒內拖 50 格
  const sent = await page.getByRole('slider', { name: '音樂' }).evaluate(async (el) => {
    const input = el as HTMLInputElement;
    const started = performance.now();
    for (let v = 1; v <= 50; v++) {
      input.value = String(v);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 20));
    }
    const duringDrag = (window as PhoneHooks).__tavernSent?.length ?? 0;
    const seconds = (performance.now() - started) / 1000;
    await new Promise((r) => setTimeout(r, 600));
    return { duringDrag, seconds, all: (window as PhoneHooks).__tavernSent ?? [] };
  });
  expect(sent.duringDrag).toBeGreaterThan(0);
  // 拖動期間每秒最多 5 次，另加放手後補送的最後一次
  expect(sent.all.length).toBeLessThanOrEqual(Math.ceil(sent.seconds * 5) + 1);
  expect(sent.all.at(-1)?.payload.music).toBe(50);
});

test('A2 提示音設定重新整理後保留；房主收得到大螢幕音量', async ({ page, table }) => {
  await sit(page, table, '阿凱');
  await page.getByRole('button', { name: '音量' }).click();
  await expect(page.getByRole('slider', { name: '總音量' })).toHaveValue('80');
  await page.getByRole('checkbox', { name: '大螢幕靜音' }).check();
  await page.getByRole('slider', { name: '提示音量' }).fill('35');
  await page.getByRole('checkbox', { name: /輪到我時/ }).uncheck();
  await page.reload();
  await page.getByRole('button', { name: '音量' }).click();
  await expect(page.getByRole('slider', { name: '提示音量' })).toHaveValue('35');
  await expect(page.getByRole('checkbox', { name: /輪到我時/ })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: '大螢幕靜音' })).toBeChecked();
});
