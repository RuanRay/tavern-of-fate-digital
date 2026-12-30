/**
 * 大螢幕唯一的場景：依 publicView.phase 畫大廳、存檔集結或主畫面（§11.2、§11.3）。
 * 每次收到 S2C_VIEW 就整個重畫；播放演出腳本時先保留舊畫面，播完再畫最新投影（§11.4）。只讀公開投影。
 */
import Phaser from 'phaser';
import {
  colors,
  screenFontSize as F,
  screenLayout as L,
  screenStrings as S,
  strings,
} from '@tavern/ui-tokens';
import { drawAudio } from '../draw/audio.ts';
import { drawnButtons } from '../draw/button.ts';
import { drawBoard } from '../draw/board.ts';
import { drawCard, drawCountdown, drawProxyLine } from '../draw/cards.ts';
import { drawCenter } from '../draw/center.ts';
import { drawEffect, drawPeeking, flyTarget } from '../draw/effects.ts';
import { effectOf, FLY, paceOf, SCRIPT_MAX_MS, stepsOf, type Effect } from '../effects.ts';
import { drawnGlows, drawnTexts, text, type Layer } from '../draw/kit.ts';
import { drawLobby } from '../draw/lobby.ts';
import { drawFooter, drawNotices, drawPaused, drawResume } from '../draw/overlays.ts';
import { drawResult } from '../draw/result.ts';
import { cardRects } from '../layout.ts';
import { cardModels, publicArt } from '../present.ts';
import { createScriptPlayer } from '../script-player.ts';
import { createMenu } from '../menu.ts';
import {
  DEFAULT_AUDIO,
  type AudioSettings,
  type PublicGameView,
  type PublicView,
  type VisualAction,
} from '@tavern/protocol';
import type { ConnState, ViewMsg, ViewSource } from '../view-source.ts';

declare global {
  interface Window {
    /** fixture 模式：最近一次繪製的文字清單（A2 字級斷言） */
    __tavernTexts?: typeof drawnTexts;
    __tavernGlows?: typeof drawnGlows;
    __tavernButtons?: typeof drawnButtons;
  }
}

export class ScreenScene extends Phaser.Scene {
  private layer!: Layer;
  private fx!: Layer;
  /** 畫面上的投影：演出中停在舊的那一份 */
  private shown: ViewMsg | null = null;
  /** 每段演出的到達時間：伺服器的 ACK 上限從送出起算，排隊和畫得慢都要算在內 */
  private readonly arrived = new WeakMap<VisualAction[], number>();
  private readonly params = new URLSearchParams(location.search);
  private latest: ViewMsg | null = null;
  private conn: ConnState = 'connecting';
  /** 看過的最大公告序號；第一份投影之前的舊公告不重播（重新整理時） */
  private seenNotice: number | null = null;
  private banner: string[] = [];
  private bannerTimer: ReturnType<typeof setTimeout> | undefined;
  private audio: AudioSettings = DEFAULT_AUDIO;
  private audioSeen = false;
  private volumeShown = false;
  private volumeTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly source: ViewSource,
    private readonly hasArt: boolean,
  ) {
    super('screen');
  }

  private menu!: ReturnType<typeof createMenu>;

  /** 載入失敗的圖只試一次，畫面留色塊 */
  private readonly artFailed = new Set<string>();

  /** 只載入公開牌的圖（黑市、翻開的牌）。不用載回 null，否則載完時回報有沒有新圖 */
  private loadArt(paths: string[]): Promise<boolean> | null {
    if (!this.hasArt) return null;
    const need = paths.filter((p) => !this.textures.exists(p) && !this.artFailed.has(p));
    if (need.length === 0) return null;
    for (const p of need) this.load.image(p, `assets/${p}`);
    return new Promise((done) => {
      this.load.once('complete', () => {
        for (const p of need) if (!this.textures.exists(p)) this.artFailed.add(p);
        done(need.some((p) => this.textures.exists(p)));
      });
      this.load.start();
    });
  }

  create(): void {
    this.layer = this.add.container(0, 0);
    this.fx = this.add.container(0, 0);
    this.menu = createMenu({
      socket: this.source.socket,
      audio: () => this.audio,
      rerender: () => this.render(),
      warn: (message) => this.showBanner([message], L.notice.ms),
    });
    this.listenScripts();
    this.listenAudio();
    this.render();
    this.source.onView((msg) => {
      this.latest = msg;
      if (!this.player.busy) this.shown = msg;
      this.collectNotices(msg);
      this.render();
    });
    // 問題回報（§15.4）：拍下目前畫面傳回伺服器，拍完才顯示提示，提示不會入鏡
    const socket = this.source.socket;
    socket?.on('S2C_SCREEN_SNAPSHOT_REQUEST', ({ reportId }) => {
      this.game.renderer.snapshot((image) => {
        if (image instanceof HTMLImageElement)
          socket.emit(
            'C2S_SCREEN_SNAPSHOT',
            {
              clientMsgId: crypto.randomUUID(),
              payload: { reportId, screenshotPng: image.src },
            },
            () => undefined,
          );
        this.showBanner([S.bugRecorded], L.notice.reportMs);
      });
    });
    this.source.onConn((s) => {
      this.conn = s;
      if (!this.latest) this.render();
    });
  }

  /** 音量設定（§11.5）：伺服器是唯一來源，M 鍵只送出切換，收到回音才變 */
  private listenAudio(): void {
    this.source.onAudio((audio) => this.applyAudio(audio));
    window.addEventListener('keydown', (e) => {
      if (e.key.toLowerCase() !== 'm' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      this.source.socket?.emit(
        'C2S_HOST_SET_AUDIO',
        { clientMsgId: crypto.randomUUID(), payload: { muted: !this.audio.muted } },
        () => undefined,
      );
    });
  }

  private applyAudio(audio: AudioSettings): void {
    const changed =
      this.audioSeen &&
      (['master', 'music', 'sfx', 'muted'] as const).some((k) => audio[k] !== this.audio[k]);
    this.audio = audio;
    this.audioSeen = true;
    // ponytail: 還沒有音檔，只套總音量與靜音；音樂／音效分類音量與暫停降低等播放程式一起做
    this.sound.volume = audio.master / 100;
    this.sound.mute = audio.muted;
    document.body.dataset['muted'] = audio.muted ? 'yes' : 'no';
    if (changed) {
      this.volumeShown = true;
      clearTimeout(this.volumeTimer);
      this.volumeTimer = setTimeout(() => {
        this.volumeShown = false;
        this.render();
      }, L.volumeMs);
    }
    this.render();
  }

  private player!: ReturnType<typeof createScriptPlayer<VisualAction>>;
  /** 這段腳本裡走過的棋子；播完換成最新投影後清掉 */
  private readonly moved = new Map<string, number | null>();

  private listenScripts(): void {
    const socket = this.source.socket;
    this.player = createScriptPlayer<VisualAction>({
      skip: this.params.has('skipAnimation'),
      play: (action, script) => this.play(action, script),
      ack: (scriptId) =>
        socket?.emit(
          'C2S_SCRIPT_ACK',
          { clientMsgId: crypto.randomUUID(), payload: { scriptId } },
          () => undefined,
        ),
      idle: () => {
        this.moved.clear();
        this.shown = this.latest;
        this.render();
        document.body.dataset['playing'] = 'no';
      },
    });
    this.source.onScript((msg) => {
      this.arrived.set(msg.actions, performance.now());
      this.player.push(msg);
    });
  }

  private async play(action: VisualAction, script: VisualAction[]): Promise<void> {
    const game = this.shown?.publicView.game;
    if (!game) return;
    const theme = this.shown?.publicView.houseRules.penaltyTheme;
    const effect = effectOf(action, game, theme);
    const pace = paceOf(script, game, theme);
    const deadline = (this.arrived.get(script) ?? 0) + SCRIPT_MAX_MS;
    const freeze = this.params.has('freeze');
    const steps = stepsOf(effect);
    if (effect.type === 'walk') {
      this.moved.set(effect.playerId, null);
      this.render();
    }
    if (effect.type === 'flip' || effect.type === 'banner')
      await this.loadArt(effect.art ? [effect.art] : []);
    // 截圖時翻牌直接停在牌面
    for (let step = freeze && effect.type === 'flip' ? 1 : 0; step < steps.length; step++) {
      const left = deadline - performance.now();
      if (left <= 0) break;
      this.fx.removeAll(true);
      const card = drawEffect(this.fx, effect, game, step);
      if (card && !freeze) this.animate(card, effect, step, pace, game);
      document.body.dataset['playing'] = action.kind;
      await new Promise<void>((done) => {
        // 截圖測試用：?freeze 停在第一個演出
        if (!freeze) setTimeout(done, Math.min((steps[step] ?? 0) * pace, left));
      });
    }
    this.fx.removeAll(true);
    if (effect.type === 'walk') {
      this.moved.set(effect.playerId, effect.path.at(-1) ?? null);
      this.render();
    }
  }

  /** 2D 翻面（橫向縮放）與私人牌飛向玩家卡 */
  private animate(
    card: Phaser.GameObjects.Container,
    effect: Effect,
    step: number,
    pace: number,
    game: PublicGameView,
  ): void {
    if (effect.type === 'flip') {
      const duration = (effect.flipMs / 2) * pace;
      if (step === 0) this.tweens.add({ targets: card, scaleX: 0, duration });
      else this.tweens.add({ targets: card, scaleX: { from: 0, to: 1 }, duration });
    } else if (effect.type === 'fly') {
      const to = flyTarget(game, effect.playerId);
      this.tweens.add({
        targets: card,
        ...to,
        scale: 0.5,
        delay: FLY.show * pace,
        duration: FLY.move * pace,
      });
    }
  }

  private collectNotices({ publicView }: ViewMsg): void {
    const notices = publicView.notices ?? [];
    const seen = this.seenNotice;
    this.seenNotice = notices.at(-1)?.seq ?? 0;
    if (seen === null) return;
    const fresh = notices.filter((n) => n.seq > seen).map((n) => n.text);
    if (fresh.length > 0) this.showBanner(fresh.slice(-L.notice.max), L.notice.ms);
  }

  private showBanner(lines: string[], ms: number): void {
    this.banner = lines;
    this.render();
    // 用真實時間：Phaser 的計時器按影格累積，電腦畫得慢時橫幅會拖很久
    clearTimeout(this.bannerTimer);
    this.bannerTimer = setTimeout(() => {
      this.banner = [];
      this.render();
    }, ms);
  }

  /** 事件紀錄第一次出現的時間：8 秒後淡出（§11.3） */
  private readonly logSeen = new Map<number, number>();
  private logTimer: ReturnType<typeof setTimeout> | undefined;
  private countdownTimer: ReturnType<typeof setInterval> | undefined;
  private readonly pulses: Phaser.Tweens.Tween[] = [];

  private freshLog(view: PublicView): PublicView['log'] {
    const now = performance.now();
    for (const e of view.log) if (!this.logSeen.has(e.seq)) this.logSeen.set(e.seq, now);
    const age = (seq: number) => now - (this.logSeen.get(seq) ?? now);
    const fresh = view.log.filter((e) => age(e.seq) < L.logMs);
    clearTimeout(this.logTimer);
    if (fresh.length > 0) {
      const next = Math.min(...fresh.map((e) => L.logMs - age(e.seq)));
      this.logTimer = setTimeout(() => this.render(), next);
    }
    return fresh;
  }

  private render(): void {
    // 只停 HUD 的脈衝：重畫不能中斷演出中的翻牌
    for (const t of this.pulses.splice(0)) t.remove();
    clearInterval(this.countdownTimer);
    delete document.body.dataset['countdown'];
    this.layer.removeAll(true);
    drawnTexts.length = 0;
    drawnGlows.length = 0;
    drawnButtons.length = 0;
    const msg = this.shown;
    if (!msg) {
      this.renderWaiting();
      return;
    }
    const v = msg.publicView;
    const atHome = this.menu.home(this.layer, v);
    if (atHome) {
      // 首頁不畫大廳，但版本與 phase 照樣標記
    } else if (v.phase === 'LOBBY') drawLobby(this.layer, v);
    else if (v.phase === 'RESUME_LOBBY') drawResume(this.layer, v);
    else if (v.game?.result) drawResult(this.layer, v.game, v.houseRules.penaltyTheme);
    else if (v.game) this.drawTable(v, v.game);
    const loading = this.loadArt(v.game ? publicArt(v.game) : []);
    void loading?.then((added) => {
      // 一張都沒載到（沒有圖檔）就不必重畫
      if (added) this.render();
      else document.body.dataset['renderedVersion'] = String(msg.stateVersion);
    });
    if (v.paused) drawPaused(this.layer);
    if (!atHome) this.menu.overlay(this.layer, v);
    drawNotices(this.layer, this.banner);
    if (this.audio.muted || this.volumeShown) drawAudio(this.layer, this.audio);
    // 供端對端測試判斷畫面已更新到哪一版（Phaser 畫在 canvas 上，無法讀文字）
    document.body.dataset['phase'] = v.phase;
    // 圖載完重畫後才算畫好這一版
    if (!loading) document.body.dataset['renderedVersion'] = String(msg.stateVersion);
    window.__tavernTexts = [...drawnTexts];
    window.__tavernGlows = [...drawnGlows];
    window.__tavernButtons = [...drawnButtons];
    this.pulse(this.layer);
  }

  /** 對局中的主畫面：棋盤、玩家卡、紀錄與回合資訊 */
  private drawTable(v: PublicView, g: PublicGameView): void {
    drawBoard(this.layer, g, this.moved);
    drawCenter(this.layer, g);
    const models = cardModels(g);
    const rects = cardRects(models.length);
    models.forEach((m, i) => {
      const r = rects[i];
      if (r) drawCard(this.layer, m, r);
    });
    const rectOf = (id: string | undefined) => rects[models.findIndex((m) => m.id === id)];
    const w = g.waiting.kind === 'DECISION' && !v.paused ? g.waiting : null;
    const card = rectOf(w?.playerId);
    if (w?.peek) drawPeeking(this.layer, models.find((m) => m.id === w.playerId)?.nickname ?? '');
    if (w?.deadline && card) {
      const tick = drawCountdown(this.layer, card, w.deadline, this.source.serverNow);
      this.countdownTimer = setInterval(tick, 250);
    }
    const [from, to] = [rectOf(g.proxy?.responderId), rectOf(g.proxy?.subjectId)];
    if (from && to) drawProxyLine(this.layer, from, to);
    drawFooter(this.layer, { ...v, log: this.freshLog(v) }, g);
  }

  /** 警示脈衝（§11.3）。截圖用的 fixture 模式不動畫 */
  private pulse(layer: Layer): void {
    if (!this.source.socket) return;
    for (const child of layer.list) {
      if (child instanceof Phaser.GameObjects.Container) this.pulse(child);
      else if (child.name === 'pulse')
        this.pulses.push(
          this.tweens.add({ targets: child, alpha: 0.25, duration: 700, yoyo: true, repeat: -1 }),
        );
    }
  }

  /** 還沒收到任何投影（例如伺服器尚未送大廳畫面）：標題與連線狀態 */
  private renderWaiting(): void {
    const status = {
      connecting: strings.connecting,
      connected: `${strings.connected}｜${strings.screenWaiting}`,
      error: strings.disconnected,
      disconnected: strings.disconnected,
    }[this.conn];
    text(this.layer, L.width / 2, L.height / 2 - 80, strings.gameTitle, {
      size: F.pin,
      color: colors.stainedGold,
      origin: [0.5, 0.5],
    });
    text(this.layer, L.width / 2, L.height / 2 + 80, status, {
      size: F.status,
      color: colors.parchment,
      origin: [0.5, 0.5],
    });
  }
}
