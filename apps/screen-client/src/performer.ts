/** 演出一個 VisualAction（規格書 §11.4）：先移鏡頭，到位後才開始演。 */
import type Phaser from 'phaser';
import type { HouseRulesConfig, PublicGameView, VisualAction } from '@tavern/protocol';
import type { Sound } from './audio/player.ts';
import type { createOperator } from './camera/operator.ts';
import { drawEffect, drawWalker, flyTarget } from './draw/effects.ts';
import type { Layer } from './draw/kit.ts';
import { effectOf, FLY, paceOf, SCRIPT_MAX_MS, stepsOf, tidy, type Effect } from './effects.ts';
import { tileCenter } from './layout.ts';

interface Stage {
  scene: Phaser.Scene;
  /** 介面上的演出（面板、翻牌） */
  fx: Layer;
  /** 棋盤上的演出（走動的棋子），跟著鏡頭移動 */
  boardFx: Layer;
  sfx: () => Sound;
  camera: ReturnType<typeof createOperator>;
  shown: () => { game: PublicGameView | null; theme: HouseRulesConfig['penaltyTheme'] } | null;
  loadArt: (paths: string[]) => Promise<unknown> | null;
  /** 走過的棋子停在哪一格；null＝正在走 */
  moved: Map<string, number | null>;
  render: () => void;
  /** 後面還有排隊的腳本 */
  behind: () => boolean;
  /** 截圖測試用：停在第一個演出 */
  freeze: boolean;
}

export function createPerformer(o: Stage) {
  /** 每段演出的到達時間：伺服器的 ACK 上限從送出起算，排隊和畫得慢都要算在內 */
  const arrived = new WeakMap<VisualAction[], number>();

  /** 2D 翻面（橫向縮放）與私人牌飛向玩家卡 */
  function animate(card: Layer, effect: Effect, step: number, pace: number, game: PublicGameView) {
    if (effect.type === 'flip') {
      const duration = (effect.flipMs / 2) * pace;
      if (step === 0) o.scene.tweens.add({ targets: card, scaleX: 0, duration });
      else o.scene.tweens.add({ targets: card, scaleX: { from: 0, to: 1 }, duration });
    } else if (effect.type === 'fly') {
      const to = flyTarget(game, effect.playerId);
      o.scene.tweens.add({
        targets: card,
        ...to,
        scale: 0.5,
        delay: FLY.show * pace,
        duration: FLY.move * pace,
      });
    }
  }

  async function play(action: VisualAction, script: VisualAction[]): Promise<void> {
    const shown = o.shown();
    const game = shown?.game;
    if (!game) return;
    const effect = effectOf(action, game, shown.theme);
    const camera = o.camera.plan(script, game, o.behind());
    const pace = paceOf(script, game, shown.theme, camera.ms);
    const deadline = (arrived.get(script) ?? 0) + SCRIPT_MAX_MS;
    const steps = stepsOf(effect);
    const shots = camera.shots[script.indexOf(action)];
    if (shots) await o.camera.shoot(shots.before, pace, deadline);
    const sfx = o.sfx();
    sfx.action(action);
    if (effect.type === 'flip' || effect.type === 'banner')
      await o.loadArt(effect.art ? [effect.art] : []);

    let walker: Layer | null = null;
    if (effect.type === 'walk') {
      const start =
        o.moved.get(effect.playerId) ??
        game.players.find((p) => p.id === effect.playerId)?.tileId ??
        effect.path[0];
      o.moved.set(effect.playerId, null);
      o.render();
      walker = drawWalker(o.boardFx, game, effect.playerId, start ?? 0);
      if (shots) o.camera.follow(shots.before, walker);
    }
    // 截圖時翻牌直接停在牌面
    for (let step = o.freeze && effect.type === 'flip' ? 1 : 0; step < steps.length; step++) {
      const left = deadline - performance.now();
      if (left <= 0) break;
      const ms = Math.min((steps[step] ?? 0) * pace, left);
      if (action.kind === 'MOVE_TOKEN') sfx.play('step');
      if (effect.type === 'flip' && step === 1) sfx.play('flip');
      if (effect.type === 'walk' && walker) {
        const to = tileCenter(effect.path[step] ?? 0);
        // 傳送與截圖直接就位，走路才滑過去
        if (action.kind === 'MOVE_TOKEN' && !o.freeze)
          o.scene.tweens.add({ targets: walker, ...to, duration: ms });
        else walker.setPosition(to.x, to.y);
      } else {
        o.fx.removeAll(true);
        const card = drawEffect(o.fx, effect, game, step);
        if (card && !o.freeze) animate(card, effect, step, pace, game);
      }
      document.body.dataset['playing'] = action.kind;
      await new Promise<void>((done) => {
        if (!o.freeze) setTimeout(done, ms);
      });
    }
    o.fx.removeAll(true);
    if (effect.type === 'walk') {
      const end = effect.path.at(-1);
      if (action.kind === 'MOVE_TOKEN' && end !== undefined) sfx.landed(end);
      o.moved.set(effect.playerId, end ?? null);
      o.render();
      o.boardFx.removeAll(true);
    }
    if (shots) await o.camera.shoot(shots.after, pace, deadline);
  }

  return {
    play,
    /** 記下到達時間，回傳整理過、要拿去播的腳本 */
    arrive(actions: VisualAction[]): VisualAction[] {
      const script = tidy(actions, o.shown()?.theme);
      arrived.set(script, performance.now());
      return script;
    },
  };
}
