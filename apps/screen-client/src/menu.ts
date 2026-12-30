/**
 * 大螢幕的首頁、大廳按鈕與設定面板（docs/superpowers/specs/2026-12-30-screen-home-design.md）。
 * 只送指令、畫按鈕；能不能做由伺服器決定，被拒絕時顯示伺服器給的原因。
 */
import {
  HouseRulesConfigSchema,
  type AudioSettings,
  type C2SEventName,
  type C2SPayload,
  type HouseRulesConfig,
  type PublicView,
} from '@tavern/protocol';
import {
  colors,
  screenFontSize as F,
  screenLayout as L,
  screenStrings as S,
  strings,
} from '@tavern/ui-tokens';
import { button } from './draw/button.ts';
import { panel, text, type Layer } from './draw/kit.ts';
import type { ScreenSocket } from './connection.ts';

const M = S.menu;
const RULES = HouseRulesConfigSchema.shape;
const TIMEOUTS = [20, 30, 45] as const;

const next = <T>(all: readonly T[], now: T): T => all[(all.indexOf(now) + 1) % all.length] ?? now;
const pregame = (v: PublicView) => v.phase === 'LOBBY' || v.phase === 'RESUME_LOBBY';

interface Deps {
  socket: ScreenSocket | null;
  audio: () => AudioSettings;
  rerender: () => void;
  warn: (message: string) => void;
}

export function createMenu(deps: Deps) {
  /** 停在首頁；一旦選了或遊戲開始就離開 */
  let home = true;
  let settings = false;
  let confirmNew = false;

  const send = <E extends C2SEventName>(event: E, payload: C2SPayload<E>) => {
    const emit = deps.socket?.emit.bind(deps.socket) as
      | ((e: string, m: unknown, ack: (r: { ok: boolean; message?: string }) => void) => void)
      | undefined;
    emit?.(event, { clientMsgId: crypto.randomUUID(), payload }, (r) => {
      if (!r.ok) deps.warn(r.message ?? '');
    });
  };
  const go = (change: () => void) => () => {
    change();
    deps.rerender();
  };

  function drawHome(layer: Layer, v: PublicView): void {
    text(layer, L.width / 2, 250, strings.gameTitle, {
      size: F.pin,
      color: colors.stainedGold,
      origin: [0.5, 0.5],
    });
    const row = (i: number) => ({ x: L.width / 2 - 260, y: 420 + i * 120, w: 520, h: 88 });
    const saved = v.phase === 'RESUME_LOBBY';
    let i = 0;
    if (saved)
      button(
        layer,
        row(i++),
        M.continue,
        go(() => (home = false)),
        true,
      );
    button(
      layer,
      row(i++),
      confirmNew ? M.confirmNew : M.newGame,
      go(() => {
        // 有未完成的存檔時要按兩次
        if (saved && !confirmNew) return void (confirmNew = true);
        if (saved) send('C2S_HOST_DISCARD_RESUME', {});
        home = false;
        confirmNew = false;
      }),
      !saved,
    );
    button(
      layer,
      row(i),
      M.settings,
      go(() => (settings = true)),
    );
  }

  /** 大廳與集結畫面右下角的「返回首頁」與主要動作 */
  function drawActions(layer: Layer, v: PublicView): void {
    const back = { x: 1120, y: 970, w: 300, h: 76 };
    const act = { x: 1450, y: 970, w: 400, h: 76 };
    button(
      layer,
      back,
      M.back,
      go(() => ((home = true), (confirmNew = false))),
    );
    const saveId = v.lobby?.resumable[0]?.saveId;
    if (v.phase === 'RESUME_LOBBY') {
      if (saveId)
        button(layer, act, M.resume, () => send('C2S_HOST_RESUME_SAVE', { saveId }), true);
    } else button(layer, act, M.start, () => send('C2S_HOST_START_GAME', {}), true);
  }

  function drawSettings(layer: Layer, v: PublicView): void {
    // 擋住底下的按鈕
    panel(layer, { x: 0, y: 0, w: L.width, h: L.height }, colors.stage).setAlpha(0.85);
    layer.add(layer.scene.add.zone(0, 0, L.width, L.height).setOrigin(0, 0).setInteractive());
    const box = { x: 560, y: 140, w: 800, h: 800 };
    panel(layer, box, colors.panel, colors.bronze);
    text(layer, L.width / 2, box.y + 60, M.settings, {
      size: F.title,
      color: colors.stainedGold,
      origin: [0.5, 0.5],
    });
    const line = (i: number, label: string) => {
      const y = box.y + 130 + i * 100;
      text(layer, box.x + 60, y + 36, label, { size: F.label, origin: [0, 0.5] });
      return { x: box.x + 360, y, w: 380, h: 72 };
    };
    const audio = deps.audio();
    const vol = line(0, `${M.volume} ${audio.master}`);
    const setVolume = (d: number) => () =>
      send('C2S_HOST_SET_AUDIO', { master: Math.min(100, Math.max(0, audio.master + d)) });
    button(layer, { ...vol, w: 180 }, '−', setVolume(-10));
    button(layer, { ...vol, x: vol.x + 200, w: 180 }, '＋', setVolume(10));
    button(layer, line(1, M.sound), audio.muted ? S.muted : M.soundOn, () =>
      send('C2S_HOST_SET_AUDIO', { muted: !audio.muted }),
    );
    if (v.phase === 'LOBBY') drawRules(v.houseRules, line, layer);
    else
      text(layer, L.width / 2, box.y + 420, M.rulesLocked, {
        size: F.label,
        color: colors.offline,
        origin: [0.5, 0.5],
      });
    button(
      layer,
      { x: L.width / 2 - 150, y: box.y + box.h - 110, w: 300, h: 76 },
      M.close,
      go(() => (settings = false)),
      true,
    );
  }

  function drawRules(
    hr: HouseRulesConfig,
    line: (i: number, label: string) => { x: number; y: number; w: number; h: number },
    layer: Layer,
  ): void {
    const save = (patch: Partial<HouseRulesConfig>) => () =>
      send('C2S_HOST_UPDATE_LOBBY', { houseRules: { ...hr, ...patch } });
    button(
      layer,
      line(2, S.rowDrink),
      S.penaltyTheme[hr.penaltyTheme] ?? '',
      save({ penaltyTheme: next(RULES.penaltyTheme.options, hr.penaltyTheme) }),
    );
    button(
      layer,
      line(3, S.rowRoleMode),
      hr.roleMode === 'PICK' ? S.roleModePick : S.roleModeRandom,
      save({ roleMode: next(RULES.roleMode.options, hr.roleMode) }),
    );
    button(
      layer,
      line(4, S.rowTimeout),
      S.timeoutSec(hr.decisionTimeoutSec),
      save({ decisionTimeoutSec: next(TIMEOUTS, hr.decisionTimeoutSec) }),
    );
  }

  return {
    /** 畫首頁時回傳 true，場景不再畫大廳 */
    home(layer: Layer, v: PublicView): boolean {
      if (!pregame(v)) home = false;
      if (!deps.socket || !home) return false;
      drawHome(layer, v);
      if (settings) drawSettings(layer, v);
      return true;
    },
    /** 蓋在其他畫面上的按鈕與設定面板。fixture 模式沒有伺服器，不畫 */
    overlay(layer: Layer, v: PublicView): void {
      if (!deps.socket) return;
      if (pregame(v)) drawActions(layer, v);
      if (v.paused)
        button(
          layer,
          { x: L.width / 2 - 200, y: L.height / 2 + 110, w: 400, h: 88 },
          M.unpause,
          () => send('C2S_HOST_PAUSE', { paused: false }),
          true,
        );
      button(
        layer,
        { x: L.safe, y: L.safe, w: 150, h: 60 },
        M.settings,
        go(() => (settings = true)),
      );
      if (settings) drawSettings(layer, v);
    },
  };
}
