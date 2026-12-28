/** 結算畫面（§11.3、§13.12）：勝利方式、排名與分數、本局紀錄。數值全部照伺服器給的顯示 */
import type { GameResult, PublicGameView, PublicView } from '@tavern/protocol';
import {
  colors,
  screenFontSize as F,
  screenLayout as L,
  screenStrings as S,
} from '@tavern/ui-tokens';
import { graphics, hex, text, type Layer } from './kit.ts';

type Theme = PublicView['houseRules']['penaltyTheme'];

const TABLE = { x: 96, right: 1226, head: 345, top: 384, row: 76 };
/** 表格各欄的 x：名次、玩家靠左，數值靠右 */
const COL = [96, 190, 645, 795, 945, 1095, 1225];
const RECORD = { x: 1320, right: 1820, top: 390, row: 57 };

export function drawResult(layer: Layer, g: PublicGameView, theme: Theme): void {
  const r = g.result;
  if (!r) return;
  drawWinner(layer, g, r);
  drawScores(layer, r);
  drawRecord(layer, g, r, theme);
}

const nickname = (g: PublicGameView, id: string) =>
  g.players.find((p) => p.id === id)?.nickname ?? '';

function drawWinner(layer: Layer, g: PublicGameView, r: GameResult): void {
  const center = { origin: [0.5, 0] as [number, number] };
  const cx = L.width / 2;
  text(layer, cx, 70, `${S.gameOver}・${S.victory[r.victoryType]}`, {
    ...center,
    size: F.label,
    color: colors.stainedGold,
  });
  const names = r.winnerIds.map((id) => nickname(g, id)).join('、');
  text(layer, cx, 112, names || S.noWinner, {
    ...center,
    size: F.pin,
    bold: true,
    color: colors.focusGold,
  });
  const first = r.scoreboard.find((s) => s.playerId === r.winnerIds[0]);
  if (first)
    text(layer, cx, 268, S.totalScore(first.total), {
      ...center,
      size: F.name,
      color: colors.parchment,
    });
}

function drawScores(layer: Layer, r: GameResult): void {
  const line = (y: number) =>
    graphics(layer).lineStyle(1, hex(colors.bronze), 0.6).lineBetween(TABLE.x, y, TABLE.right, y);
  const cell = (i: number, y: number, value: string, color: string, size: number = F.number) =>
    text(layer, COL[i] ?? 0, y, value, {
      size,
      color,
      // 大字的贏家總分算三大數值（文字高度檢查用）
      stat: size === F.stat,
      // 名次與玩家以外都是靠右的數字
      origin: [i < 2 ? 0 : 1, 0.5],
    });
  S.scoreColumns.forEach((label, i) => cell(i, TABLE.head, label, colors.stainedGold, F.body));
  line(TABLE.head + 24);
  r.scoreboard.forEach((s, n) => {
    const y = TABLE.top + n * TABLE.row + 20;
    const win = r.winnerIds.includes(s.playerId);
    const ink = s.isGhost ? colors.ghost : win ? colors.focusGold : colors.parchment;
    cell(0, y, s.isGhost ? '—' : String(s.rank), ink, F.name);
    cell(1, y, s.nickname, ink, F.name);
    if (s.isGhost) cell(5, y, S.ghostNoScore, colors.ghost, F.label);
    else {
      cell(2, y, String(s.crystals), colors.crystal);
      cell(3, y, String(s.tavernValue), colors.parchment);
      cell(4, y, String(s.relicValue), colors.parchment);
      cell(5, y, String(s.total), ink, win ? F.stat : F.name);
      cell(6, y, String(s.drunk), colors.drunk);
    }
    line(y + TABLE.row / 2);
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

function drawRecord(layer: Layer, g: PublicGameView, r: GameResult, theme: Theme): void {
  const mid = (RECORD.x + RECORD.right) / 2;
  text(layer, mid, TABLE.head, S.recordTitle, {
    size: F.label,
    color: colors.focusGold,
    origin: [0.5, 0.5],
  });
  const values = recordValues(g, r, theme);
  values.forEach((value, i) => {
    const y = RECORD.top + i * RECORD.row + 14;
    text(layer, RECORD.x, y, S.recordLabels[i] ?? '', {
      size: F.label,
      color: colors.stainedGold,
      origin: [0, 0.5],
    });
    text(layer, RECORD.right, y, value, {
      size: F.label,
      color: colors.parchment,
      origin: [1, 0.5],
    });
    graphics(layer)
      .lineStyle(1, hex(colors.bronze), 0.6)
      .lineBetween(RECORD.x, y + 28, RECORD.right, y + 28);
  });
  let y = RECORD.top + values.length * RECORD.row + 16;
  for (const note of [closing(g, r), r.stats.partial ? S.recordPartial : '']) {
    if (!note) continue;
    text(layer, RECORD.x, y, note, { size: F.body, color: colors.stainedGold });
    y += 36;
  }
}
