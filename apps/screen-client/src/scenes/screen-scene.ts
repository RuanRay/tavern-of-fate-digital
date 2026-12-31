/**
 * 大螢幕唯一的場景：依 publicView.phase 畫大廳、存檔集結或主畫面（§11.2、§11.3）。
 * 每次收到 S2C_VIEW 就整個重畫；播放演出腳本時先保留舊畫面，播完再畫最新投影（§11.4）。只讀公開投影。
 */
import Phaser from 'phaser';
import { screenLayout as L, screenStrings as S } from '@tavern/ui-tokens';
import { createSound, type Sound } from '../audio/player.ts';
import { createOperator } from '../camera/operator.ts';
import { drawAudio } from '../draw/audio.ts';
import { drawnButtons, resetButtons, restoreFocus } from '../draw/button.ts';
import { drawBoard } from '../draw/board.ts';
import { drawCard, drawCountdown, drawProxyLine } from '../draw/cards.ts';
import { drawDuel, drawEndCountdown } from '../draw/panels.ts';
import { drawCenter } from '../draw/center.ts';
import { drawPeeking } from '../draw/effects.ts';
import { drawnGlows, drawnTexts, measureFonts, type Layer } from '../draw/kit.ts';
import { drawLobby } from '../draw/lobby.ts';
import {
  drawFooter,
  drawTableBack,
  drawNotices,
  drawPaused,
  drawResume,
  drawUnlockHint,
  drawWaiting,
} from '../draw/overlays.ts';
import { drawCasino, drawJoinRequest } from '../draw/status-panels.ts';
import { drawResult } from '../draw/result.ts';
import { cardRects } from '../layout.ts';
import { cardModels, lobbyArt, publicArt } from '../present.ts';
import { restWhenIdle } from '../idle.ts';
import { reportShot } from '../report-shot.ts';
import { createScriptPlayer } from '../script-player.ts';
import { createMenu } from '../menu.ts';
import { createPerformer } from '../performer.ts';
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
  /** 棋盤層由鏡頭拍攝，介面層永遠不動 */
  private back!: Layer;
  private board!: Layer;
  private boardFx!: Layer;
  private layer!: Layer;
  private fx!: Layer;
  private camera!: ReturnType<typeof createOperator>;
  /** 畫面上的投影：演出中停在舊的那一份 */
  private shown: ViewMsg | null = null;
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

  private stir!: () => void;
  private menu!: ReturnType<typeof createMenu>;
  private sfx!: Sound;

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
    this.stir = restWhenIdle(
      this.game,
      () => this.player.busy || this.load.isLoading() || this.tweens.getTweens().length > 0,
    );
    this.back = this.add.container(0, 0);
    this.board = this.add.container(0, 0);
    this.boardFx = this.add.container(0, 0);
    this.layer = this.add.container(0, 0);
    this.fx = this.add.container(0, 0);
    measureFonts(this.fx);
    this.camera = createOperator(this, {
      back: this.back,
      board: [this.board, this.boardFx],
      ui: [this.layer, this.fx],
      live: this.source.socket !== null || this.params.has('camera'),
    });
    this.sfx = createSound({
      settings: this.audio,
      serverNow: this.source.serverNow,
      onLock: () => this.render(),
    });
    this.menu = createMenu({
      socket: this.source.socket,
      audio: () => this.audio,
      camera: {
        prefs: () => this.camera.prefs,
        set: (change) => this.camera.set(change, this.shown?.publicView.game),
      },
      rerender: () => this.render(),
      warn: (message) => this.showBanner([message], L.notice.ms),
    });
    this.listenScripts();
    this.listenAudio();
    this.render();
    this.source.onView((msg) => {
      this.latest = msg;
      const before = this.shown?.publicView.game;
      // 離開遊戲時不等演出播完
      if (!this.player.busy || !msg.publicView.game) this.shown = msg;
      // 開場、重新整理、回到大廳：鏡頭直接就位
      const now = this.shown?.publicView.game;
      if (!before !== !now || now?.result) this.camera.home(now);
      this.collectNotices(msg);
      this.render();
    });
    // 問題回報（§15.4）：拍下目前畫面傳回伺服器，拍完才顯示提示，提示不會入鏡
    const socket = this.source.socket;
    socket?.on('S2C_SCREEN_SNAPSHOT_REQUEST', ({ reportId }) => {
      this.stir();
      reportShot(this.game, (screenshotPng) => {
        socket.emit(
          'C2S_SCREEN_SNAPSHOT',
          { clientMsgId: crypto.randomUUID(), payload: { reportId, screenshotPng } },
          () => undefined,
        );
        this.showBanner([S.bugRecorded], L.notice.reportMs);
      });
    });
    this.source.onConn((s) => {
      this.conn = s;
      if (s !== 'connected') this.sfx.reset();
      if (!this.latest) this.render();
    });
  }

  /** 音量設定（§11.5）：伺服器是唯一來源，M 鍵只送出切換，收到回音才變 */
  private listenAudio(): void {
    this.source.onAudio((audio) => this.applyAudio(audio));
    window.addEventListener('keydown', (e) => {
      if (!e.ctrlKey && !e.metaKey && !e.altKey) this.menu.key(e.key);
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      // C 鍵：鏡頭跟隨開關
      if (e.key.toLowerCase() === 'c') {
        this.camera.set({ follow: !this.camera.prefs.follow }, this.shown?.publicView.game);
        this.render();
      }
      if (e.key.toLowerCase() !== 'm') return;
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
    this.sfx.volume(audio);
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
    const skip = this.params.has('skipAnimation');
    const performer = createPerformer({
      scene: this,
      fx: this.fx,
      boardFx: this.boardFx,
      sfx: () => this.sfx,
      camera: this.camera,
      shown: () => {
        const v = this.shown?.publicView;
        return v ? { game: v.game, theme: v.houseRules.penaltyTheme } : null;
      },
      loadArt: (paths) => this.loadArt(paths),
      moved: this.moved,
      render: () => this.render(),
      behind: () => this.player.behind,
      freeze: this.params.has('freeze'),
    });
    this.player = createScriptPlayer<VisualAction>({
      skip,
      play: performer.play,
      ack: (scriptId) =>
        socket?.emit(
          'C2S_SCRIPT_ACK',
          { clientMsgId: crypto.randomUUID(), payload: { scriptId } },
          () => undefined,
        ),
      idle: () => {
        this.moved.clear();
        this.shown = this.latest;
        if (skip) this.camera.home(this.shown?.publicView.game);
        this.render();
        document.body.dataset['playing'] = 'no';
      },
    });
    this.source.onScript((msg) => {
      this.player.push({ ...msg, actions: performer.arrive(msg.actions) });
    });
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
  /** 這次畫面上要跟著時間走的數字 */
  private readonly ticks: (() => void)[] = [];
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
    this.stir();
    // 只停 HUD 的脈衝：重畫不能中斷演出中的翻牌
    for (const t of this.pulses.splice(0)) t.remove();
    clearInterval(this.countdownTimer);
    this.ticks.length = 0;
    delete document.body.dataset['countdown'];
    this.back.removeAll(true);
    this.board.removeAll(true);
    this.layer.removeAll(true);
    drawnTexts.length = 0;
    drawnGlows.length = 0;
    resetButtons();
    const msg = this.shown;
    if (!msg) {
      drawWaiting(this.layer, this.conn);
      return;
    }
    const v = msg.publicView;
    this.sfx.view(v);
    const atHome = this.menu.home(this.layer, v);
    if (atHome) {
      // 首頁不畫大廳，但版本與 phase 照樣標記
    } else if (v.phase === 'LOBBY') drawLobby(this.layer, v);
    else if (v.phase === 'RESUME_LOBBY') drawResume(this.layer, v);
    else if (v.game?.result)
      drawResult(this.layer, v.game, v.houseRules.penaltyTheme, v.recordsSaved ?? false);
    else if (v.game) this.drawTable(v, v.game);
    const loading = this.loadArt(v.game ? publicArt(v.game) : lobbyArt(v));
    void loading?.then((added) => {
      // 一張都沒載到（沒有圖檔）就不必重畫
      if (added) this.render();
      else document.body.dataset['renderedVersion'] = String(msg.stateVersion);
    });
    const now = this.source.serverNow;
    const by = v.game?.players.find((p) => p.id === v.pausedBy)?.nickname;
    if (v.paused) this.ticks.push(drawPaused(this.layer, v.pausedSince ?? null, by, now));
    else if (v.endCountdown)
      this.ticks.push(drawEndCountdown(this.layer, v.endCountdown.endsAt, now));
    if (!atHome) this.menu.overlay(this.layer, v);
    restoreFocus();
    drawNotices(this.layer, this.banner);
    if (this.source.socket && this.sfx.locked) drawUnlockHint(this.layer);
    if (this.audio.muted || this.volumeShown) drawAudio(this.layer, this.audio);
    // 供端對端測試判斷畫面已更新到哪一版（Phaser 畫在 canvas 上，無法讀文字）
    document.body.dataset['phase'] = v.phase;
    // 圖載完重畫後才算畫好這一版
    if (!loading) document.body.dataset['renderedVersion'] = String(msg.stateVersion);
    window.__tavernTexts = [...drawnTexts];
    window.__tavernGlows = [...drawnGlows];
    window.__tavernButtons = [...drawnButtons];
    if (this.ticks.length > 0)
      this.countdownTimer = setInterval(() => this.ticks.forEach((tick) => tick()), 250);
    this.pulse(this.layer);
  }

  /** 對局中的主畫面：棋盤、玩家卡、紀錄與回合資訊 */
  private drawTable(v: PublicView, g: PublicGameView): void {
    drawTableBack(this.back);
    drawBoard(this.board, g, this.moved);
    drawCenter(this.board, g);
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
      this.ticks.push(drawCountdown(this.layer, card, w.deadline, this.source.serverNow));
    }
    const [from, to] = [rectOf(g.proxy?.responderId), rectOf(g.proxy?.subjectId)];
    if (from && to) drawProxyLine(this.layer, from, to);
    const d = g.duel;
    const now = this.source.serverNow;
    if (d && d.stage !== 'DONE' && !v.paused) {
      const { attackerId, defenderId, minigameTitle: name, minigameRules: rules } = d;
      const info = { attackerId, defenderId, name, rules, state: d };
      const tick = drawDuel(this.layer, g, info, now);
      if (tick) this.ticks.push(tick);
    }
    if (g.casino && !v.paused) this.ticks.push(drawCasino(this.layer, g, g.casino, now));
    drawJoinRequest(this.layer, v.joinRequests);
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
}
