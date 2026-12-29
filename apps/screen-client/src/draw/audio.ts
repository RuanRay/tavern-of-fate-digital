/** 右上角的音量圖示（§11.5）：靜音中常駐，調整音量時短暫顯示 */
import type { AudioSettings } from '@tavern/protocol';
import {
  colors,
  screenFontSize as F,
  screenLayout as L,
  screenStrings as S,
} from '@tavern/ui-tokens';
import { graphics, hex, text, type Layer } from './kit.ts';

export function drawAudio(layer: Layer, audio: AudioSettings): void {
  const x = L.width - 190;
  const y = 36;
  const g = graphics(layer)
    .fillStyle(hex(colors.panel), 0.92)
    .fillRoundedRect(x - 20, y - 26, 190, 52, 10)
    // 喇叭：方形音圈加外擴的錐體
    .fillStyle(hex(colors.focusGold), 1)
    .fillRect(x, y - 7, 9, 14);
  g.beginPath();
  g.moveTo(x + 9, y - 7);
  g.lineTo(x + 22, y - 17);
  g.lineTo(x + 22, y + 17);
  g.lineTo(x + 9, y + 7);
  g.closePath();
  g.fillPath();
  g.lineStyle(4, hex(colors.focusGold), 1);
  if (audio.muted) {
    g.lineBetween(x + 30, y - 9, x + 48, y + 9);
    g.lineBetween(x + 30, y + 9, x + 48, y - 9);
  } else {
    g.beginPath();
    g.arc(x + 22, y, 16, -0.8, 0.8);
    g.strokePath();
  }
  text(layer, x + 58, y, audio.muted ? S.muted : S.volume(audio.master), {
    size: F.body,
    color: colors.focusGold,
    origin: [0, 0.5],
  });
}
