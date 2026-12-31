/** 右上角的音量圖示（§11.5）：靜音中常駐，調整音量時短暫顯示 */
import type { AudioSettings } from '@tavern/protocol';
import {
  colors,
  screenFontSize as F,
  screenLayout as L,
  screenStrings as S,
} from '@tavern/ui-tokens';
import { text, type Layer } from './kit.ts';
import { baked, fade } from './ornament.ts';

export function drawAudio(layer: Layer, audio: AudioSettings): void {
  const x = L.width - 190;
  const y = 36;
  const box = { x: x - 20, y: y - 26, w: 190, h: 52 };
  baked(layer, `audio-${audio.muted}`, box, (c) => {
    c.fillStyle = fade(colors.panel, 0.92);
    c.beginPath();
    c.roundRect(0, 0, box.w, box.h, 10);
    c.fill();
    c.translate(20, 26);
    // 喇叭：方形音圈加外擴的錐體
    c.fillStyle = colors.focusGold;
    c.fill(new Path2D('M0 -7H9L22 -17V17L9 7H0z'));
    c.strokeStyle = colors.focusGold;
    c.lineWidth = 4;
    c.beginPath();
    if (audio.muted) {
      c.moveTo(30, -9);
      c.lineTo(48, 9);
      c.moveTo(30, 9);
      c.lineTo(48, -9);
    } else c.arc(22, 0, 16, -0.8, 0.8);
    c.stroke();
  });
  text(layer, x + 58, y, audio.muted ? S.muted : S.volume(audio.master), {
    size: F.body,
    color: colors.focusGold,
    origin: [0, 0.5],
  });
}
