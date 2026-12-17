/** 手機的介面文字（任務 P2-07：加入、大廳、年齡提醒、角色）。 */
export const mobileStrings = {
  roomNo: (pin: string, isHost: boolean) => `${isHost ? '房主・' : ''}房間 ${pin}`,
  noReply: '伺服器沒有回應，請再試一次',
  seatRevoked: {
    KICKED: '你已被請離座位，可以重新加入',
    TAKEOVER: '這個座位已由另一支手機接手',
  },
  resumeWaiting: '有上次未完成的遊戲，等房主決定是否接續',
  gameRunning: '遊戲已經開始，請看大螢幕',
  lookUp: '抬頭看大螢幕',

  joinTitle: '加入酒館',
  roomPin: '房間 PIN',
  roomPinNote: '（掃 QR Code 會自動填入）',
  nickname: '暱稱',
  nicknameHint: (max: number) => `大螢幕會顯示這個名字，最多 ${max} 個字`,
  seatPin: '座位 PIN',
  seatPinNote: '（自己設 4 位數）',
  seatPinHint: '換手機或斷線找回座位時要用，請記住',
  join: '加入',
  needPin: (label: string, n: number) => `${label} 還差 ${n} 位數`,
  needNickname: '請輸入暱稱',

  ageTitle: '開局前提醒',
  ageBadge: '18+',
  ageLines: [
    '本局懲罰模式為「喝酒」。',
    '參加者須年滿 18 歲。',
    '請適量飲酒，不舒服可以隨時改喝水，',
    '喝酒後請勿開車。',
  ],
  ageNote: '不喝酒的話，可以請房主改成「無酒精」或「純桌遊」；醉意與斷片規則不變。',
  ageConfirm: '我已滿 18 歲，進入酒館',

  lobbyTitle: '等待開局',
  lobbyRandom: '座位順序與角色都在開局時隨機決定',
  lobbyPick: '座位順序在開局時隨機決定',
  joined: (n: number, max: number) => `已加入 ${n}／${max}`,
  you: (name: string) => `${name}（你）`,
  host: '房主',
  ready: '準備好了',
  offline: '離線',
  start: '開始遊戲',
  rulesTitle: '房規',
  rulesSummary: (theme: string, sec: number, games: number) =>
    `懲罰：${theme}・決策時限 ${sec} 秒・小遊戲 ${games} 種`,
  theme: {
    ALCOHOL_STANDARD: '喝酒',
    NON_ALCOHOL_PARTY: '無酒精',
    PURE_BOARDGAME: '純桌遊',
  },
  soberNote: {
    NON_ALCOHOL_PARTY: '本局不喝酒：輪到要喝時，改喝一口飲料或做一個小懲罰。',
    PURE_BOARDGAME: '本局不喝酒：醉意只在遊戲裡計算，不用真的喝。',
  },

  roleDrawn: '命運替你抽到',
  roleOwn: '你的角色',
  roleStats: (seat: number, hp: number, crystals: number) =>
    `${seat} 號座位・生命 ${hp}・晶石 ${crystals}`,
  talent: '天賦（一直有效）',
  skill: '技能（每圈 1 次，經過或停在起點重置）',
  named: (name: string, text: string) => `${name}：${text}`,
  skillLine: (line: string) => `發動技能時要喊出台詞「${line}」，被抓到忘記說就喝 1。`,
} as const;
