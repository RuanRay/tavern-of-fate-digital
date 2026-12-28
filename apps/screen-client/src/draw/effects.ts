/** 把一個演出畫在疊加層上：中央橫幅、玩家卡上的數值、沿路走的棋子 */
import type { PublicGameView } from '@tavern/protocol';
import { colors, screenFontSize as F, screenStrings as S } from '@tavern/ui-tokens';
import type { Effect, Tone } from '../effects.ts';
import { cardRects, innerCourt, tileRect } from '../layout.ts';
import { cardModels } from '../present.ts';
import { graphics, hex, panel, text, type Layer } from './kit.ts';

const TONE: Record<Tone, string> = {
  INFO: colors.stainedGold,
  GOOD: colors.reviving,
  BAD: colors.dying,
};
const PAD = 32;

/** 置中的框：先排文字量高度，再墊底板 */
function box(
  layer: Layer,
  cx: number,
  cy: number,
  w: number,
  tone: Tone,
  lines: [string, number][],
) {
  const items = lines.map(([line, size]) =>
    text(layer, cx, 0, line, {
      size,
      color: colors.parchment,
      wrap: w - PAD * 2,
      align: 'center',
      origin: [0.5, 0],
    }),
  );
  const height = items.reduce((sum, t) => sum + t.height, PAD * 2);
  let y = cy - height / 2 + PAD;
  const back = panel(
    layer,
    { x: cx - w / 2, y: y - PAD, w, h: height },
    colors.panel,
    TONE[tone],
    4,
  );
  layer.sendToBack(back);
  for (const t of items) {
    t.setY(y);
    y += t.height;
  }
}

const court = { x: innerCourt.x + innerCourt.w / 2, y: innerCourt.y + innerCourt.h / 2 };

/** 可以整張縮放、移動的牌：子物件座標以牌中心為原點 */
function cardAt(layer: Layer, x: number, y: number) {
  const card = layer.scene.add.container(x, y);
  layer.add(card);
  return card;
}

/** 牌背：命運之輪（佔位圖案） */
function cardBack(card: Layer, w: number, h: number) {
  panel(card, { x: -w / 2, y: -h / 2, w, h }, colors.panel, colors.stainedGold, 4);
  const g = graphics(card).lineStyle(3, hex(colors.stainedGold), 1);
  const r = w / 3;
  g.strokeCircle(0, 0, r).strokeCircle(0, 0, r / 3);
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI / 4) * i;
    g.lineBetween(0, 0, Math.cos(a) * r, Math.sin(a) * r);
  }
}

function cardFace(card: Layer, title: string, sub: string) {
  const w = 420;
  const h = 560;
  panel(card, { x: -w / 2, y: -h / 2, w, h }, colors.parchment, colors.stainedGold, 6);
  const center = { color: colors.ink, wrap: w - PAD * 2, align: 'center' as const };
  const head = text(card, 0, -h / 2 + PAD, title, {
    ...center,
    size: F.title,
    bold: true,
    origin: [0.5, 0],
  });
  const body = text(card, 0, 0, sub, { ...center, size: F.number, origin: [0.5, 0] });
  // 兩段字在牌面上垂直置中
  head.setY(-(head.height + PAD + body.height) / 2);
  body.setY(head.y + head.height + PAD);
}

function playerCard(game: PublicGameView, playerId: string) {
  const models = cardModels(game);
  const index = models.findIndex((m) => m.id === playerId);
  return { r: cardRects(models.length)[index], seatNo: models[index]?.seatNo };
}

/** 有人在偷看（§12.3）：中央一張蓋著的牌，只寫是誰 */
export function drawPeeking(layer: Layer, name: string): void {
  // 自成一組：box 會把底板送到所在容器最底層，直接放主畫面會被棋盤蓋住
  const group = cardAt(layer, 0, 0);
  cardBack(cardAt(group, court.x, court.y), 140, 200);
  box(group, court.x, court.y + 170, 520, 'INFO', [[S.peeking(name), F.name]]);
}

/** 私人牌飛到哪裡（玩家卡中央） */
export function flyTarget(game: PublicGameView, playerId: string) {
  const { r } = playerCard(game, playerId);
  return r ? { x: r.x + r.w / 2, y: r.y + r.h / 2 } : court;
}

/**
 * 畫出一步：walk 一次一格；flip 0＝牌背、1＝牌面；fly 0＝中央牌背、1＝玩家卡上的提示。
 * 需要動起來的牌回傳給場景做動畫。
 */
export function drawEffect(
  layer: Layer,
  effect: Effect,
  game: PublicGameView,
  step = 0,
): Phaser.GameObjects.Container | undefined {
  if (effect.type === 'none') return;
  if (effect.type === 'flip') {
    const card = cardAt(layer, court.x, court.y);
    if (step === 0) cardBack(card, 240, 340);
    else cardFace(card, effect.title, effect.sub);
    return card;
  }
  if (effect.type === 'fly') {
    if (step === 0) {
      box(layer, court.x, court.y + 170, 320, 'INFO', [[effect.sub, F.number]]);
      const card = cardAt(layer, court.x, court.y);
      cardBack(card, 140, 200);
      return card;
    }
    const { r } = playerCard(game, effect.playerId);
    if (r) box(layer, r.x + r.w / 2, r.y + r.h / 2, r.w, 'INFO', [[effect.label, F.title]]);
    return;
  }
  if (effect.type === 'banner') {
    const lines: [string, number][] = [[effect.title, F.status]];
    if (effect.sub) lines.push([effect.sub, F.number]);
    box(layer, court.x, court.y, innerCourt.w - PAD, effect.tone, lines);
    return;
  }
  const { r: seat, seatNo } = playerCard(game, effect.playerId);
  if (effect.type === 'float') {
    const r = seat;
    if (r) box(layer, r.x + r.w / 2, r.y + r.h / 2, r.w, effect.tone, [[effect.text, F.title]]);
    return;
  }
  const tileId = effect.path[step];
  if (tileId === undefined) return;
  const r = tileRect(tileId);
  const [cx, cy] = [r.x + r.w / 2, r.y + r.h / 2];
  const g = graphics(layer);
  g.fillStyle(hex(colors.panel), 1).fillCircle(cx, cy, 34);
  g.lineStyle(5, hex(colors.focusGold), 1).strokeCircle(cx, cy, 34);
  text(layer, cx, cy, String(seatNo ?? ''), {
    size: F.title,
    number: true,
    origin: [0.5, 0.5],
  });
}
