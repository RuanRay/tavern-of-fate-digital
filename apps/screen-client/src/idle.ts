/**
 * 畫面靜止時降到每秒 4 格：沒有顯示卡的電腦重畫一格要 60 ms 以上，一直全速重畫會吃滿 CPU，
 * 拖慢同一台電腦上的伺服器。不完全停下來：漏通知時最多晚 0.25 秒更新。
 */
import Phaser from 'phaser';

export const IDLE_MS = 250;
/** 有動靜之後全速多久 */
const ACTIVE_MS = 100;

/** 回傳的函式要在畫面內容改變時呼叫；active 回報有沒有動畫正在播 */
export function restWhenIdle(game: Phaser.Game, active: () => boolean): () => void {
  const { loop } = game;
  let until = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wake = () => {
    clearTimeout(timer);
    loop.wake();
  };
  const stir = () => {
    until = performance.now() + ACTIVE_MS;
    // 等到下一格才畫，呼叫的人可能正在換畫面內容
    if (!loop.running) requestAnimationFrame(wake);
  };
  game.events.on(Phaser.Core.Events.POST_RENDER, () => {
    if (performance.now() < until || active()) return;
    loop.sleep();
    clearTimeout(timer);
    timer = setTimeout(wake, IDLE_MS);
  });
  for (const type of ['pointermove', 'pointerdown', 'pointerup', 'keydown', 'resize'])
    window.addEventListener(type, stir);
  return stir;
}
