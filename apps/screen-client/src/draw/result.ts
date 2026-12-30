/** 結算畫面（§11.3、§13.12）：勝利方式、排名與分數、本局紀錄。數值全部照伺服器給的顯示 */
import type { GameResult, PublicGameView, PublicView } from '@tavern/protocol';
import {
  avatarArt,
  colors,
  screenFontSize as F,
  screenLayout as L,
  screenStrings as S,
} from '@tavern/ui-tokens';
import { avatar, roleColor } from './icons.ts';
import { graphics, hex, text, type Layer } from './kit.ts';
import { backdrop, baked, fade, gold, heading } from './ornament.ts';

type Theme = PublicView['houseRules']['penaltyTheme'];

const TABLE = { x: 96, right: 1226, head: 354, top: 379, row: 77, winRow: 97 };
/** 表格各欄的 x：名次、玩家靠左，數值靠右 */
const COL = [96, 190, 645, 795, 945, 1095, 1225];
const RECORD = { x: 1320, right: 1820, title: 347, top: 377, row: 57 };

export function drawResult(layer: Layer, g: PublicGameView, theme: Theme, saved: boolean): void {
  const r = g.result;
  if (!r) return;
  backdrop(layer);
  drawWinner(layer, g, r);
  drawScores(layer, g, r);
  drawRecord(layer, g, r, theme, saved);
}

const nickname = (g: PublicGameView, id: string) =>
  g.players.find((p) => p.id === id)?.nickname ?? '';

/** 角色頭像；贏家用金框 */
function face(layer: Layer, g: PublicGameView, id: string, x: number, y: number, win: boolean) {
  const roleId = g.players.find((p) => p.id === id)?.roleId ?? null;
  const role = roleColor(roleId);
  return (size: number) =>
    avatar(layer, roleId ? avatarArt(roleId) : null, {
      x: x + size / 2,
      y,
      size,
      ring: win ? colors.focusGold : role.fill,
      fill: role.fill,
    });
}

function drawWinner(layer: Layer, g: PublicGameView, r: GameResult): void {
  const cx = L.width / 2;
  text(layer, cx + 5, 86, `${S.gameOver}・${S.victory[r.victoryType]}`, {
    size: F.label,
    color: colors.goldMuted,
    origin: [0.5, 0.5],
  }).setLetterSpacing(10);
  const names = r.winnerIds.map((id) => nickname(g, id)).join('、');
  const name = text(layer, 0, 162, names || S.noWinner, {
    size: 84,
    bold: true,
    color: colors.focusGold,
    origin: [0, 0.5],
  }).setLetterSpacing(8);
  name.setFill(gold(name.context, 0, 0, name.width, name.height));
  // 名字太長（多位贏家）時縮小，不超出畫面
  name.setScale(Math.min(1, 1000 / name.width));

  const faces = r.winnerIds.length * 130;
  const first = r.scoreboard.find((s) => s.playerId === r.winnerIds[0]);
  const title = first && text(layer, 0, 244, S.tycoon, { size: 26, color: colors.muted });
  title?.setOrigin(0, 0.5);
  const total =
    first &&
    text(layer, 0, 244, String(first.total), {
      size: F.number,
      number: true,
      bold: true,
      color: colors.focusGold,
      origin: [0, 0.5],
    });
  const sub = title && total ? title.width + 10 + total.width : 0;
  const left = cx - (faces + Math.max(name.displayWidth, sub)) / 2;
  r.winnerIds.forEach((id, i) => face(layer, g, id, left + i * 130, 186, true)(110));
  const x = faces ? left + faces + 10 : left;
  name.setX(x);
  title?.setX(x);
  total?.setX(x + (title?.width ?? 0) + 10);
}

function drawScores(layer: Layer, g: PublicGameView, r: GameResult): void {
  const line = (y: number) =>
    graphics(layer)
      .lineStyle(1, hex(colors.goldLine), 0.45)
      .lineBetween(TABLE.x, y, TABLE.right, y);
  const cell = (
    i: number,
    y: number,
    value: string,
    color: string,
    o: { size?: number; number?: boolean; stat?: boolean; bold?: boolean } = {},
  ) =>
    text(layer, COL[i] ?? 0, y, value, {
      size: F.number,
      number: true,
      ...o,
      color,
      // 名次與玩家以外都是靠右的數字
      origin: [i < 2 ? 0 : 1, 0.5],
    });
  S.scoreColumns.forEach((label, i) =>
    cell(i, TABLE.head, label, colors.goldMuted, { size: F.body, number: false }),
  );
  line(TABLE.top);
  let top = TABLE.top;
  r.scoreboard.forEach((s, n) => {
    const win = r.winnerIds.includes(s.playerId);
    const h = win ? TABLE.winRow : TABLE.row;
    const y = top + h / 2;
    if (win)
      baked(layer, 'hud-win-row', { x: TABLE.x, y: top, w: TABLE.right - TABLE.x, h }, (c) => {
        const g = c.createLinearGradient(0, 0, TABLE.right - TABLE.x, 0);
        g.addColorStop(0, fade(colors.focusGold, 0.18));
        g.addColorStop(1, fade(colors.focusGold, 0));
        c.fillStyle = g;
        c.fillRect(0, 0, TABLE.right - TABLE.x, h);
      });
    top += h;
    line(top);
    const ink = s.isGhost ? colors.offline : win ? colors.focusGold : colors.parchment;
    const size = win ? 64 : 52;
    const img = face(layer, g, s.playerId, 186, y, win)(size);
    if (s.isGhost) img.setAlpha(0.45);
    cell(0, y, s.isGhost ? '—' : String(s.rank), ink, { size: win ? F.title : 30 });
    const name = text(layer, 186 + size + 16, y, s.nickname, {
      size: win ? F.name : F.number,
      bold: win,
      color: ink,
      origin: [0, 0.5],
    });
    if (s.isGhost)
      return void cell(6, y, S.ghostNoScore, colors.offline, { size: F.body, number: false });
    const rival = r.scoreboard[n + 1];
    if (rival && !rival.isGhost && rival.total === s.total && s.drunk < rival.drunk)
      text(layer, name.x + name.width + 14, y, S.tieDrunk, {
        size: F.body,
        color: colors.goldMuted,
        origin: [0, 0.5],
      });
    cell(2, y, String(s.crystals), colors.crystal);
    cell(3, y, String(s.tavernValue), colors.parchment);
    cell(4, y, String(s.relicValue), s.relicValue ? colors.focusGold : colors.offline);
    // 大字的贏家總分算三大數值（文字高度檢查用）
    cell(5, y, String(s.total), ink, { size: win ? F.stat : 32, stat: win, bold: true });
    cell(6, y, String(s.drunk), colors.drunk);
  });
}

/** 本局紀錄六項，順序固定 */
function recordValues(g: PublicGameView, r: GameResult, theme: Theme): string[] {
  const s = r.stats;
  const drinks = S.drinkTotal[theme];
  const top = (
    best: { playerIds: string[]; value: number },
    say: (n: number) => string,
    none: string,
  ) => {
    if (best.value === 0) return none;
    const names = best.playerIds.map((id) => nickname(g, id)).join('、');
    return S.top(names, best.playerIds.length > 1, say(best.value));
  };
  return [
    s.durationText,
    s.turnText,
    S.duels(s.duelCount),
    drinks(s.totalDrinks),
    top(s.topDrinkers, drinks, S.nobodyDrank),
    top(s.topBlackouts, S.times, S.nobodyBlackout),
  ];
}

/** 結語朗讀者（設計文件的演出）：分數勝利找分數最低的非亡魂，同分取座位號小者 */
function closing(g: PublicGameView, r: GameResult): string {
  const winner = r.winnerIds[0];
  if (r.victoryType === 'RELIC_ESCORT' || r.victoryType === 'ELIMINATION')
    return winner ? S.readWish(nickname(g, winner)) : '';
  if (r.victoryType !== 'HIGHEST_SCORE') return '';
  const seat = (id: string) => g.players.find((p) => p.id === id)?.seatIndex ?? 0;
  const [lowest] = r.scoreboard
    .filter((s) => !s.isGhost)
    .sort((a, b) => a.total - b.total || seat(a.playerId) - seat(b.playerId));
  return lowest ? S.readEnding(lowest.nickname) : '';
}

function drawRecord(
  layer: Layer,
  g: PublicGameView,
  r: GameResult,
  theme: Theme,
  saved: boolean,
): void {
  heading(layer, (RECORD.x + RECORD.right) / 2, RECORD.title, S.recordTitle, F.label);
  const values = recordValues(g, r, theme);
  values.forEach((value, i) => {
    const bottom = RECORD.top + (i + 1) * RECORD.row;
    const y = bottom - RECORD.row / 2;
    text(layer, RECORD.x, y, S.recordLabels[i] ?? '', {
      size: F.body,
      color: colors.goldMuted,
      origin: [0, 0.5],
    });
    text(layer, RECORD.right, y, value, {
      size: F.label,
      color: colors.parchment,
      origin: [1, 0.5],
    });
    graphics(layer)
      .lineStyle(1, hex(colors.goldLine), 0.45)
      .lineBetween(RECORD.x, bottom, RECORD.right, bottom);
  });
  let y = RECORD.top + values.length * RECORD.row + 28;
  for (const note of [
    closing(g, r),
    saved ? S.recordsSaved : '',
    r.stats.partial ? S.recordPartial : '',
  ]) {
    if (!note) continue;
    text(layer, RECORD.x, y, note, { size: F.body, color: colors.goldMuted });
    y += 36;
  }
}
