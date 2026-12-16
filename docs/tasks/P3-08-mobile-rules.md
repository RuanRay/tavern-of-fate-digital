# P3-08 手機：規則速查、卡牌圖鑑

- **模組**：mobile-controller
- **依賴**：無
- **需求編號**：MOB-06、MOB-07（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
情報分頁中的規則速查與卡牌圖鑑（原文來自 catalog）；第一局簡短教學提示。

## 必讀
- `packages/catalog`（原文與 ID）
- `docs/UI規範/命運酒館_UI設計規範_客製版.md`

## 輸入輸出合約
直接讀 catalog 資料（客戶端可依賴 catalog）。

## 做法限制
- 資料只來自 `S2C_VIEW`、`S2C_DECISION_REQUEST`；開發時用 `packages/protocol/fixtures/`（P1-38）。
- 手機最小字 14 px、熱區 44 px、4 px 網格（UI 規範）。
- 截圖：390×844 與 360×800 各一張附 PR；Playwright 截圖基準由人類核准後提交。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 圖鑑張數與印刷清單一致（42 種道具等）。
- [ ] A2 原文與 catalog 逐字相同（測試比對）。
- [ ] A3 教學提示可關閉且不再出現。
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
- 本卡以外的一切

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
