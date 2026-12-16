# P2-09 手機：決策面板（全部 DecisionKind）

- **模組**：mobile-controller
- **依賴**：P2-08
- **需求編號**：MOB-03（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
12 種 `DecisionKind` 各有全螢幕決策面板；選項與目標只來自 `DecisionRequest.options`。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §4.4
- `packages/protocol/src/decision.ts`
- Design 畫布（大螢幕、手機各畫面示意）：https://claude.ai/artifact/HRmWsRD2vwMhna5VgnNfFo

## 輸入輸出合約
送 `C2S_DECISION_RESPONSE{decisionId, choice}`；收到 `S2C_DECISION_CLOSED` 立即關面板。顯示倒數（伺服器給的到期時間）。

## 做法限制
- 資料只來自 `S2C_VIEW`、`S2C_DECISION_REQUEST`；開發時用 `packages/protocol/fixtures/`（P1-38）。
- 手機最小字 14 px、熱區 44 px、4 px 網格（UI 規範）。
- 截圖：390×844 與 360×800 各一張附 PR；Playwright 截圖基準由人類核准後提交。
- 未知的 DecisionKind 顯示通用選項清單，不得崩潰。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 12 種 kind 各一個元件測試（用 P1-38 fixtures）。
- [ ] A2 選項數為 0 的請求顯示「無可選項」並只能確認。
- [ ] A3 `CLOSED` 後面板關閉、重複點擊不再送出。
- [ ] A4 倒數歸零時面板顯示「已由系統代行」。
- [ ] A5 截圖：每種 kind 390×844 一張。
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
- 偷看、對決、反應偏好（P2-10～12）

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
