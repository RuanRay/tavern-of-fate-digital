/**
 * 介面共用的色彩、字型與文字。使用者看得到的文字一律放這裡（CLAUDE.md §7）。
 * 色彩依規格書 §11.6 視覺規範；用法規則（60-30-10、發光限制、文字對比）見 docs/UI規範/。
 */
export const colors = {
  /** 60 基底 */
  stage: '#06090d',
  panel: '#262f38',
  parchment: '#f3ebd6',
  ink: '#1e1610',
  /** 街區色底上的文字一律純白（UI 規範第 2 節） */
  white: '#ffffff',
  /** 30 輔助 */
  bronze: '#965f15',
  stainedGold: '#c8a252',
  streetCups: '#2e6f7e',
  streetSwords: '#7a4978',
  streetCoins: '#587a56',
  streetWands: '#8c6d46',
  /** 10 強調：只給「現在要看的那一個」 */
  focusGold: '#f2d279',
  /** 狀態色：只用於數值與狀態標示，不做大面積底色 */
  ghost: '#7fbfae',
  dying: '#d9776b',
  /** 瀕死紅的文字版：原色在面板上對比只有 4.4（UI 規範第 2 節） */
  dyingText: '#db7e73',
  blackout: '#a98bc4',
  crystal: '#86aecf',
  drunk: '#d9a441',
  reviving: '#9fe0cf',
  /** 羊皮紙上的格子名稱 */
  blessText: '#6b430e',
  dangerText: '#8e2f3a',
  /** 行動玩家卡 */
  activeFrame: '#d9b45a',
  activeCardTop: '#3b2e1a',
  activeCardBottom: '#1c150e',
  /** 連線狀態（規格書 §11.6 未列，沿用開啟包暫定值） */
  online: '#7fa07a',
  reconnecting: '#e0c040',
  offline: '#888888',
  /** 標題、大廳與選單的底色漸層、燙金與細線（docs/UI示意 Title、Kit） */
  stageLift: '#18212a',
  stageMid: '#0b1016',
  panelDeep: '#10161c',
  goldLight: '#f7e3a1',
  goldWarm: '#e9c46a',
  goldDeep: '#8a5a12',
  goldLine: '#8a6a2a',
  muted: '#a3adb8',
  /** 主畫面（docs/UI示意 Main）：卡片底、次要金字、羊皮紙上的綠字、藍字與一般格名 */
  cardTop: '#1e2730',
  cardBottom: '#12181f',
  goldMuted: '#b3a17c',
  parchmentDeep: '#e6d3a8',
  uprightText: '#3f6b3c',
  /** 深色面板上的正面效果字 */
  uprightLight: '#9dbf8e',
  priceText: '#2f4f6f',
  plainText: '#5e4c36',
} as const;

/** 角色代表色（UI 規範第 2 節）：座號、頭像框、擁有者標記；text 是底上用字 */
export const roleColors = {
  TEMPLAR: { fill: '#9fb2c6', text: colors.ink },
  RANGER: { fill: '#8fa14b', text: colors.ink },
  PRIEST: { fill: '#ede6d6', text: colors.ink },
  BARD: { fill: '#e07b39', text: colors.ink },
  MERCHANT: { fill: '#8a5a44', text: colors.white },
  GAMBLER: { fill: '#4a6fb5', text: colors.white },
} as const;

/** 命運之輪的彩繪玻璃：四街區色的深淺各一 */
export const glassColors = [
  '#2e6f7e',
  '#6e4a82',
  '#4e7a5a',
  '#7a5e3a',
  '#3e8a8c',
  '#5a3f6e',
  '#3f6650',
  '#8c6d46',
] as const;

/** 字型：全部打包進安裝檔，離線可用（規格書 §11.6）。 */
export const fonts = {
  body: '"LXGW WenKai TC", "Noto Serif TC", serif',
  screenNumber: '"Cinzel", "LXGW WenKai TC", serif',
} as const;

export const strings = {
  gameTitle: '命運酒館',
  connected: '已連線',
  connecting: '連線中…',
  disconnected: '連線中斷，正在重新連線',
  screenWaiting: '等待玩家加入',
  mobileWelcome: '歡迎來到霧鐘鎮的命運酒館',
} as const;

export { screenLayout, screenFontSize } from './layout.ts';
export { screenStrings } from './strings/screen.ts';
export { mobileStrings } from './strings/mobile.ts';
export { TILE_TEXTS } from './strings/tiles.ts';
export * from './art.ts';
