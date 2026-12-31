/** 把一個演出畫在疊加層上：中央橫幅、玩家卡上的數值、沿路走的棋子 */
import type { PublicGameView } from '@tavern/protocol';
import { ART_BACK, colors, screenFontSize as F, screenStrings as S } from '@tavern/ui-tokens';
import type { Effect, Tone } from '../effects.ts';
import { cardRects, innerCourt, tileCenter } from '../layout.ts';
import { cardModels } from '../present.ts';
import { panel, picture, text, type Layer } from './kit.ts';
import { baked } from './ornament.ts';
import { drawBanner } from './panels.ts';
import { drawToken } from './token.ts';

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

/** 牌背。圖還沒載入時畫命運之輪的簡圖 */
function cardBack(card: Layer, w: number, h: number, path: string = ART_BACK.tarot) {
  const r = { x: -w / 2, y: -h / 2, w, h };
  panel(card, r, colors.panel, colors.stainedGold, 4);
  if (picture(card, path, r)) return;
  const radius = w / 3;
  baked(card, `card-back-${w}x${h}`, r, (c) => {
    c.translate(w / 2, h / 2);
    c.beginPath();
    for (const size of [radius, radius / 3]) {
      c.moveTo(size, 0);
      c.arc(0, 0, size, 0, Math.PI * 2);
    }
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI / 4) * i;
      c.moveTo(0, 0);
      c.lineTo(Math.cos(a) * radius, Math.sin(a) * radius);
    }
    c.strokeStyle = colors.stainedGold;
    c.lineWidth = 3;
    c.stroke();
  });
}

/** 牌面：牌名、牌圖（逆位倒過來）、效果。沒有圖檔時只排文字，置中 */
function cardFace(card: Layer, effect: Effect & { type: 'flip' }) {
  const art = card.scene.textures.exists(effect.art);
  const [w, h, artH] = art ? [460, 760, 420] : [420, 560, 0];
  panel(card, { x: -w / 2, y: -h / 2, w, h }, colors.parchment, colors.stainedGold, 6);
  const center = { color: colors.ink, wrap: w - PAD * 2, align: 'center' as const };
  const head = text(card, 0, -h / 2 + PAD / 2, effect.title, {
    ...center,
    size: F.title,
    bold: true,
    origin: [0.5, 0],
  });
  const body = text(card, 0, 0, effect.sub, { ...center, size: F.number, origin: [0.5, 0] });
  if (!art) {
    head.setY(-(head.height + PAD + body.height) / 2);
    body.setY(head.y + head.height + PAD);
    return;
  }
  const top = head.y + head.height + PAD / 2;
  picture(card, effect.art, { x: -w / 2, y: top, w, h: artH })?.setAngle(effect.reversed ? 180 : 0);
  body.setY(top + artH + PAD / 2);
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
 * 畫出一步：flip 0＝牌背、1＝牌面；fly 0＝中央牌背、1＝玩家卡上的提示。
 * 需要動起來的牌回傳給場景做動畫。
 */
export function drawEffect(
  layer: Layer,
  effect: Effect,
  game: PublicGameView,
  step = 0,
): Phaser.GameObjects.Container | undefined {
  // 走路畫在棋盤層，見 drawWalker
  if (effect.type === 'none' || effect.type === 'walk') return;
  if (effect.type === 'flip') {
    const card = cardAt(layer, court.x, court.y);
    if (step === 0) cardBack(card, 240, 340);
    else cardFace(card, effect);
    return card;
  }
  if (effect.type === 'fly') {
    if (step === 0) {
      box(layer, court.x, court.y + 170, 320, 'INFO', [[effect.sub, F.number]]);
      const card = cardAt(layer, court.x, court.y);
      cardBack(card, 140, 200, effect.back);
      return card;
    }
    const { r } = playerCard(game, effect.playerId);
    if (r) box(layer, r.x + r.w / 2, r.y + r.h / 2, r.w, 'INFO', [[effect.label, F.title]]);
    return;
  }
  if (effect.type === 'banner') return void drawBanner(layer, effect, game);
  if (effect.drink !== undefined)
    return void drawBanner(
      layer,
      {
        type: 'banner',
        title: S.drinkTitle,
        headline: effect.text,
        sub: effect.note ?? '',
        tone: 'BAD',
        ms: effect.ms,
        who: effect.playerId,
        gem: effect.drink,
      },
      game,
    );
  const { r } = playerCard(game, effect.playerId);
  if (r) box(layer, r.x + r.w / 2, r.y + r.h / 2, r.w, effect.tone, [[effect.text, F.title]]);
}

/** 走動中的棋子，中心在容器原點，方便移動與跟拍 */
export function drawWalker(
  layer: Layer,
  game: PublicGameView,
  playerId: string,
  tileId: number,
): Phaser.GameObjects.Container {
  const { x, y } = tileCenter(tileId);
  const token = cardAt(layer, x, y);
  const player = game.players.find((p) => p.id === playerId);
  if (player) drawToken(token, player, { x: 0, y: 0, size: 68, active: true });
  return token;
}
