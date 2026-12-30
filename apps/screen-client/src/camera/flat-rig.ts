/** 平面鏡頭：只平移與縮放，不旋轉（任務 P3-09）。 */
import Phaser from 'phaser';
import { framingOf, keepInside, OVERVIEW, type Framing } from './framing.ts';
import type { CameraRig, Point } from './types.ts';

/** 棋子在這個範圍內移動時鏡頭不動 */
const DEAD = { x: 80, y: 60 };
/** 60 fps 下每格追上的比例 */
const LERP = 0.1;
const FRAME_MS = 1000 / 60;
/** 減少動態時改成淡出淡入，各一半 */
const FADE_MS = 100;

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export function createFlatRig(
  scene: Phaser.Scene,
  cam: Phaser.Cameras.Scene2D.Camera,
  reduced: () => boolean,
): CameraRig {
  const at: Framing = { ...OVERVIEW };
  let target: Point | null = null;
  let tween: Phaser.Tweens.Tween | null = null;

  const place = () => {
    cam.setZoom(at.zoom);
    cam.centerOn(at.x, at.y);
  };
  const jump = (to: Framing) => {
    tween?.remove();
    tween = null;
    Object.assign(at, to);
    place();
  };
  place();

  scene.events.on(Phaser.Scenes.Events.UPDATE, (_: number, delta: number) => {
    if (!target) return;
    const far = (d: number, dead: number) => Math.sign(d) * Math.max(0, Math.abs(d) - dead);
    const k = 1 - (1 - LERP) ** (delta / FRAME_MS);
    at.x += far(target.x - at.x, DEAD.x) * k;
    at.y += far(target.y - at.y, DEAD.y) * k;
    Object.assign(at, keepInside(at));
    place();
  });

  return {
    async apply({ shot, durationMs, holdMs }) {
      const to = framingOf(shot);
      if (!to) return;
      target = null;
      if (reduced()) {
        cam.fadeOut(FADE_MS);
        await wait(FADE_MS);
        jump(to);
        cam.fadeIn(FADE_MS);
        await wait(FADE_MS + holdMs);
        return;
      }
      if (durationMs > 0) {
        tween?.remove();
        tween = scene.tweens.add({
          targets: at,
          ...to,
          duration: durationMs,
          ease: 'Sine.easeInOut',
          onUpdate: place,
        });
        // 用真實時間：電腦畫得慢時補間會拖長，時間到就直接到位
        await wait(durationMs);
      }
      jump(to);
      await wait(holdMs);
    },
    snap(shot) {
      const to = framingOf(shot);
      if (!to) return;
      target = null;
      jump(to);
    },
    follow(next) {
      if (!reduced()) target = next;
    },
  };
}
