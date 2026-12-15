# 模組：protocol（通訊合約）

**路徑**：`packages/protocol`｜**依賴**：無內部套件｜**狀態**：P1-01 完成後凍結（受保護）

## 職責
- 定義客戶端與伺服器之間所有訊息型別：`ClientToServerEvents`、`ServerToClientEvents`、`CommandResult`、`DecisionRequest`、`VisualAction`、公開／私有投影型別。
- 每個型別附 Zod schema（伺服器用來校驗輸入）與範例 JSON（`fixtures/`，前端開發用）。

## 不負責
- 任何邏輯。只有型別、schema、常數、fixtures。

## 對外介面
- `export type { ... }` 型別；`export const schemas = { ... }`；`fixtures/*.json`。
- Socket.IO 的型別參數：`Server<ClientToServerEvents, ServerToClientEvents>`。

## 修改規則
- 凍結後只能透過「合約變更任務」修改（`01_開發流程.md` §5），PR 標籤 `contract-change`。
- 新增欄位優先用可選欄位；刪除或改名需同時開所有受影響模組的跟進任務。

## 驗收
- 每個訊息型別都有 schema 與至少一份 fixture，fixture 通過 schema 校驗（自動測試）。
- 型別與 schema 一致：以 `z.infer` 推導並在測試中做型別相等斷言。
