# P1-34 狀態遷移框架與第一份存檔樣本

- **模組**：game-rules
- **依賴**：無
- **需求編號**：RES-13（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
建立 `schemaVersion` 遷移框架：讀到舊版 GameState 時依序套用 `vN→vN+1`，並建立 v3 的第一份存檔樣本與測試，之後每次改 schema 都照這個模式加。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §13.10、§8.5、§13.1
- `packages/game-rules/src/state/types.ts`（`schemaVersion` 目前為 3）

## 輸入輸出合約
新增 `migrateState(raw: unknown): { ok: true; state: GameState; migratedFrom: number | null } | { ok: false; reason: string }`，從 `packages/game-rules/src/migrations/index.ts` 匯出，並由 `src/index.ts` 轉匯出。

## 做法限制
- 遷移函式必須是純函式；不得依賴 `Date.now()`。
- 未知或更新的版本號回 `{ ok:false, reason }`，不得丟錯讓伺服器崩潰。
- 樣本存檔用固定種子 4 人局跑到第 10 個動作後序列化，存 `test/fixtures/saves/v3-sample.json`。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 v3 樣本經 `migrateState` 回傳 ok、`migratedFrom=null`，且可繼續 `applyAction` 到遊戲結束（用機器人）。
- [ ] A2 遷移鏈範例：建立測試用的假 v2 物件（少一個欄位），經假的 v2→v3 函式後與預期相同（證明框架能串接）。
- [ ] A3 `schemaVersion` 大於目前版本 → ok:false，reason 含「較新版本」。
- [ ] A4 損毀資料（非物件、缺 players）→ ok:false，不丟錯。
- [ ] A5 `checkInvariants` 在遷移後的狀態上通過。
- [ ] 共同門檻 G1～G9 全部通過（`01_驗收總表.md` §1）
- [ ] 回報附 `pnpm guard --count` 輸出（測試數下限由人類合併後調高）

## 驗證指令
```bash
pnpm check
pnpm sim --per 250
```

## 允許修改的檔案
- packages/game-rules/src/migrations/**（新增）
- packages/game-rules/src/index.ts（只加匯出）
- `packages/game-rules/test/migrations.test.ts`
- `packages/game-rules/test/fixtures/saves/v3-sample.json`

## 核准套件
無。需要新套件時停下來回報理由。

## 允許修改的受保護檔案
`packages/game-rules/src/`（只限 migrations/ 新增與 index.ts 匯出一行）、`test/fixtures/saves/`

## 不在範圍內
- 伺服器讀檔流程（P2-24）
- 修改任何現有引擎邏輯

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
