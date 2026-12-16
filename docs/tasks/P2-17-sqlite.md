# P2-17 跨局資料 SQLite：玩家資料、戰績、房規預設

- **模組**：game-server
- **依賴**：P2-16
- **需求編號**：RES-10、RES-11、RES-14（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
用 `node:sqlite` 保存跨局資料；局結束寫入戰績（含 §13.12 本局紀錄）。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §13.7 跨局資料、§13.12、§3.1（profileId）

## 輸入輸出合約
資料表與 `schema_version`；遷移腳本放 `apps/game-server/src/storage/migrations/`。訊息：`C2S_GET_MY_RECORDS`→`S2C_MY_RECORDS`、`C2S_DELETE_MY_RECORDS`、`C2S_HOST_CLEAR_ALL_RECORDS{confirm:"CLEAR"}`。

## 做法限制
- 只有 storage 模組可以碰 SQLite。
- Node 22 的 `node:sqlite` 會印 ExperimentalWarning，屬預期；不得改用其他套件。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 一局結束後每位玩家戰績＋1，含勝負、喝酒、對決勝敗。
- [ ] A2 玩家刪除自己的戰績後查詢為空，他人不受影響。
- [ ] A3 清除全部戰績必須 confirm="CLEAR"，非房主 `FORBIDDEN`。
- [ ] A4 從空資料庫啟動自動建表；從 schema_version=1 的測試資料庫能遷移到最新版。
- [ ] A5 房規預設：房主改房規後下次開房帶入。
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
- 換機接上戰績（P2-19）
- 手機戰績畫面（P2-18）

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
