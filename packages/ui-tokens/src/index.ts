/** 介面共用的色彩與文字。使用者看得到的文字一律放這裡（CLAUDE.md §7）。 */
export const colors = {
  night: '#14101f',
  parchment: '#f3e6c8',
  gold: '#d4a64a',
  wine: '#7a1f3d',
  hp: '#d9534f',
  drunk: '#e0a030',
  crystal: '#5bc0de',
  soulfire: '#9b6bd6',
  online: '#3cb371',
  reconnecting: '#e0c040',
  offline: '#888888',
} as const;

export const strings = {
  gameTitle: '命運酒館',
  connected: '已連線',
  connecting: '連線中…',
  disconnected: '連線中斷，正在重新連線',
  screenWaiting: '等待玩家加入',
  mobileWelcome: '歡迎來到霧鐘鎮的命運酒館',
} as const;
