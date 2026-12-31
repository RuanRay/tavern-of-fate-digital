/**
 * 大螢幕版面尺寸（1920×1080 邏輯座標，8 px 網格）。來源：規格書 §11.3、UI 規範第 3 節。
 */
export const screenLayout = {
  width: 1920,
  height: 1080,
  /** 電視安全區：重要文字與數值不得進入 */
  safe: 48,
  /** size 含底圖的外框；格圈從 inset 開始，每格 tile（示意圖 Main） */
  board: { x: 480, y: 60, size: 960, inset: 34, tile: 112, perSide: 8 },
  card: { width: 384, height: 264, gap: 16, padding: 24 },
  /** 左右 HUD 欄 X 起點；玩家卡區 Y 48～872 */
  column: { leftX: 48, rightX: 1488, top: 48, bottom: 872 },
  /** 左下事件紀錄、右下回合資訊：Y 888～1032 */
  footer: { top: 888, bottom: 1032 },
  /** 玩家卡狀態標籤最多幾個，其餘以 +N 表示 */
  maxTags: 3,
  /** 公告橫幅：畫面上方置中，出現一段時間後收起 */
  notice: { width: 860, y: 60, ms: 8000, max: 3, reportMs: 2000 },
  /** 暫停面板 */
  pausePanel: { x: 610, y: 340, w: 700, h: 360 },
  /** 事件紀錄顯示筆數 */
  logLines: 3,
  /** 事件紀錄顯示多久後淡出 */
  logMs: 8000,
  /** 房主調整音量時右上角圖示顯示多久（§11.5） */
  volumeMs: 1500,
} as const;

/** 大螢幕字級（px）：內文 ≥ 22、數值 ≥ 28、生命／醉意／晶石 ≥ 36（目前 44） */
export const screenFontSize = {
  body: 22,
  label: 24,
  number: 28,
  stat: 44,
  name: 36,
  title: 40,
  /** 開機畫面的連線狀態 */
  status: 48,
  pin: 120,
} as const;
