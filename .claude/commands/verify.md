---
description: 合併前完整驗證並產出回報
---

執行完整驗證並回報：

1. 執行 `pnpm check`（typecheck、lint、test、依賴方向）。
2. 若這次變更動到 `apps/screen-client` 或 `apps/mobile-controller`，執行 `pnpm e2e`；截圖差異屬於預期的畫面改動時，說明改了什麼，並請人類確認後才用 `pnpm e2e:update` 更新基準（基準截圖受保護，hook 會擋）。
3. 檢查 `git diff` 中沒有新增 `.only`、`.skip`、`@ts-ignore`、`eslint-disable`、`any`、`TODO`。
4. 確認沒有修改受保護檔案：`BASE_REF=main node scripts/check-protected-paths.mjs`。
5. 依 CLAUDE.md §9 回報：
   - 任務卡驗收項目逐條打勾
   - `pnpm check` 最後幾行輸出
   - 截圖路徑（若有畫面變更）
   - 未完成事項與需要人類決定的問題（沒有就寫「無」）
