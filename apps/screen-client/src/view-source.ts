/**
 * 畫面資料來源：正常時來自伺服器的 S2C_VIEW；網址帶 ?fixture=<名稱> 時改讀
 * packages/protocol/fixtures 的範例投影（截圖與端對端測試用，P1-38）。
 */
import type { AudioSettings, ServerToClientEvents } from '@tavern/protocol';
import { connectScreen, type ScreenSocket } from './connection.ts';

export type ViewMsg = Parameters<ServerToClientEvents['S2C_VIEW']>[0];
type Listener = (msg: ViewMsg) => void;
export type ScriptMsg = Parameters<ServerToClientEvents['S2C_EXECUTE_SCRIPT']>[0];
export type ConnState = 'connecting' | 'connected' | 'error' | 'disconnected';

declare global {
  interface Window {
    /** 只在 fixture 模式提供：端對端測試直接送一份投影進來 */
    __tavernView?: (msg: ViewMsg) => void;
    /** 只在 fixture 模式提供：直接送一段演出腳本 */
    __tavernScript?: (msg: ScriptMsg) => void;
    /** 只在 fixture 模式提供：直接送一份音量設定 */
    __tavernAudio?: (audio: AudioSettings) => void;
  }
}

// 只在 fixture 模式才載入（各自獨立的 chunk）
const FIXTURES = import.meta.glob<{ default: unknown }>(
  '../../../packages/protocol/fixtures/{view,duel}-*.json',
);

const mark = (key: string, value: string) => (document.body.dataset[key] = value);

export interface ViewSource {
  socket: ScreenSocket | null;
  onView: (fn: Listener) => void;
  onConn: (fn: (s: ConnState) => void) => void;
  onScript: (fn: (msg: ScriptMsg) => void) => void;
  onAudio: (fn: (audio: AudioSettings) => void) => void;
  /** 校正過時差的伺服器時間 */
  serverNow: () => number;
}

export function openViewSource(): ViewSource {
  const listeners: Listener[] = [];
  let last: ViewMsg | null = null;
  const emit = (msg: ViewMsg) => {
    last = msg;
    for (const fn of listeners) fn(msg);
  };
  // 晚訂閱的人（場景在字型載入後才建立）立刻收到最近一份投影
  const onView = (fn: Listener) => {
    listeners.push(fn);
    if (last) fn(last);
  };
  // 伺服器一連上就送音量，可能早於場景訂閱：同樣記住最近一份
  let audio: AudioSettings | null = null;
  let audioListener: (a: AudioSettings) => void = () => undefined;
  const emitAudio = (a: AudioSettings) => audioListener((audio = a));
  const onAudio = (fn: (a: AudioSettings) => void) => {
    audioListener = fn;
    if (audio) fn(audio);
  };
  const fixture = new URLSearchParams(location.search).get('fixture');
  if (fixture) {
    window.__tavernView = emit;
    window.__tavernAudio = emitAudio;
    const onScript = (fn: (msg: ScriptMsg) => void) => void (window.__tavernScript = fn);
    const load = FIXTURES[`../../../packages/protocol/fixtures/${fixture}.json`];
    void (async () => {
      if (!load) return mark('fixture', 'missing');
      const publicView = (await load()).default as ViewMsg['publicView'];
      emit({ stateVersion: 1, publicView });
    })();
    const onConn = () => undefined;
    return { socket: null, onView, onConn, onScript, onAudio, serverNow: Date.now };
  }

  const socket = connectScreen();
  const connListeners: ((s: ConnState) => void)[] = [];
  let state: ConnState = 'connecting';
  const conn = (s: ConnState) => {
    state = s;
    // data-connection 供端對端測試判斷（Phaser 畫在 canvas 上，無法讀文字）
    mark('connection', s);
    for (const fn of connListeners) fn(s);
  };
  let clockOffset = 0;
  socket.on('S2C_SERVER_INFO', ({ serverTime }) => {
    clockOffset = serverTime - Date.now();
    conn('connected');
  });
  socket.on('connect_error', () => conn('error'));
  socket.on('disconnect', () => conn('disconnected'));
  socket.on('S2C_VIEW', emit);
  socket.on('S2C_AUDIO_SETTINGS', emitAudio);
  return {
    socket,
    onView,
    onAudio,
    serverNow: () => Date.now() + clockOffset,
    onScript: (fn) => void socket.on('S2C_EXECUTE_SCRIPT', fn),
    onConn: (fn) => {
      connListeners.push(fn);
      fn(state);
    },
  };
}
