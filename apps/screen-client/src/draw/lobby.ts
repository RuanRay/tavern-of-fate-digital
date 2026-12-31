/** 大廳（§11.2）：QR Code、加入網址、房間 PIN、座位、房規摘要、存檔恢復橫幅。 */
import qrcode from 'qrcode-generator';
import { ROLE_BY_ID } from '@tavern/catalog';
import type { LobbySeat, PublicView } from '@tavern/protocol';
import {
  avatarArt,
  colors,
  screenFontSize as F,
  screenLayout as L,
  screenStrings as S,
} from '@tavern/ui-tokens';
import { avatar, roleColor } from './icons.ts';
import { graphics, hex, panel, text, type Layer } from './kit.ts';
import { baked, dot } from './ornament.ts';

const MAX_SEATS = 6;

export function drawLobby(layer: Layer, view: PublicView): void {
  const lobby = view.lobby;
  if (!lobby) return;
  drawSeats(layer, lobby.seats);

  const x = 1120;
  text(layer, 1480, 96, S.lobbyTitle, {
    size: F.title,
    color: colors.stainedGold,
    origin: [0.5, 0],
  });
  drawJoinInfo(layer, lobby, x);

  const hr = view.houseRules;
  const rows: [string, string][] = [
    [S.rowPlayers, S.playerCount(lobby.seats.length, MAX_SEATS)],
    [S.rowRules, S.rules(hr.roleMode === 'PICK', hr.decisionTimeoutSec, lobby.setup)],
    [S.rowDrink, S.penaltyTheme[hr.penaltyTheme] ?? ''],
    [S.rowMinigame, S.minigameHow],
  ];
  rows.forEach(([k, v], i) => {
    const y = 500 + i * 53;
    text(layer, x, y, k, { size: F.label, color: colors.stainedGold });
    text(layer, x + 140, y, v, { size: F.label });
    graphics(layer)
      .lineStyle(1, hex(colors.bronze), 1)
      .lineBetween(x, y + 45, L.width - L.safe - 24, y + 45);
  });
  text(layer, x + 404, 791, lobby.canStart ? S.startHint : (lobby.startBlockReason ?? ''), {
    size: F.body,
    color: lobby.canStart ? colors.muted : colors.parchment,
    origin: [0, 0.5],
    wrap: 310,
  });
  if (lobby.resumable.length > 0)
    text(layer, x + 284, 890, S.resumeBanner, {
      size: F.body,
      color: colors.reviving,
      wrap: 420,
    });
  if (view.storageWarning)
    text(layer, x, 956, S.storageWarning[view.storageWarning], {
      size: F.body,
      color: colors.dyingText,
      wrap: 700,
    });
  text(layer, L.safe + 24, L.height - L.safe - 40, S.safeAreaHint, {
    size: F.body,
    color: colors.offline,
  });
}

/** QR Code、房間 PIN 與網址；大廳和存檔集結共用 */
export function drawJoinInfo(
  layer: Layer,
  lobby: NonNullable<PublicView['lobby']>,
  x: number,
  y = 170,
): void {
  const url = lobby.joinUrls[0] ?? '';
  drawQr(layer, url, x, y, 300);
  text(layer, x + 340, y + 30, S.scanHint, { size: F.label });
  text(layer, x + 340, y + 80, (lobby.roomPin ?? '').split('').join(' '), {
    size: F.pin,
    number: true,
    color: colors.focusGold,
  });
  text(layer, x + 340, y + 240, url, { size: F.body, color: colors.parchment, wrap: 400 });
}

/** 六個座位排成一圈，1 號在上方，順時針 */
function drawSeats(layer: Layer, seats: LobbySeat[]): void {
  const ox = 560;
  const oy = 540;
  const radius = 330;
  dot(layer, ox, oy, radius, { line: colors.bronze });
  for (let i = 0; i < MAX_SEATS; i++) {
    const a = -Math.PI / 2 + (i / MAX_SEATS) * Math.PI * 2;
    const x = ox + Math.cos(a) * radius;
    const y = oy + Math.sin(a) * radius;
    const seat = seats.find((s) => s.seatIndex === i);
    const role = seat?.pickedRole ?? null;
    if (seat)
      avatar(layer, role && avatarArt(role), {
        x,
        y: y - 20,
        size: 120,
        ring: role ? roleColor(role).fill : colors.stainedGold,
        fill: role ? roleColor(role).fill : colors.panel,
      });
    else dot(layer, x, y - 20, 60, { fill: colors.stage, line: colors.offline });
    // 還沒選角色（隨機分配時整個大廳都是）就寫座號
    if (!role)
      text(layer, x, y - 20, String(i + 1), {
        size: F.name,
        number: true,
        color: seat ? colors.parchment : colors.offline,
        origin: [0.5, 0.5],
      });
    if (!seat) {
      text(layer, x, y + 48, S.waitingSeat, {
        size: F.body,
        color: colors.offline,
        origin: [0.5, 0],
      });
      continue;
    }
    text(layer, x, y + 44, seat.nickname, { size: F.label, bold: true, origin: [0.5, 0] });
    const sub = [
      S.seatNo(i + 1),
      ...(seat.pickedRole ? [ROLE_BY_ID[seat.pickedRole].name] : []),
      ...(seat.isHost ? [S.host] : []),
    ].join('・');
    text(layer, x, y + 80, sub, {
      size: F.body,
      color: seat.connected ? colors.stainedGold : colors.offline,
      origin: [0.5, 0],
    });
  }
}

/** QR Code：羊皮紙底黑格，邊緣留 4 格靜區 */
function drawQr(layer: Layer, url: string, x: number, y: number, size: number): void {
  if (!url) return void panel(layer, { x, y, w: size, h: size }, colors.parchment);
  // 同一個網址只算一次：每次有人入座都會重畫大廳
  baked(layer, `qr-${size}-${url}`, { x, y, w: size, h: size }, (c) => {
    c.fillStyle = colors.parchment;
    c.fillRect(0, 0, size, size);
    const qr = qrcode(0, 'M');
    qr.addData(url);
    qr.make();
    const n = qr.getModuleCount();
    const cell = Math.floor(size / (n + 8));
    const off = Math.floor((size - cell * n) / 2);
    c.fillStyle = colors.stage;
    for (let row = 0; row < n; row++)
      for (let col = 0; col < n; col++)
        if (qr.isDark(row, col)) c.fillRect(off + col * cell, off + row * cell, cell, cell);
  });
}
