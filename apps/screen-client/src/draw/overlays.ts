/** 左下事件紀錄、右下回合資訊、公告與暫停覆蓋層（§11.3）。 */
import type { LogEntry, PublicGameView, PublicView } from '@tavern/protocol';
import {
  colors,
  screenFontSize as F,
  screenLayout as L,
  screenStrings as S,
  strings,
} from '@tavern/ui-tokens';
import type { ConnState } from '../view-source.ts';
import { drawJoinInfo } from './lobby.ts';
import { turnInfo } from '../present.ts';
import { graphics, hex, panel, text, type Layer } from './kit.ts';
import { tag } from './button.ts';
import { baked, bracket, fade, heading, pips, plaque, scrim, shards } from './ornament.ts';
import { paintWheel, wheel } from './wheel.ts';
import type { Rect } from '../layout.ts';

const TONE: Record<LogEntry['tone'], string> = {
  INFO: colors.parchment,
  GOOD: colors.ghost,
  BAD: colors.dyingText,
};

/** 牌桌背景：夜色、極淡的命運之輪與碎片（示意圖 Main）。crop 只畫一段，兩側各貼一次 */
export function drawTableBack(layer: Layer, crop?: { x: number; w: number }): void {
  const img = baked(layer, 'hud-backdrop', { x: 0, y: 0, w: L.width, h: L.height }, (c) => {
    const [x, y] = [L.width / 2, L.height / 2];
    c.save();
    c.translate(x, y);
    c.save();
    c.scale(L.width / L.height, 1);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, y * Math.SQRT2);
    g.addColorStop(0, colors.stageLift);
    g.addColorStop(0.5, colors.stageMid);
    g.addColorStop(1, colors.stage);
    c.fillStyle = g;
    c.fillRect(-L.width, -L.height, L.width * 2, L.height * 2);
    c.restore();
    c.globalAlpha = 0.07;
    c.scale(6, 6);
    paintWheel(c);
    c.restore();
    c.globalAlpha = 0.5;
    shards(c, () => false);
  });
  if (crop) img.setCrop(crop.x, 0, crop.w, L.height);
}

const LOG_FADE = [1, 0.8, 0.6];

/** 底部資訊的漸層底與靠螢幕邊那側的金線；side 0＝左、1＝右 */
function footerPanel(layer: Layer, r: Rect, side: 0 | 1): void {
  baked(layer, `hud-footer-${side}`, r, (c) => {
    const g = c.createLinearGradient(side * r.w, 0, (1 - side) * r.w, 0);
    g.addColorStop(0, fade(colors.panelDeep, 0.92));
    g.addColorStop(1, fade(colors.panelDeep, 0.55));
    c.fillStyle = g;
    c.fillRect(0, 0, r.w, r.h);
    c.fillStyle = colors.stainedGold;
    c.fillRect(side * (r.w - 2), 0, 2, r.h);
  });
}

export function drawFooter(layer: Layer, view: PublicView, g: PublicGameView): void {
  const { top, bottom } = L.footer;
  const w = L.card.width;
  // 事件紀錄：最近 3 筆，最新在上；紀錄淡出後不留空框
  const box = { x: L.column.leftX, y: top, w, h: bottom - top };
  const warning = view.storageWarning;
  if (warning || view.log.length > 0) {
    footerPanel(layer, box, 0);
  }
  let y = top + 18;
  // 存檔提示佔紀錄框第一行（§13.7），紀錄少顯示一筆
  if (warning) {
    const t = text(layer, box.x + 20, y, S.storageWarning[warning], {
      size: F.body,
      color: colors.dyingText,
      wrap: w - 40,
    });
    y += t.height + 4;
  }
  const recent = view.log.slice(warning ? 1 - L.logLines : -L.logLines).reverse();
  for (const [i, e] of recent.entries()) {
    const t = text(layer, box.x + 20, y, e.text, {
      size: F.body,
      color: TONE[e.tone],
      wrap: w - 40,
    });
    // 越舊越淡
    t.setAlpha(LOG_FADE[i] ?? 1);
    y += t.height + 6;
    if (y > bottom - 30) break;
  }

  // 回合資訊
  const info = turnInfo(g);
  const right = L.column.rightX + w;
  footerPanel(layer, { x: L.column.rightX, y: top, w, h: bottom - top }, 1);
  text(layer, right - 22, top + 26, info.title, {
    size: F.name,
    bold: true,
    color: colors.focusGold,
    origin: [1, 0],
  });
  text(layer, right - 22, top + 82, info.sub, {
    size: F.label,
    color: colors.parchment,
    origin: [1, 0],
    align: 'right',
    // 左下角留給齒輪
    wrap: w - 100,
  });
}

/** 換機、暫代房主、撤銷等公告（§13）：文字由伺服器給 */
export function drawNotices(layer: Layer, lines: string[]): void {
  if (lines.length === 0) return;
  const { width: w, y } = L.notice;
  const x = (L.width - w) / 2;
  const back = panel(layer, { x, y, w, h: 0 }, colors.panel);
  let bottom = y + 16;
  for (const line of lines) {
    const t = text(layer, L.width / 2, bottom, line, {
      size: F.label,
      color: colors.focusGold,
      origin: [0.5, 0],
      wrap: w - 40,
    });
    bottom += t.height + 8;
  }
  back
    .fillStyle(hex(colors.panel), 1)
    .fillRect(x, y, w, bottom + 8 - y)
    .lineStyle(3, hex(colors.stainedGold), 1)
    .strokeRect(x, y, w, bottom + 8 - y);
}

/** 暫停覆蓋層，回傳更新時長的函式；「繼續遊戲」按鈕由 menu 畫在面板下半部 */
export function drawPaused(layer: Layer, since: number | null, now: () => number): () => void {
  scrim(layer, 0.7);
  const box = L.pausePanel;
  const cx = L.width / 2;
  plaque(layer, box);
  heading(layer, cx, box.y + 84, S.paused, F.title);
  const say = (y: number, value: string) =>
    text(layer, cx, box.y + y, value, {
      size: F.body,
      color: colors.goldMuted,
      origin: [0.5, 0.5],
    });
  const clock = text(layer, cx, box.y + 176, '', {
    size: 64,
    number: true,
    color: colors.focusGold,
    origin: [0.5, 0.5],
  });
  if (since !== null) say(232, S.pausedFor);
  say(278, S.pausedNote);
  const update = () => {
    if (since === null) return;
    const seconds = Math.max(0, Math.floor((now() - since) / 1000));
    const two = (n: number) => String(n).padStart(2, '0');
    clock.setText(`${two(Math.floor(seconds / 60))}:${two(seconds % 60)}`);
  };
  update();
  return update;
}

/** 存檔恢復集結（§13.1）：各座位連線燈號；有大廳資訊時右側放 QR Code */
export function drawResume(layer: Layer, view: PublicView): void {
  const seats = view.resumeWaiting ?? [];
  const cx = view.lobby ? 560 : L.width / 2;
  const back = seats.filter((s) => s.connected).length;
  const row = 92;
  // 名單連同標題一起上下置中
  const top = (L.height - 150 - seats.length * row) / 2 - 20;
  wheel(layer, cx, L.height / 2 - 20, 860).setAlpha(0.08);
  heading(layer, cx, top, S.resumeWaiting);
  text(layer, cx, top + 56, S.resumeCount(back, seats.length), {
    size: F.label,
    color: colors.muted,
    origin: [0.5, 0.5],
  });
  seats.forEach((s, i) => seatRow(layer, s, cx - 340, top + 104 + i * row, row));
  if (!view.lobby) return;
  const [x, y] = [1120, 270];
  bracket(layer, { x, y, w: 300, h: 300 });
  drawJoinInfo(layer, view.lobby, x, y);
  text(layer, x + 24, y + 380, S.resumeHint, { size: F.label, color: colors.muted }).setLineSpacing(
    10,
  );
  graphics(layer)
    .fillStyle(hex(colors.stainedGold), 1)
    .fillRect(x, y + 380, 3, 70);
}

type ResumeSeat = NonNullable<PublicView['resumeWaiting']>[number];
function seatRow(layer: Layer, s: ResumeSeat, x: number, y: number, h: number): void {
  const w = 680;
  const mid = y + h / 2;
  const g = graphics(layer);
  g.lineStyle(1, hex(colors.goldLine), 0.6).lineBetween(x, y + h, x + w, y + h);
  g.fillStyle(hex(s.connected ? colors.panel : colors.stage), 1).fillCircle(x + 48, mid, 30);
  g.lineStyle(s.connected ? 3 : 1, hex(s.connected ? colors.stainedGold : colors.offline), 1);
  g.strokeCircle(x + 48, mid, 30);
  text(layer, x + 48, mid, String(s.seatIndex + 1), {
    size: F.number,
    number: true,
    color: s.connected ? colors.parchment : colors.muted,
    origin: [0.5, 0.5],
  });
  text(layer, x + 102, mid, s.nickname, {
    size: F.name,
    color: s.connected ? colors.parchment : colors.muted,
    origin: [0, 0.5],
  });
  const state = text(layer, x + w - 16, mid, s.connected ? S.connectedMark : S.offlineMark, {
    size: F.label,
    color: s.connected ? colors.ghost : colors.muted,
    origin: [1, 0.5],
  });
  const lamp = x + w - 16 - state.width - 22;
  if (s.connected) g.fillStyle(hex(colors.ghost), 1).fillCircle(lamp, mid, 7);
  else g.lineStyle(2, hex(colors.offline), 1).strokeCircle(lamp, mid, 7);
}

/** 還沒收到任何投影（例如伺服器尚未送大廳畫面）：標題與連線狀態 */
export function drawWaiting(layer: Layer, conn: ConnState): void {
  const status = {
    connecting: strings.connecting,
    connected: `${strings.connected}｜${strings.screenWaiting}`,
    error: strings.disconnected,
    disconnected: strings.disconnected,
  }[conn];
  text(layer, L.width / 2, L.height / 2 - 80, strings.gameTitle, {
    size: F.pin,
    color: colors.stainedGold,
    origin: [0.5, 0.5],
  });
  text(layer, L.width / 2, L.height / 2 + 80, status, {
    size: F.status,
    color: colors.parchment,
    origin: [0.5, 0.5],
  });
}

/** 瀏覽器要在這個頁面操作過才肯出聲。放在正下方，不蓋到棋盤上排的格子名稱 */
export function drawUnlockHint(layer: Layer): void {
  const y = L.height - L.safe - 24;
  const t = text(layer, L.width / 2, y, S.unlockAudio, {
    size: F.label,
    color: colors.parchment,
    origin: [0.5, 0.5],
  });
  const w = t.width + 112;
  const x = (L.width - w) / 2;
  tag(layer, { x, y: y - 24, w, h: 48 });
  layer.bringToTop(t);
  for (const px of [x + 34, x + w - 34])
    pips(layer, { x: px, y, gap: 0, size: 5, count: 1 }, () => true);
}
