/** 鏡頭的播放層：把場景分成底圖、棋盤與介面三台相機，照導演的指令移動棋盤那台（任務 P3-09）。 */
import type Phaser from 'phaser';
import type { PublicGameView, VisualAction } from '@tavern/protocol';
import { cueMs, direct, DIRECTOR_START, hurry, type DirectorState } from './director.ts';
import { createFlatRig } from './flat-rig.ts';
import { VIEWPORT } from './framing.ts';
import { loadPrefs, savePrefs, type CameraPrefs } from './prefs.ts';
import type { CameraCue, Point, Shots } from './types.ts';

type Container = Phaser.GameObjects.Container;

export function createOperator(
  scene: Phaser.Scene,
  o: { back: Container; board: Container[]; ui: Container[]; live: boolean },
) {
  // 相機依加入順序畫：主相機拍底圖，再來是會移動的棋盤，介面蓋在最上面
  const cam = scene.cameras.add(VIEWPORT.x, VIEWPORT.y, VIEWPORT.w, VIEWPORT.h);
  const ui = scene.cameras.add(0, 0, scene.scale.width, scene.scale.height);
  scene.cameras.main.ignore([...o.board, ...o.ui]);
  cam.ignore([o.back, ...o.ui]);
  ui.ignore([o.back, ...o.board]);

  let prefs = loadPrefs();
  let state: DirectorState = DIRECTOR_START;
  const plans = new WeakMap<VisualAction[], Shots[]>();
  const rig = createFlatRig(scene, cam, () => prefs.reduced);
  const moving = () => o.live && prefs.follow;

  const home = (game: PublicGameView | null | undefined) => {
    const actor = game?.players.find((p) => p.id === game.turnOwnerId);
    const shot =
      moving() && actor && !game?.result
        ? ({ kind: 'FOCUS_TILE', tileId: actor.tileId } as const)
        : ({ kind: 'OVERVIEW' } as const);
    state = { ...DIRECTOR_START, shot };
    rig.snap(shot);
  };

  const shoot = async (cues: CameraCue[], pace: number, deadline: number) => {
    for (const c of cues) {
      if (performance.now() >= deadline) return;
      await rig.apply({
        ...c,
        durationMs: c.durationMs * pace,
        holdMs: c.holdMs * pace,
      });
    }
  };

  return {
    get prefs() {
      return prefs;
    },
    /** 重新整理、換設定、回到大廳：直接到位，不播動畫 */
    home,
    set(change: Partial<CameraPrefs>, game: PublicGameView | null | undefined) {
      prefs = { ...prefs, ...change };
      savePrefs(prefs);
      home(game);
    },
    /** 這段腳本的鏡頭；同一段只排一次 */
    plan(script: VisualAction[], game: PublicGameView, behind: boolean) {
      if (!moving()) return { shots: [], ms: 0 };
      let shots = plans.get(script);
      if (!shots) {
        const next = direct(script, game, state);
        state = next.state;
        shots = behind
          ? next.shots.map((s) => ({ before: s.before.map(hurry), after: s.after.map(hurry) }))
          : next.shots;
        plans.set(script, shots);
      }
      return { shots, ms: shots.reduce((sum, s) => sum + cueMs(s), 0) };
    },
    shoot,
    /** 跟著走動中的棋子；鏡頭沒有排跟隨就不動 */
    follow(cues: CameraCue[], token: Point) {
      if (cues.some((c) => c.shot.kind === 'FOLLOW_TOKEN')) rig.follow(token);
    },
  };
}
