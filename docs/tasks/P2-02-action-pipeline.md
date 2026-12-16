# P2-02 動作處理管線：校驗 → 引擎 → 投影 → S2C_VIEW

- **模組**：game-server
- **依賴**：P2-01
- **需求編號**：GAME-02、NFR-03、NFR-04（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
把引擎接進伺服器：開局、玩家動作、決策回應、逾時代行；每次狀態變動對每個連線送它看得到的完整投影。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §4.3～§4.6、§5.1、§13.4
- `packages/game-rules/src/index.ts` 匯出（`createGame`、`applyAction`、`availableActions`、`toPublicGameView`、`toPrivateGamePart`、`toDecisionRequest`、`defaultAnswer`、`findLeaks`、`autoAction`）

## 輸入輸出合約
`GameSession` 類別持有 `GameState` 與 `stateVersion`；唯一改狀態入口 `dispatch(action)`。每次 dispatch 後：對每個連線算投影 → `findLeaks(state, payload, viewer)` → 有外洩時開發／測試模式丟錯、正式模式不送並記錄 → `emit(S2C_VIEW)`。決策逾時用伺服器計時器，到期送引擎的逾時動作（引擎本身不計時）。

## 做法限制
- 計時器、`Date.now()` 只能在伺服器層；傳給引擎的時間必須是參數。
- 只有在 `stateVersion` 改變時送 `S2C_VIEW`。
- 決策請求的 `decisionId` 決定是否過期（SC-20），不用版本號。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 4 個 socket.io-client 加入、房主開局 → 每人收到 `S2C_VIEW`，`privateView` 只有自己的手牌。
- [ ] A2 非行動玩家送 `ROLL` → `NOT_YOUR_TURN`，狀態不變。
- [ ] A3 過期 decisionId 的回應 → `STALE`。
- [ ] A4 決策逾時（測試用 1 秒）後自動代行，遊戲繼續。
- [ ] A5 外洩測試：故意把他人手牌塞進投影（測試替身）→ 開發模式丟錯。
- [ ] A6 用機器人透過真 socket 跑完 3 局到結算，全程無外洩、無卡住。
- [ ] A7 暫停狀態（`PAUSED`）下所有動作回 `PAUSED`（暫停本身在 P2-20 做，這裡只要回條碼正確）。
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
- 演出腳本（P2-27）
- 存檔（P2-03）
- 撤銷（P2-05）

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
