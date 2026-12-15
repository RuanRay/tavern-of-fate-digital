# 模組：mobile-controller（玩家手機）

**路徑**：`apps/mobile-controller`｜**依賴**：protocol、catalog、ui-tokens（**禁止 game-rules**）｜**技術**：Vue 3.5 + Tailwind CSS

## 職責
- 加入、大廳、房規設定（房主）、隱私手牌、所有決策面板、反應道具偏好、對決回報與裁決、斷線體驗、規則速查與卡牌圖鑑。

## 規則
- 畫面只依 `S2C_VIEW` 的 `privateView` 與 `DecisionRequest` 呈現；可用道具、合法目標全部來自伺服器。
- 送出動作時產生 `clientMsgId`，等 ack；未收到 ack 前按鈕維持鎖定。
- 假設隨時斷線（iOS 鎖屏、切 App）；不依賴 Wake Lock、`navigator.vibrate`。
- 使用者看得到的文字來自 `ui-tokens/strings`；卡牌說明使用卡表原文。

## 驗收
- Playwright：WebKit（390×844）、Chromium（412×915、360×800）截圖。
- 觸控目標 ≥ 44 px；單手可操作。
- 斷網 5 秒恢復後回到最新畫面。
