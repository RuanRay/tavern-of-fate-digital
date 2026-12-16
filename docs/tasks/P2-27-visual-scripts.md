# P2-27 演出腳本產生器：引擎事件 → VisualAction

- **模組**：game-server
- **依賴**：P2-02
- **需求編號**：SCR-03（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
伺服器把每次 `applyAction` 產生的公開事件轉成 `S2C_EXECUTE_SCRIPT` 的 `VisualAction[]`，讓大螢幕播放；等待 `C2S_SCRIPT_ACK` 但有逾時，不卡遊戲。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §11.4、§6.3（擲骰時只顯示「命運流轉中」）
- `packages/protocol/src/visual.ts`（全部 VisualAction 類型）
- UI 規劃 Design 畫布 Draw 與 Events 畫板（抽牌、擲骰、對決演出分鏡）：https://claude.ai/artifact/HRmWsRD2vwMhna5VgnNfFo

## 輸入輸出合約
純函式 `buildScript(publicEvents, viewCtx) → VisualAction[]`，放 `apps/game-server/src/scripts/`；每種公開事件對應表要有測試。

## 做法限制
- 只能用公開事件（`publicEvents`），不得用私有事件產生演出。
- 反應道具「每次詢問」時只送 `FATE_FLOWING`，不帶決定者（SC-18）。
- ACK 逾時預設 8 秒；大螢幕離線時不等待。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 對照表測試：每個 VisualAction 類型至少一個事件能產生它。
- [ ] A2 私有道具抽牌 → 只有 `DRAW_HIDDEN`，沒有牌名。
- [ ] A3 每次詢問的反應窗 → 只有 `FATE_FLOWING`，無 playerId。
- [ ] A4 大螢幕不回 ACK → 8 秒後遊戲繼續。
- [ ] A5 外洩掃描所有腳本。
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
- 大螢幕播放器（P3-02）

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
