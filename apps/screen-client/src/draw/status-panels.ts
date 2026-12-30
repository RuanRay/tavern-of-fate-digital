/** 伺服器公開狀態的面板（docs/UI示意 Events 3、States 3）：賭場跟注、中途加入申請 */
import type { CasinoPublic, CasinoStatus, PublicGameView, PublicView } from '@tavern/protocol';
import {
  colors,
  screenFontSize as F,
  screenLayout as L,
  screenStrings as S,
} from '@tavern/ui-tokens';
import { graphics, hex, panel, text, type Layer } from './kit.ts';
import { heading, plaque, scrim } from './ornament.ts';
import { center, face } from './panels.ts';

const INK: Record<CasinoStatus, string> = {
  JOINED: colors.focusGold,
  ASKING: colors.parchment,
  DECLINED: colors.goldMuted,
  WAITING: colors.goldMuted,
  CANNOT: colors.offline,
  GHOST: colors.offline,
};

/** 賭場開局後逐一詢問跟注；回傳更新倒數的函式 */
export function drawCasino(
  layer: Layer,
  g: PublicGameView,
  casino: CasinoPublic,
  now: () => number,
): () => void {
  const find = (id: string) => g.players.find((p) => p.id === id);
  const host = find(casino.hostId);
  const deadline = g.waiting.kind === 'DECISION' ? g.waiting.deadline : undefined;
  scrim(layer, 0.45);
  const r = center(900, 540);
  const cx = r.x + r.w / 2;
  plaque(layer, r);
  heading(layer, cx, r.y + 72, S.casinoTitle, F.name);

  const ask = text(layer, 0, r.y + 150, S.casinoAsk(host?.nickname ?? '', casino.bet), {
    size: 32,
    color: colors.parchment,
    origin: [0, 0.5],
  });
  const left = cx - (ask.width + 96) / 2;
  if (host) face(layer, host, left + 40, r.y + 150, 80, colors.focusGold);
  ask.setX(left + 96);
  text(layer, cx, r.y + 214, S.casinoRule, {
    size: F.body,
    color: colors.goldMuted,
    origin: [0.5, 0.5],
  });

  const gap = Math.min(180, (r.w - 100) / casino.others.length);
  casino.others.forEach(({ playerId, status }, i) => {
    const p = find(playerId);
    if (!p) return;
    const x = cx + (i - (casino.others.length - 1) / 2) * gap;
    const out = status === 'GHOST' || status === 'CANNOT';
    face(layer, p, x, r.y + 300, 80).setAlpha(out ? 0.45 : 1);
    const say = (y: number, value: string, size: number, color: string) =>
      text(layer, x, y, value, { size, color, origin: [0.5, 0.5] });
    say(r.y + 366, p.nickname, F.label, out ? colors.offline : colors.parchment);
    say(r.y + 400, S.casinoStatus[status], F.body, INK[status]);
  });

  if (!deadline) return () => undefined;
  const full = r.w - 260;
  const y = r.y + 456;
  const bar = graphics(layer);
  const secs = text(layer, r.x + 100 + full + 60, y + 3, '', {
    size: F.label,
    color: colors.focusGold,
    origin: [0.5, 0.5],
  });
  const update = () => {
    const ms = Math.min(deadline.totalMs, Math.max(0, deadline.endsAt - now()));
    bar
      .clear()
      .fillStyle(hex(colors.goldLine), 0.5)
      .fillRect(r.x + 100, y, full, 6);
    bar.fillStyle(hex(colors.stainedGold), 1);
    bar.fillRect(r.x + 100, y, (full * ms) / deadline.totalMs, 6);
    secs.setText(S.seconds(Math.ceil(ms / 1000)));
  };
  update();
  return update;
}

/** 右上角的中途加入申請：不打斷進行中的結算。只顯示最早的一筆與總數 */
export function drawJoinRequest(layer: Layer, requests: PublicView['joinRequests']): void {
  const first = requests?.[0];
  if (!first) return;
  const r = { x: L.column.rightX, y: 62, w: L.card.width, h: 120 };
  // 框太小，放不下大面板的角花
  panel(layer, r, colors.panelDeep, colors.stainedGold);
  const say = (y: number, value: string, size: number, color: string) => {
    const t = text(layer, r.x + r.w / 2, r.y + y, value, { size, color, origin: [0.5, 0.5] });
    t.setScale(Math.min(1, (r.w - 48) / t.width));
  };
  const more = requests.length > 1 ? S.joinMore(requests.length) : '';
  say(28, S.joinTitle + more, F.body, colors.stainedGold);
  say(60, S.joinWants(first.nickname), F.number, colors.parchment);
  say(93, S.joinNote, F.body, colors.goldMuted);
}
