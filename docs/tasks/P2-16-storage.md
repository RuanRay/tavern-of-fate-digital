# P2-16 storage 模組：資料目錄、存檔 meta、保留天數、啟動清理

- **模組**：game-server
- **依賴**：P2-01
- **需求編號**：RES-07～09（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
所有檔案存取集中於 storage 模組；實作保留天數與啟動清理、存檔清單與刪除訊息。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §13.7（資料目錄、存檔保留與刪除）
- `apps/game-server/src/data-dir.ts`

## 輸入輸出合約
`Storage` 介面：`listSaves()`、`readSave(id)`、`writeSnapshot()`、`appendAction()`、`deleteSaves(ids)`、`setRetention(days|null)`、`cleanup(now)`。`C2S_HOST_LIST_SAVES`／`C2S_HOST_DELETE_SAVE`／`C2S_HOST_SET_RETENTION` → `S2C_SAVE_LIST`。

## 做法限制
- 資料目錄只能從設定取得；測試用暫存目錄。
- 進行中的存檔不可刪。
- 清理以 `meta.updatedAt` 判斷，`now` 由參數傳入以便測試。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 預設保留 90 天：91 天前的存檔在啟動清理時刪除，89 天的保留。
- [ ] A2 保留設「永久」→ 不刪。
- [ ] A3 刪除進行中的存檔 → 拒絕。
- [ ] A4 非房主列出或刪除 → `FORBIDDEN`。
- [ ] A5 程式其他地方沒有 `fs` 引用（測試以 grep 檢查 `apps/game-server/src` 除 storage 外不含 `node:fs`）。
- [ ] 共同門檻 G1～G9 全部通過（`01_驗收總表.md` §1）
- [ ] 回報附 `pnpm guard --count` 輸出（測試數下限由人類合併後調高）

## 驗證指令
```bash
pnpm check
pnpm sim --per 250
```

## 允許修改的檔案
- `apps/game-server/src/**`
- `apps/game-server/test/**`

## 核准套件
無。需要新套件時停下來回報理由。

## 允許修改的受保護檔案
無

## 不在範圍內
- SQLite（P2-17）

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
