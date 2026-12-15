# 模組：game-server（權威伺服器）

**路徑**：`apps/game-server`｜**依賴**：game-rules、protocol、catalog｜**技術**：Node.js 22 + Socket.IO 4

## 職責
- 連線、房間 PIN、`sessionToken`、`screenKey`、權限表。
- 動作管線：Zod 校驗 → 權限 → `clientMsgId` 去重 → 引擎 → 投影 → 外洩檢查 → 對每個連線送 `S2C_VIEW`；以 `CommandResult` 回條。
- 演出腳本產生與 `C2S_SCRIPT_ACK` 等待、決策倒數計時（計時器在伺服器，到期時送系統動作進引擎）。
- 存檔、還原、換機接管、房主暫代、撤銷。
- 提供手機與大螢幕的靜態頁面；大廳連線自我檢查。
- `storage` 模組：資料目錄、單局存檔檔案、存檔保留與清理、SQLite 跨局資料與遷移（§13.7）。

## 不負責
- 規則判定（一律交給 game-rules）。伺服器不得自己算合法目標或改狀態。

## 驗收
- `04_驗證與測試規範.md` §7 協定測試全過。
- 亂資料（fast-check）不讓伺服器崩潰。
- 斷線重連 3 秒內收到最新 `S2C_VIEW`。
