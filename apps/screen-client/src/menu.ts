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
} from '@tavern/ui-tokens';
import type { CameraPrefs } from './camera/prefs.ts';
import manifest from './assets/audio/audio-manifest.json';
import { musicFor } from './audio/cues.ts';
import { button, pressKey } from './draw/button.ts';
import {
  drawKeyHints,
  drawLobbyDecor,
  drawSaveInfo,
  drawTitle,
  drawTrack,
  HOME,
} from './draw/home.ts';
import { drawRecordsPanel, type RecordRow } from './draw/records.ts';
import { text, type Layer } from './draw/kit.ts';
import { backdrop } from './draw/ornament.ts';
import { drawSettingsPanel, type SettingRow } from './draw/settings.ts';
import type { ScreenSocket } from './connection.ts';

const M = S.menu;
const RULES = HouseRulesConfigSchema.shape;
const TIMEOUTS = [20, 30, 45] as const;

const next = <T>(all: readonly T[], now: T): T => all[(all.indexOf(now) + 1) % all.length] ?? now;
/** 現在這個階段播的曲名 */
const trackName = (v: PublicView) => manifest.music.find((m) => m.id === musicFor(v))?.name ?? '';
const pregame = (v: PublicView) => v.phase === 'LOBBY' || v.phase === 'RESUME_LOBBY';

interface Deps {
  socket: ScreenSocket | null;
  audio: () => AudioSettings;
  camera: { prefs: () => CameraPrefs; set: (change: Partial<CameraPrefs>) => void };
  rerender: () => void;
  warn: (message: string) => void;
}

export function createMenu(deps: Deps) {
  /** 停在首頁；一旦選了或遊戲開始就離開 */
  let home = true;
  let settings = false;
  let confirmNew = false;
  let confirmLeave = false;
  /** 已按離開遊戲，等伺服器回到開局前 */
  let leaving = false;
  let records: { players: RecordRow[] | null; page: number } | null = null;
  deps.socket?.on('S2C_RECORD_BOARD', ({ players }) => {
    if (!records) return;
    records = { players, page: 0 };
    deps.rerender();
  });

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
  const quit = () => {
    window.close();
    // 桌面版會直接關掉；瀏覽器不讓網頁關閉使用者自己開的分頁，還在就請人動手
    setTimeout(() => deps.warn(M.quitByHand), 300);
  };
  const openSettings = go(() => ((settings = true), (confirmLeave = false)));
  const leave = go(() => {
    if (!confirmLeave) return void (confirmLeave = true);
    settings = false;
    leaving = true;
    send('C2S_HOST_RETURN_LOBBY', {});
  });
  const openRecords = go(() => {
    records = { players: null, page: 0 };
    send('C2S_LIST_RECORDS', {});
  });

  function drawHome(layer: Layer, v: PublicView): void {
    drawTitle(layer);
    const saved = v.phase === 'RESUME_LOBBY';
    const { x, menuY, step } = HOME;
    const row = (i: number) => ({ x, y: menuY + i * step, w: 560, h: 68 });
    const newGame = go(() => {
      // 有未完成的存檔時要按兩次
      if (saved && !confirmNew) return void (confirmNew = true);
      if (saved) send('C2S_HOST_DISCARD_RESUME', {});
      home = false;
      confirmNew = false;
    });
    // 寶石按鈕固定在最下面：有存檔是接續，沒有就是開新局
    const first = saved ? 1 : 0;
    const gem = { x, y: menuY + (first + 3) * step + 36, w: 440, h: 104 };
    if (saved) {
      const label = confirmNew ? M.confirmNew : M.newGame;
      button(layer, row(0), label, newGame, { kind: 'text', lit: confirmNew });
    }
    button(layer, row(first), M.records, openRecords, { kind: 'text' });
    button(layer, row(first + 1), M.settings, openSettings, { kind: 'text' });
    button(layer, row(first + 2), M.quit, quit, { kind: 'text' });
    if (saved) {
      const save = v.lobby?.resumable[0];
      button(
        layer,
        gem,
        M.continue,
        go(() => (home = false)),
        {
          kind: 'gem',
          size: F.name,
          ...(save && { sub: M.saveSub(save.round, save.nicknames.length) }),
        },
      );
      if (save) drawSaveInfo(layer, save, gem.y + gem.h + 36);
    } else button(layer, gem, M.newGame, newGame, { kind: 'gem', size: F.name });
    drawKeyHints(layer);
    drawTrack(layer, trackName(v));
  }

  /** 大廳與集結畫面右下角的「返回首頁」與主要動作 */
  function drawActions(layer: Layer, v: PublicView): void {
    const lobby = v.phase === 'LOBBY';
    const back = lobby ? { x: 1120, y: 872, w: 260, h: 60 } : { x: 1120, y: 958, w: 260, h: 72 };
    const act = lobby ? { x: 1120, y: 743, w: 380, h: 96 } : { x: 1412, y: 958, w: 408, h: 72 };
    button(
      layer,
      back,
      M.back,
      go(() => ((home = true), (confirmNew = false))),
    );
    const saveId = v.lobby?.resumable[0]?.saveId;
    if (v.phase === 'RESUME_LOBBY') {
      if (saveId)
        button(layer, act, M.resume, () => send('C2S_HOST_RESUME_SAVE', { saveId }), {
          kind: 'gem',
          size: F.number,
        });
    } else
      button(layer, act, M.start, () => send('C2S_HOST_START_GAME', {}), {
        kind: v.lobby?.canStart ? 'gem' : 'blocked',
        size: F.number,
      });
  }

  function drawSettings(layer: Layer, v: PublicView): void {
    const audio = deps.audio();
    const setVolume = (d: number) => () =>
      send('C2S_HOST_SET_AUDIO', { master: Math.min(100, Math.max(0, audio.master + d)) });
    const rows: SettingRow[] = [
      {
        label: M.sound,
        value: audio.muted ? S.muted : M.on,
        at: audio.muted ? 1 : 0,
        count: 2,
        onClick: () => send('C2S_HOST_SET_AUDIO', { muted: !audio.muted }),
      },
      cameraRow('follow', M.cameraFollow),
      cameraRow('reduced', M.reducedMotion),
      ...(v.phase === 'LOBBY' ? ruleRows(v.houseRules) : []),
    ];
    drawSettingsPanel(layer, {
      volume: audio.master,
      quieter: setVolume(-10),
      louder: setVolume(10),
      rows,
      note: v.phase === 'LOBBY' ? '' : M.rulesLocked,
      ...(v.game &&
        !v.game.result && {
          leave: {
            label: confirmLeave ? M.confirmLeave : M.leave,
            onClick: leave,
          },
        }),
      close: go(() => (settings = false)),
    });
  }

  /** 鏡頭設定只影響這台大螢幕，不經過伺服器 */
  function cameraRow(key: keyof CameraPrefs, label: string): SettingRow {
    const on = deps.camera.prefs()[key];
    return {
      label,
      value: on ? M.on : M.off,
      at: on ? 0 : 1,
      count: 2,
      onClick: go(() => deps.camera.set({ [key]: !on })),
    };
  }

  function ruleRows(hr: HouseRulesConfig): SettingRow[] {
    const cycle = <K extends 'penaltyTheme' | 'roleMode' | 'decisionTimeoutSec'>(
      key: K,
      all: readonly HouseRulesConfig[K][],
      label: string,
      value: string,
    ): SettingRow => ({
      label,
      value,
      at: all.indexOf(hr[key]),
      count: all.length,
      onClick: () =>
        send('C2S_HOST_UPDATE_LOBBY', { houseRules: { ...hr, [key]: next(all, hr[key]) } }),
    });
    const role = hr.roleMode === 'PICK' ? S.roleModePick : S.roleModeRandom;
    const theme = S.penaltyTheme[hr.penaltyTheme] ?? '';
    return [
      cycle('penaltyTheme', RULES.penaltyTheme.options, S.rowDrink, theme),
      cycle('roleMode', RULES.roleMode.options, S.rowRoleMode, role),
      cycle('decisionTimeoutSec', TIMEOUTS, S.rowTimeout, S.timeoutSec(hr.decisionTimeoutSec)),
    ];
  }

  return {
    /** 先鋪開局前各頁的底圖；畫首頁時回傳 true，場景不再畫大廳 */
    home(layer: Layer, v: PublicView): boolean {
      // 結算頁按「回到標題」後，要等伺服器回到大廳才看得到首頁
      if (!pregame(v) && !v.game?.result) home = false;
      else if (leaving) [home, leaving] = [true, false];
      if (!deps.socket || !pregame(v)) return false;
      backdrop(layer);
      if (!home) {
        if (v.phase === 'LOBBY') {
          drawLobbyDecor(layer);
          drawTrack(layer, trackName(v));
        }
        return false;
      }
      drawHome(layer, v);
      if (settings) drawSettings(layer, v);
      if (records)
        drawRecordsPanel(layer, {
          ...records,
          turn: (page) => go(() => (records = records && { ...records, page }))(),
          close: go(() => (records = null)),
        });
      return true;
    },
    /** ↑↓ 選、Enter 按、Esc 退一步：關設定、取消確認、從大廳回首頁 */
    key(key: string): void {
      if (key !== 'Escape') return pressKey(key);
      if (settings) settings = false;
      else if (records) records = null;
      else if (confirmNew) confirmNew = false;
      else home = true;
      deps.rerender();
    },
    /** 蓋在其他畫面上的按鈕與設定面板。fixture 模式沒有伺服器，不畫 */
    overlay(layer: Layer, v: PublicView): void {
      if (!deps.socket) return;
      if (pregame(v)) drawActions(layer, v);
      if (v.paused) {
        const box = L.pausePanel;
        const r = { x: L.width / 2 - 200, y: box.y + 318, w: 400, h: 84 };
        button(layer, r, M.unpause, () => send('C2S_HOST_PAUSE', { paused: false }), {
          kind: 'gem',
          size: F.number,
        });
      }
      if (v.game?.result) {
        button(
          layer,
          { x: 542, y: 932, w: 340, h: 84 },
          M.again,
          () => send('C2S_HOST_START_GAME', {}),
          {
            kind: 'gem',
            size: F.number,
          },
        );
        button(layer, { x: 910, y: 942, w: 280, h: 64 }, M.toTitle, () => {
          home = true;
          send('C2S_HOST_RETURN_LOBBY', {});
        });
        text(layer, 1218, 974, M.hostChooses, {
          size: F.body,
          color: colors.goldMuted,
          origin: [0, 0.5],
        });
      }
      // 五人以上時左欄被玩家卡排滿，改在右下回合資訊的空角放齒輪
      if (v.game && !v.game.result && v.game.players.length > 4) {
        const corner = { x: L.column.rightX + 12, y: L.footer.bottom - 56, w: 48, h: 48 };
        button(layer, corner, M.settings, openSettings, { kind: 'gear' });
      } else {
        const inset = pregame(v) || v.game?.result ? 40 : 0;
        const corner = { x: L.safe + inset, y: L.safe + inset / 2, w: 168, h: 56 };
        button(layer, corner, M.settings, openSettings);
      }
      if (settings) drawSettings(layer, v);
    },
  };
}
