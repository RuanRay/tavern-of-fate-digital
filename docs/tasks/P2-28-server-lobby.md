# P2-28 伺服器：大廳投影、選角色、房規與房主設定

- **模組**：game-server
- **依賴**：P2-01、P2-03（`lobby.resumable`）、P2-06（`joinUrls`）
- **需求編號**：LOB-01、LOB-02、LOB-03、LOB-04、LOB-05（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標

開局前，伺服器送出 `phase: 'LOBBY'` 的完整投影，並處理選角色、房規、轉讓房主、請離座位。手機（P2-07）與大螢幕（P2-14）的大廳畫面才能接上真伺服器。

## 必讀

- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §2.1、§2.2、§3.1、§3.2、§6.1、§14
- `packages/protocol/src/views.ts`（`PublicView.lobby`、`LobbySeat`）、`messages.ts`（`C2S_PICK_ROLE`、`C2S_HOST_UPDATE_LOBBY`）
- `packages/protocol/fixtures/view-lobby.json`（客戶端開發用的樣本，伺服器輸出的形狀要與它一致）

## 輸入輸出合約

- 開局前，每次大廳有變動（入座、離線、選角色、改房規、轉讓、請離），都對所有連線送 `S2C_VIEW`。`stateVersion` 遞增，`publicView.phase = 'LOBBY'`，`game = null`。
- `PublicView.lobby` 各欄位：
  - `roomPin`：只送給大螢幕與已入座的連線；未入座的連線收到 `null`（使用者 2026-12-17 決定）
  - `joinUrls`：依 P2-06 網卡候選組成，推薦網卡在前
  - `seats`：暱稱、座位、房主、連線燈號、`pickedRole`
  - `canStart`、`startBlockReason`
  - `resumable`：未結束且可讀的存檔
- 已入座的連線另外收到 `privateView`。開局前沒有遊戲資料：手牌、決策為空，`isHost` 與 `host.seatStatus` 照實填。
- `C2S_PICK_ROLE {roleId | null}`：只在 `roleMode: 'PICK'` 有效，先選先得；`null` 取消選擇。
- `C2S_HOST_UPDATE_LOBBY`：
  - `houseRules`：更新房規
  - `transferHostTo`：轉讓房主
  - `kickPlayerId`：請離座位。被請離的連線收 `S2C_SEAT_REVOKED {reason: 'KICKED'}` 後斷開；該座位的 token 作廢（使用者 2026-12-17 確認）
- `C2S_HOST_START_GAME`：依 `canStart` 判斷。開局時帶入目前房規與各座位選的角色（`createGame` 的 `players[].roleId`）。

## 做法限制

- 開局條件（§14）：
  - 3～6 人就座
  - 每位玩家都已設定座位 PIN（加入時必填，等同恆成立）
  - 房規合法
  - `PICK` 模式下每位玩家都已選好角色
- 條件不足時：
  - `startBlockReason` 用繁體中文說明第一個不滿足的條件
  - `C2S_HOST_START_GAME` 回 `INVALID`，訊息與 `startBlockReason` 相同
- 房主把房規從 `PICK` 改回 `RANDOM` 時，清除所有人的 `pickedRole`（§14）。
- 房規的合法性只用 `@tavern/protocol` 的 Schema 與既有規則判斷（例如 P1-40 小遊戲至少 2 種），不自行新增限制。
- 只有大廳階段能轉讓房主、請離座位。房主不能請離自己；轉讓對象必須是已入座的玩家。
- 投影中不得出現：
  - 座位 PIN、sessionToken 及其雜湊
  - 存檔中的私有資料
- 開局後不再送 `lobby`，維持現行的遊戲投影。
- 規則計算一律留在伺服器；客戶端只顯示 `canStart` 與 `startBlockReason`。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）

- [ ] A1 4 人依序入座：每次入座後，所有連線（含大螢幕）收到 `phase: 'LOBBY'` 的 `S2C_VIEW`。`seats` 的暱稱、座位、房主、連線燈號正確；某人斷線後燈號更新。
- [ ] A2 `PICK` 模式：
  - 先選先得；選別人已選的角色 → `INVALID`。
  - `null` 取消後，別人可以選那個角色。
  - `RANDOM` 模式下送 `C2S_PICK_ROLE` → `INVALID`。
  - 房主改回 `RANDOM` 後，所有 `pickedRole` 為 `null`。
- [ ] A3 房規：
  - 合法更新會反映在 `publicView.houseRules`。
  - 不合法（例如可用小遊戲少於 2 種）→ `INVALID` 並說明原因，房規不變。
  - 非房主送 → `FORBIDDEN`。
- [ ] A4 開局條件：
  - 2 人、`PICK` 未全選時，`canStart = false`，原因文字正確，開局 → `INVALID`。
  - 條件滿足後開局成功，引擎狀態中各玩家的角色等於大廳所選，房規等於大廳設定。
- [ ] A5 轉讓與請離：
  - 轉讓後新房主取得房主權限，舊房主送房主指令 → `FORBIDDEN`。
  - 被請離者收到 `S2C_SEAT_REVOKED {reason: 'KICKED'}`，從 `seats` 消失。
  - 請離自己、開局後轉讓或請離 → `INVALID`。
- [ ] A6 `lobby.resumable` 列出未結束且狀態正常的存檔（`saveId`、`savedAt`、`nicknames`），已結束或損毀的不列。
- [ ] A7 外洩：
  - 攔截全部 emit 掃描，大廳投影中不出現任何座位 PIN、sessionToken 或其雜湊。
  - 未入座的手機連線收到的所有訊息中都不出現房間 PIN；大螢幕與已入座的連線收到正確的 `roomPin`。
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

- `packages/protocol/src/views.ts`：只限把 `PublicView.lobby.roomPin` 的型別從 `string` 改為 `string | null`，並在註解說明「未入座的連線為 null」（合約變更，PR 掛 `contract-change`）

## 不在範圍內

- 手機與大螢幕的大廳畫面（P2-07、P2-14）
- 18 歲與飲酒提醒（手機端，P2-07）
- 開局後中途加入（P2-25）
- 從大廳恢復存檔的流程（`C2S_HOST_RESUME_SAVE` 已由 P2-03 處理；本卡只負責列出 `resumable`）

## 停下來問

見 `00_實作AI守則.md` §4。本卡特別注意：

- 需要的協定欄位不存在時，不要自己加。
- 除了上面允許的 `roomPin` 型別，其他協定欄位都不得修改。
- 改完 `roomPin` 型別後，`packages/protocol/fixtures/` 若需要重新產生，停下來回報。
