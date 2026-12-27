/** 把一個演出畫在疊加層上：中央橫幅、玩家卡上的數值、沿路走的棋子 */
import type { PublicGameView } from '@tavern/protocol';
import { colors, screenFontSize as F } from '@tavern/ui-tokens';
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

/** walk 一次畫一格（step＝路徑上的第幾格） */
export function drawEffect(layer: Layer, effect: Effect, game: PublicGameView, step = 0): void {
  if (effect.type === 'banner') {
    const lines: [string, number][] = [[effect.title, F.status]];
    if (effect.sub) lines.push([effect.sub, F.number]);
    const cx = innerCourt.x + innerCourt.w / 2;
    box(layer, cx, innerCourt.y + innerCourt.h / 2, innerCourt.w - PAD, effect.tone, lines);
    return;
  }
  const models = cardModels(game);
  const index = models.findIndex((m) => m.id === effect.playerId);
  if (effect.type === 'float') {
    const r = cardRects(models.length)[index];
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
  text(layer, cx, cy, String(models[index]?.seatNo ?? ''), {
    size: F.title,
    number: true,
    origin: [0.5, 0.5],
  });
}
