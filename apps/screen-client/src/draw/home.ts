/** 首頁的標題與存檔資訊，以及大廳的裝飾（docs/UI示意 Title、Lobby）。 */
import type { PublicView } from '@tavern/protocol';
import {
  colors,
  screenFontSize as F,
  screenLayout as L,
  screenStrings as S,
  strings,
} from '@tavern/ui-tokens';
import { graphics, hex, text, type Layer } from './kit.ts';
import { bracket, flourish, gold, rule } from './ornament.ts';
import { orbits, wheel } from './wheel.ts';

const M = S.menu;

/** 首頁右欄：左緣、文字選單與寶石按鈕的起點 */
export const HOME = { x: 1140, menuY: 426, step: 74 } as const;

/** 左邊命運之輪，右邊書名與細線 */
export function drawTitle(layer: Layer): void {
  const [cx, cy] = [630, L.height / 2];
  orbits(layer, cx, cy);
  wheel(layer, cx, cy, 640);
  const { x } = HOME;
  text(layer, x + 4, 210, M.tagline, { size: F.label, color: colors.muted }).setLetterSpacing(12);
  const title = text(layer, x, 236, strings.gameTitle, { size: F.pin, bold: true });
  title.setLetterSpacing(14);
  title.setFill(gold(title.context, 0, 0, title.width, title.height));
  rule(layer, x, 391, 600);
}

type Save = NonNullable<PublicView['lobby']>['resumable'][number];
/** 寶石按鈕下方的存檔時間、進度與玩家 */
export function drawSaveInfo(layer: Layer, save: Save, y: number): void {
  // sv-SE 的寫法就是示意圖的 2026-12-14 22:40
  const time = new Date(save.savedAt).toLocaleString('sv-SE').slice(0, 16);
  const info = [
    M.saved,
    time,
    ...(save.playedMs === undefined ? [] : [M.played(save.playedMs)]),
    ...(save.moon ? [M.moon(save.moon.position, save.moon.max)] : []),
  ].join('・');
  graphics(layer)
    .lineStyle(1, hex(colors.panel), 1)
    .lineBetween(HOME.x, y, HOME.x + 600, y);
  text(layer, HOME.x, y + 16, `${info}\n${save.nicknames.join('、')}`, {
    size: F.body,
    color: colors.muted,
    wrap: 700,
  }).setLineSpacing(8);
}

/** 首頁左下角的按鍵說明 */
export function drawKeyHints(layer: Layer): void {
  let x = L.safe + 24;
  for (const [key, use] of M.keys) {
    const y = L.height - L.safe - 40;
    const k = text(layer, x, y, key, { size: F.body });
    const u = text(layer, x + k.width + 10, y, use, { size: F.body, color: colors.muted });
    x += k.width + u.width + 42;
  }
}

/** 右下角的曲名 */
export function drawTrack(layer: Layer, name: string): void {
  text(layer, L.width - L.safe - 24, L.height - L.safe - 40, M.track(name), {
    size: F.body,
    color: colors.muted,
    origin: [1, 0],
  });
}

/** 大廳的裝飾墊在 drawLobby 的內容底下：座位圈中央的輪子、標題花飾、QR Code 外框 */
export function drawLobbyDecor(layer: Layer): void {
  wheel(layer, 560, L.height / 2, 400);
  flourish(layer, 1480, 118, 120);
  bracket(layer, { x: 1120, y: 170, w: 300, h: 300 });
}
