# CLAUDE.md：《命運酒館》數位版

> 這份檔案放在程式碼倉庫根目錄。每個 AI agent 開工前必讀。
> 子資料夾（例如 `packages/game-rules/CLAUDE.md`）可以放更細的規則，但不得與本檔衝突。

## 1. 專案一句話

3～6 人同一客廳的派對桌遊：一台電腦接電視當大螢幕（Phaser 4），每人用手機瀏覽器當控制器（Vue 3），一台 Node.js 權威伺服器（Socket.IO）負責全部規則。

## 2. 資料來源的優先順序

遇到衝突時，依序以前者為準；發現衝突**不要自己決定**，停下來回報。

1. 設計文件 `docs/rules/命運酒館_設計文件_最終版_修訂1.docx`（遊戲規則唯一來源）
2. `docs/rules/印刷清單.csv`（卡牌種類與張數唯一來源）
3. 技術規格書 `docs/spec/命運酒館_數位化技術規格書_v2.8.md`
4. 本次任務的任務卡（`docs/tasks/`）；開工前先讀 `docs/tasks/00_實作AI守則.md` 與 `01_驗收總表.md`
5. 現有程式碼

規格書沒寫、設計文件也沒寫的規則行為，一律視為**需要人類決定**，不得自行發明。

## 3. 絕對禁止（違反即退回）

1. **不得為了讓測試通過而修改測試**。以下檔案只有在任務卡明確寫出「允許修改」時才能動：
   - `packages/game-rules/test/scenarios/**`（規則情境測試）
   - `packages/game-rules/src/invariants.ts`（不變量）
   - `packages/protocol/src/**`（通訊合約，見 §6）
   - `packages/catalog/data/**/*.source.json`（卡面原文）
2. 不得跳過、停用、`.skip`、`.only`、`@ts-ignore`、`eslint-disable`、`as any` 來繞過錯誤。真的需要時，在任務回報中說明原因，交給人類決定。
3. 不得在客戶端（`screen-client`、`mobile-controller`）計算任何規則。客戶端只顯示伺服器給的資料與 `legalTargets`。
4. 不得把私有資料（手牌、盲蓋大牌、騙子骰點數、亂數種子）放進公開投影或日誌。
5. 規則引擎內不得使用 `Math.random()`、`Date.now()`、`setTimeout`、Promise 或任何 I/O。亂數只能來自 `state.rng`。
6. 不得新增第三方套件，除非任務卡允許；需要時先在回報中提出理由。
7. 不得修改 `pnpm-lock.yaml` 中既有套件的版本（新增已核准套件時除外）。
8. 不得刪除或改寫 git 歷史、不得直接推送到 `main`。

## 4. 技術棧與版本（鎖定）

| 項目       | 版本                                                                                      | 備註                                 |
| ---------- | ----------------------------------------------------------------------------------------- | ------------------------------------ |
| Node.js    | 22 LTS                                                                                    |                                      |
| 套件管理   | pnpm workspace + Turborepo                                                                |                                      |
| TypeScript | 5.x，`strict: true`、`noUncheckedIndexedAccess: true`、`exactOptionalPropertyTypes: true` |                                      |
| Phaser     | **4.x，鎖定確切版本**（撰寫時最新 4.3.0）                                                 | 見 §5                                |
| Socket.IO  | 4.x（撰寫時 4.8.x）                                                                       | 伺服器與 `socket.io-client` 版本一致 |
| Vue        | 3.5.x + Tailwind CSS                                                                      | 手機端                               |
| 校驗       | Zod                                                                                       | 卡表與網路輸入                       |
| 跨局資料   | Node 內建 `node:sqlite`（不支援時改 `better-sqlite3`）                                    | 只在 game-server 的 storage 模組使用 |
| 測試       | Vitest（單元／情境）、Playwright（端對端）                                                |                                      |
| 桌面打包   | Electron（**階段 4 才建立**，之前不要碰）                                                 |                                      |

版本在 `package.json` 一律寫**確切版本**（不加 `^`、`~`）。

## 5. Phaser 4 特別注意

AI 的訓練資料以 Phaser 3 為主，Phaser 4 有不相容的地方。寫大螢幕程式碼時：

1. 不確定 API 時，查 `node_modules/phaser/types/phaser.d.ts` 與 `node_modules/phaser/changelog/`，**以型別檔為準**，不要憑記憶。
2. 編譯通過不代表畫面正確；每個場景變更都要附 Playwright 截圖（見 `04_驗證與測試規範.md`）。
3. 渲染相關問題（濾鏡、特效、遮罩、管線）先查官方 v3→v4 遷移說明，再動手。
4. 不使用 Phaser 的物理引擎、不使用 Spine、不寫自訂 shader（第一版範圍外）。

## 6. 架構規則

### 套件依賴方向（由 `dependency-cruiser` 在 CI 檢查）

```
protocol, catalog, ui-tokens   ← 不依賴任何內部套件
game-rules                     ← protocol, catalog
game-server, simulator         ← game-rules（以及其依賴）
screen-client, mobile-controller ← protocol, catalog, ui-tokens（禁止 game-rules）
```

### 規則引擎

- 核心介面：`applyAction(state, action) → { state, events }`，純函式，不修改輸入。
- 需要玩家回應時寫入 `state.pending`，剩下的效果留在 `state.effectStack`，然後返回。
- `GameState` 必須能 `JSON.stringify` 後完整還原（不變量 INV-08）。
- 每張卡牌的位置以 `CardZone` 記錄，每張牌恰在一個區（INV-01）。

### 通訊

- 客戶端送出 `socket.emit('C2S_ACTION', { clientMsgId, payload }, ack)`，伺服器以 `CommandResult` 回條。
- 伺服器每次狀態變動送 `S2C_VIEW`（該連線可見的完整投影），不送補丁。
- 所有網路輸入先經 Zod 校驗，再進引擎。

### 資料儲存

- 所有檔案與 SQLite 存取只能經過 `game-server` 的 `storage` 模組；規則引擎與前端不得直接讀寫。
- 資料目錄一律由設定取得（MVP：`data/`；Electron：`userData/data`），不得寫死路徑，也不得寫進安裝目錄。
- 改資料表結構必須附遷移腳本並更新 `schema_version`。

### 合約凍結

`packages/protocol` 與 `packages/catalog` 的型別是各模組的共同合約。它們在階段 1 開頭先完成並凍結，之後只能透過「合約變更任務」修改（見 `01_開發流程.md` §5）。

## 7. 程式風格

- 檔名 kebab-case；型別 PascalCase；常數 UPPER_SNAKE_CASE。
- 使用者看得到的文字一律繁體中文，集中在 `ui-tokens/strings`，不寫死在元件裡。
- 程式碼註解用繁體中文或英文皆可；卡牌檔頭的原文必須保留繁體中文。
- 不寫「以後再處理」的空實作。做不完就在回報中列出，不要留 `TODO` 假裝完成。
- 函式超過 60 行、檔案超過 400 行時優先拆分。

## 8. 常用指令

```bash
pnpm install
pnpm dev                 # 同時啟動 game-server（3000）、大螢幕（5173）、手機（5174）；終端機會印出網址
pnpm test                # 全部 Vitest
pnpm --filter @tavern/game-rules test -- -t "<測試名稱>"   # 只跑指定測試
pnpm typecheck
pnpm lint
pnpm depcheck            # 套件依賴方向
pnpm build               # 建置兩個前端；之後 NODE_ENV=production pnpm --filter @tavern/game-server start 由伺服器同源提供頁面
pnpm check               # 合併前全套：typecheck + lint + format + guard + test + depcheck
pnpm guard               # 禁用寫法與測試數下限（scripts/test-baseline.json）
pnpm sim --per 250       # 模擬器 3～6 人各 250 局
# 以下在對應任務完成後才有：
pnpm sim --games 1000    # 模擬器（P1-16 起，之後加入 pnpm check）
pnpm sim --replay <log.json>   # 重播（P1-16 起）
pnpm e2e                 # Playwright（P2-15 起）
```

## 8.1 Claude Code 自訂指令與 hooks

- `/task <編號>`：依任務卡開工；`/verify`：完成前完整驗證並回報。
- 編輯受保護檔案會被 hook 直接擋下。被擋時停下來回報，**不得改用 shell 指令或其他方式繞過**。
- 每次編輯後 hook 會自動跑 ESLint；看到錯誤就修正，不得以註解停用規則。

## 9. 回報格式

每個任務結束時回報：

1. 做了什麼（對應任務卡的驗收項目逐條打勾）。
2. `pnpm check` 的結果（貼最後幾行）。
3. 沒做完或不確定的地方，以及需要人類決定的問題。
4. 若碰到規則疑義：引用設計文件原文與規格書章節。

## 10. 遇到這些情況要停下來問

- 設計文件與規格書衝突，或兩者都沒寫。
- 需要修改受保護檔案（§3.1）或合約（§6）。
- 同一個錯誤修了 3 次仍失敗。
- 模擬器出現死鎖或不變量違反，且原因不在本任務範圍內。
