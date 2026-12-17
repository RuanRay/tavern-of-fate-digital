# P2-20M 手機：暫停與提前結束（房主）

- **模組**：mobile-controller
- **依賴**：P2-20
- **需求編號**：GAME-09、GAME-10（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
房主選單的暫停／繼續；提前結束需輸入 END，10 秒倒數可取消；一般玩家看到暫停遮罩。結算後房主可選「再來一局」（`C2S_HOST_START_GAME`）或「回到大廳」（`C2S_HOST_RETURN_LOBBY`）。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md`（需求 GAME-09、GAME-10 對應章節）
- `docs/UI規範/命運酒館_UI設計規範_客製版.md`
- `docs/UI示意/`（畫面示意截圖與 HTML，見其 README）

## 輸入輸出合約
只用 `packages/protocol` 既有訊息；欄位不夠時停下來回報。

## 做法限制
- 資料只來自 `S2C_VIEW`、`S2C_DECISION_REQUEST`；開發時用 `packages/protocol/fixtures/`（P1-38）。
- 手機最小字 14 px、熱區 44 px、4 px 網格（UI 規範）。
- 截圖：390×844 與 360×800 各一張附 PR；Playwright 截圖基準由人類核准後提交。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 輸入 END 才能送出。
- [ ] A2 倒數中可取消。
- [ ] A3 暫停遮罩擋住所有操作。
- [ ] A4 結算後只有房主看到「再來一局」「回到大廳」，按下後送出對應指令。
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
