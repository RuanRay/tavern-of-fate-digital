# P2-18 手機：存檔管理（房主）、我的戰績、刪除戰績

- **模組**：mobile-controller
- **依賴**：P2-16、P2-17
- **需求編號**：RES-09～11（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
房主在設定中管理存檔（單筆、多筆刪除、保留天數）；玩家查看與刪除自己的戰績；房主清除全部戰績需輸入 CLEAR。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md`（需求 RES-09～11 對應章節）
- `docs/UI規範/命運酒館_UI設計規範_客製版.md`
- Design 畫布（大螢幕、手機各畫面示意）：https://claude.ai/artifact/HRmWsRD2vwMhna5VgnNfFo

## 輸入輸出合約
只用 `packages/protocol` 既有訊息；欄位不夠時停下來回報。

## 做法限制
- 資料只來自 `S2C_VIEW`、`S2C_DECISION_REQUEST`；開發時用 `packages/protocol/fixtures/`（P1-38）。
- 手機最小字 14 px、熱區 44 px、4 px 網格（UI 規範）。
- 截圖：390×844 與 360×800 各一張附 PR；Playwright 截圖基準由人類核准後提交。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 進行中的存檔刪除鈕停用＋原因。
- [ ] A2 清除全部戰績需輸入 CLEAR 才可按。
- [ ] A3 戰績顯示勝負、喝酒、對決勝敗。
- [ ] 截圖 390×844 與 360×800。
- [ ] 共同門檻 G1～G9 全部通過（`01_驗收總表.md` §1）
- [ ] 回報附 `pnpm guard --count` 輸出（測試數下限由人類合併後調高）

## 驗證指令
```bash
pnpm check
pnpm sim --per 250
pnpm e2e
```

## 允許修改的檔案
- `apps/mobile-controller/src/**`
- `apps/mobile-controller/test/**`
- packages/ui-tokens/src/strings/**（只加字串）
- `e2e/tests/**`

## 核准套件
無。需要新套件時停下來回報理由。

## 允許修改的受保護檔案
無

## 不在範圍內
- 伺服器邏輯

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
