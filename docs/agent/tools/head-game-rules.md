# 模組：game-rules（規則引擎）

**路徑**：`packages/game-rules`｜**依賴**：protocol、catalog｜**被依賴**：game-server、simulator

## 職責
- `applyAction(state, action) → { state, events }`：純函式、可序列化的 reducer。
- 回合狀態機、效果堆疊、DSL 直譯、事件鉤子、手寫處理器、亂數、不變量、投影與外洩檢查、決策逾時預設、全自動代行機器人。

## 禁止（本模組特別嚴格）
- 不得使用 `Math.random`、`Date.now`、`setTimeout`、Promise、async、任何 I/O 或 Node 專屬 API。
- 不得修改輸入的 `state`（測試中以 `Object.freeze` 深度凍結輸入檢查）。
- 不得在 `GameState` 放函式、類別實例、`Map`／`Set`、`undefined` 以外無法 JSON 化的值。
- `test/scenarios/**` 與 `src/invariants.ts` 受保護。

## 必讀
- `03_卡牌建檔規範.md`、`04_驗證與測試規範.md` §2～§6
- 下方規格書摘錄中與任務相關的章節（不必全讀）

## 驗收
- 單元＋卡牌＋情境測試全過；模擬器 1,000 局 0 死鎖 0 違反；重播確定性測試通過。
