/** 首頁的「戰績與玩家」：每位玩家的局數、勝場與上次遊玩。數字全由伺服器給。 */
import type { ServerToClientEvents } from '@tavern/protocol';
import {
  colors,
  screenFontSize as F,
  screenLayout as L,
  screenStrings as S,
} from '@tavern/ui-tokens';
import { button } from './button.ts';
import { graphics, hex, text, type Layer } from './kit.ts';
import { modal } from './settings.ts';

const M = S.menu;
const BOX = { x: 420, y: 110, w: 1080, h: 860 };
const PAD = 72;
const ROW = 60;
const PER_PAGE = 8;

export type RecordRow = Parameters<ServerToClientEvents['S2C_RECORD_BOARD']>[0]['players'][number];

export interface RecordsPanel {
  /** null：伺服器還沒回覆 */
  players: RecordRow[] | null;
  page: number;
  turn: (page: number) => void;
  close: () => void;
}

export function drawRecordsPanel(layer: Layer, p: RecordsPanel): void {
  modal(layer, BOX, M.records);
  const left = BOX.x + PAD;
  const right = BOX.x + BOX.w - PAD;
  const top = BOX.y + 136;
  const cols = [left, left + 540, left + 680, right] as const;
  const line = (y: number, cells: readonly string[], head: boolean) =>
    cells.forEach((s, i) =>
      text(layer, cols[i] ?? left, y, s, {
        size: head ? F.label : F.number,
        color: head ? colors.stainedGold : colors.parchment,
        origin: [i === 0 ? 0 : 1, 0.5],
      }),
    );
  const all = p.players ?? [];
  if (all.length === 0)
    text(layer, L.width / 2, BOX.y + BOX.h / 2, p.players ? M.noRecords : M.loading, {
      size: F.number,
      color: colors.muted,
      origin: [0.5, 0.5],
    });
  else line(top + 20, M.recordHead, true);
  const pages = Math.ceil(all.length / PER_PAGE);
  const rules = graphics(layer).lineStyle(1, hex(colors.goldLine), 0.45);
  all.slice(p.page * PER_PAGE, (p.page + 1) * PER_PAGE).forEach((r, i) => {
    const y = top + 48 + i * ROW;
    rules.lineBetween(left, y, right, y);
    // sv-SE 的日期就是 2026-12-14 這種寫法
    const day = new Date(r.lastSeenAt).toLocaleDateString('sv-SE');
    line(y + ROW / 2, [r.nickname, String(r.games), String(r.wins), day], false);
  });
  const y = BOX.y + BOX.h - 120;
  if (pages > 1) {
    const next = { x: right - 240, y: y + 8, w: 240, h: 56 };
    button(layer, next, M.nextPage(p.page + 1, pages), () => p.turn((p.page + 1) % pages));
  }
  const close = { x: L.width / 2 - 150, y, w: 300, h: 72 };
  button(layer, close, M.close, p.close, { kind: 'gem', size: F.number });
}
