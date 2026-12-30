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

const TONE: Record<LogEntry['tone'], string> = {
  INFO: colors.parchment,
  GOOD: colors.ghost,
  BAD: colors.dyingText,
};

export function drawFooter(layer: Layer, view: PublicView, g: PublicGameView): void {
  const { top, bottom } = L.footer;
  const w = L.card.width;
  // 事件紀錄：最近 3 筆，最新在上
  const box = { x: L.column.leftX, y: top, w, h: bottom - top };
  panel(layer, box, colors.panel);
  graphics(layer).fillStyle(hex(colors.stainedGold), 1).fillRect(box.x, box.y, 3, box.h);
  let y = top + 14;
  // 存檔提示佔紀錄框第一行（§13.7），紀錄少顯示一筆
  const warning = view.storageWarning;
  if (warning) {
    const t = text(layer, box.x + 20, y, S.storageWarning[warning], {
      size: F.body,
      color: colors.dyingText,
      wrap: w - 40,
    });
    y += t.height + 4;
  }
  for (const e of view.log.slice(warning ? 1 - L.logLines : -L.logLines).reverse()) {
    const t = text(layer, box.x + 20, y, e.text, {
      size: F.body,
      color: TONE[e.tone],
      wrap: w - 40,
    });
    y += t.height + 4;
    if (y > bottom - 30) break;
  }

  // 回合資訊
  const info = turnInfo(g);
  const right = L.column.rightX + w;
  panel(layer, { x: L.column.rightX, y: top, w, h: bottom - top }, colors.panel);
  text(layer, right - 20, top + 20, info.title, {
    size: F.title,
    bold: true,
    color: colors.focusGold,
    origin: [1, 0],
  });
  text(layer, right - 20, top + 84, info.sub, {
    size: F.label,
    color: colors.parchment,
    origin: [1, 0],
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

export function drawPaused(layer: Layer): void {
  graphics(layer).fillStyle(hex(colors.stage), 0.7).fillRect(0, 0, L.width, L.height);
  text(layer, L.width / 2, L.height / 2, S.paused, {
    size: F.pin,
    color: colors.parchment,
    origin: [0.5, 0.5],
  });
}

/** 存檔恢復集結（§13.1）：各座位連線燈號 */
export function drawResume(layer: Layer, view: PublicView): void {
  // 有大廳資訊時右側放 QR Code，名單移到左側
  const cx = view.lobby ? 560 : L.width / 2;
  text(layer, cx, 160, S.resumeWaiting, {
    size: F.title,
    color: colors.stainedGold,
    origin: [0.5, 0],
  });
  (view.resumeWaiting ?? []).forEach((s, i) => {
    const y = 280 + i * 100;
    graphics(layer)
      .fillStyle(hex(s.connected ? colors.online : colors.offline), 1)
      .fillCircle(cx - 260, y + 22, 14);
    text(layer, cx - 220, y, `${S.seatNo(s.seatIndex + 1)}  ${s.nickname}`, {
      size: F.name,
    });
    text(layer, cx + 260, y + 6, s.connected ? S.connectedMark : S.offlineMark, {
      size: F.label,
      color: s.connected ? colors.online : colors.offline,
      origin: [1, 0],
    });
  });
  if (view.lobby) drawJoinInfo(layer, view.lobby, 1120);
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

/** 瀏覽器要在這個頁面操作過才肯出聲 */
export function drawUnlockHint(layer: Layer): void {
  text(layer, L.width / 2, L.safe + 8, S.unlockAudio, {
    size: F.label,
    color: colors.focusGold,
    origin: [0.5, 0],
  });
}
