# P2-01 Socket.IO 伺服器：房間、PIN、token、權限、回條、去重

- **模組**：game-server
- **依賴**：無
- **需求編號**：LOB-01～03、NFR-11（`docs/agent/02_需求說明.md`）
- **規模上限**：≤ 10 個檔案、≤ 400 行（不含測試與 fixtures）；超過就回報請求拆分

> 開工前先讀 `CLAUDE.md`、`docs/tasks/00_實作AI守則.md`、`docs/tasks/01_驗收總表.md`。本卡受保護，不得自行修改。

## 目標
把現有骨架（只有大螢幕 HELLO）擴成完整的連線層：玩家加入、座位 PIN、sessionToken、權限表、`CommandResult` 回條、`clientMsgId` 去重。此任務**不接引擎**（P2-02 才接）。

## 必讀
- `docs/spec/命運酒館_數位化技術規格書_v2.8.md` §2、§3.1、§3.2、§4.1、§4.2
- `packages/protocol/src/messages.ts`（全部 C2S 名稱與 schema、`HandshakeAuth`）
- `apps/game-server/src/server.ts`（現有 screenKey 驗證，保留）
- `docs/agent/modules/game-server.md`

## 輸入輸出合約
每個 C2S handler 的流程固定為：`CommandEnvelopeSchema(C2S_PAYLOADS[E]).safeParse` → 權限表檢查 → 去重 → 處理 → `ack(CommandResult)`。權限表為一個資料表（事件名 → 允許角色：SCREEN／HOST／SEATED／ANY），不得散落在 handler 裡。

## 做法限制
- token 用 `node:crypto.randomBytes(32)`；PIN 比對用 `timingSafeEqual`；同一連線 PIN 錯 5 次鎖 60 秒。
- `clientMsgId` 去重保存最近 200 筆／每連線的回條，重複時回傳**同一份**回條、不重複執行。
- 房間狀態放記憶體的 `Room` 類別；檔案 I/O 一律留給 storage 模組（P2-16）。
- 亂資料不能讓伺服器崩潰：Zod 失敗回 `INVALID`。

## 驗收項目（每一條都要有自動測試，測試名稱以編號開頭）
- [ ] A1 正確 PIN 加入 → `S2C_WELCOME` 帶 sessionToken 與 seatIndex；第一位為房主。
- [ ] A2 錯誤房間 PIN → `INVALID`；連續 5 次錯誤後 60 秒內一律拒絕。
- [ ] A3 帶 sessionToken 重連 → 回到原座位，不新增座位。
- [ ] A4 非房主送 `C2S_HOST_*` → `FORBIDDEN`。大螢幕送玩家指令 → `FORBIDDEN`。
- [ ] A5 同一 `clientMsgId` 送兩次 → 只執行一次，兩次回條相同。
- [ ] A6 fast-check 對每個 C2S 事件送 200 筆隨機資料：伺服器不崩潰，全部回 `INVALID` 或合法結果。
- [ ] A7 第 7 人加入 → 拒絕並回「房間已滿」。
- [ ] A8 權限表涵蓋 `C2S_PAYLOADS` 每一個事件（測試逐一比對鍵值，缺漏即失敗）。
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
- apps/game-server/package.json（只加核准套件）
- pnpm-lock.yaml（只因核准套件新增）

## 核准套件
`fast-check`（devDependency，確切版本，用最新穩定版）

## 允許修改的受保護檔案
無

## 不在範圍內
- 呼叫規則引擎（P2-02）
- 存檔（P2-03）
- 換機接管（P2-04）
- 手機畫面

## 停下來問
見 `00_實作AI守則.md` §4。本卡特別注意：需要的協定欄位或引擎函式不存在時，不要自己加。
