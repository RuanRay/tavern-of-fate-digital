# 模組：screen-client（大螢幕）

**路徑**：`apps/screen-client`｜**依賴**：protocol、catalog、ui-tokens（**禁止 game-rules**）｜**技術**：Phaser 4（鎖定確切版本）

## 職責
- 顯示全場公開資訊：棋盤、玩家 HUD、黑市、星座、月相、聖物、喝酒提示。
- 依伺服器送來的 `VisualAction` 演出腳本播放動畫；播完送 `C2S_SCRIPT_ACK`。
- 不接受玩家輸入（電視可能沒有滑鼠）；大螢幕上的按鈕只是房主操作的捷徑。

## 特別注意
- **Phaser 4 不等於 Phaser 3**：不確定的 API 查 `node_modules/phaser/types/phaser.d.ts`，不憑記憶（CLAUDE.md §5）。
- 狀態一律從 `S2C_VIEW` 取得；不要自己累加數值。演出期間收到的新狀態排隊，演完再套用。
- 測試模式支援「跳過演出」以便截圖。

## 驗收
- 每個畫面任務附 1920×1080 截圖；公開數值字高 ≥ 36 px。
- 演出中斷線重連不會卡住（直接跳到最新狀態）。
