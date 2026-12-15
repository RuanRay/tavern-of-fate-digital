# 模組：screen-client（大螢幕）

**路徑**：`apps/screen-client`｜**依賴**：protocol、catalog、ui-tokens（**禁止 game-rules**）｜**技術**：Phaser 4（鎖定確切版本）

## 職責
- 顯示全場公開資訊：棋盤、玩家 HUD、黑市、星座、月相、聖物、喝酒提示。
- 依伺服器送來的 `VisualAction` 演出腳本播放動畫；播完送 `C2S_SCRIPT_ACK`。
- 不接受玩家輸入（電視可能沒有滑鼠）；大螢幕上的按鈕只是房主操作的捷徑。

## 特別注意
- **Phaser 4 不等於 Phaser 3**：不確定的 API 查 `node_modules/phaser/types/phaser.d.ts`，不憑記憶（CLAUDE.md §5）。
- 狀態一律從 `S2C_VIEW` 取得；不要自己累加數值。演出期間收到的新狀態排隊，演完再套用。
- 測試模式支援「跳過演出」以便截圖。

## 驗收
- 每個畫面任務附 1920×1080 截圖；公開數值字高 ≥ 36 px。
- 演出中斷線重連不會卡住（直接跳到最新狀態）。

---

# 規格書摘錄（v2.4，自動產生，勿手改）

> 以下由 `split.py` 從規格書 v2.4 原文擷取，章節編號保留原編號。規格書更新時重新產生。

### 2.1 三端分工

| 終端 | 執行環境 | 職責 | 不負責 |
| --- | --- | --- | --- |
| **主機伺服器（Host Server）** | Node.js + TypeScript + Socket.IO；正式版在 Electron 主程序中執行，MVP 以 `node` 直接執行 | 權威遊戲狀態、規則引擎、亂數、存檔、連線與權限 | 任何畫面 |
| **大螢幕（Screen）** | Electron 視窗（MVP：瀏覽器全螢幕），執行 Phaser 4 | 顯示全場公開資訊、播放伺服器下發的演出腳本 | 規則判定、玩家輸入（電視可能沒有滑鼠） |
| **玩家手機（Mobile）** | iOS Safari／Android Chrome，Vue 3 網頁 | 個人隱私手牌、決策輸入、對決結果回報 | 規則判定、亂數、合法目標計算 |

大螢幕上公開數值常駐顯示：活人的生命（0～8）、醉意（0～5）、晶石；亡魂的魂火（0～12）、晶石；以及酒館、聖物、手牌張數。

**數位版規定**：所有「房主操作」（開局、換機接管、社交裁決、恢復存檔）都必須能在**房主手機**完成；大螢幕上的按鈕只是方便有滑鼠時使用，不能是唯一入口。房主＝第一位加入的玩家，可在大廳轉讓。

### 2.3 瀏覽器能力限制（數位版規定）

- 區網 HTTP 不是安全環境（secure context），Screen Wake Lock 等功能不可用（[MDN：Screen Wake Lock API](https://developer.mozilla.org/docs/Web/API/Screen_Wake_Lock_API)）。
- iOS Safari 不支援 `navigator.vibrate()`。
- 手機鎖屏或切到其他 App 時，瀏覽器會暫停分頁並中斷 WebSocket。

因此：**設計上假設手機隨時會斷線**。斷線重連必須快速、無損（§4.6、§12.5）；Wake Lock 只在 HTTPS 下作為加分功能嘗試，失敗不影響遊戲。提示音、閃光作為震動的替代。

### 4.5 公開與私有投影

```ts
toPublicView(state: GameState): PublicView;                     // 大螢幕與所有手機共用
toPrivateView(state: GameState, playerId: string): PrivateView; // 只送該玩家
```

| 資料 | 公開 | 本人私有 | 永不下發 |
| --- | --- | --- | --- |
| 生命、醉意、晶石、魂火、位置 | ✓ | | |
| 道具張數、大牌張數 | ✓ | | |
| 道具內容 | | ✓ | |
| 盲蓋大牌（未公開） | 只顯示張數 | 只顯示張數（本人也不知道牌面與正逆位） | |
| 已公開的大牌（審判保留、女祭司逆位） | ✓ | ✓ | |
| 偷看到的牌面（女祭司正位、神罰） | | 只給偷看者，且只在當下 | |
| 牌庫順序、PRNG 種子與狀態、他人 sessionToken、座位 PIN | | | ✓ |

**測試要求**：每個發往客戶端的訊息都經過「外洩檢查器」，確認不含任何 `sessionToken`、`seatPin`、`prng*` 欄位，以及非本人的道具內容。

## 11. 大螢幕（Phaser 4）

### 11.1 技術選擇

- **Phaser 4**（目前穩定版 4.x，[Phaser 下載頁](https://phaser.io/download/stable)）負責場景、補間動畫、計時器、音效與素材載入。
- 不使用 Spine、自訂 GLSL shader、KTX2；角色與卡牌使用現有靜態插畫（`02_角色`、`06_塔羅`、`01_道具卡` 等資料夾）。
- 大螢幕只顯示，不判定規則；畫面狀態一律由 `publicView` 決定。

### 11.2 場景

| 場景 | 內容 |
| --- | --- |
| `BootScene` | 載入共用素材、字型 |
| `LobbyScene` | 房間 QR Code、網址、房間 PIN、已加入玩家與座位、房規摘要、存檔恢復橫幅 |
| `BoardScene` | 主遊戲畫面（§11.3） |
| `ResumeScene` | 存檔恢復集結：各座位連線燈號，等待全員歸位 |
| `GameOverScene` | 勝利宣告、計分明細（晶石、酒館買價、聖物面值） |

### 11.3 主畫面版面

以 **1920×1080 邏輯座標**設計，Phaser 的 `Scale.FIT` 等比縮放至實際螢幕（4K、16:10 會留邊，不變形）。

| 區域 | 位置（邏輯座標） | 內容 |
| --- | --- | --- |
| 左側 HUD 欄 | X 20～360 | 座位 0～2 的玩家卡 |
| 右側 HUD 欄 | X 1560～1900 | 座位 3～5 的玩家卡 |
| 環狀棋盤 | X 440～1480，Y 20～1060（1040×1040） | 28 格：4 個角格 150×150、每邊 6 個邊格 123×150 |
| 中央內庭 | 棋盤內圍 740×740 | 上：月相軌與當前星座；中：黑市 5 格展示列與三個牌庫張數；下：回合階段與場上提醒 |

玩家人數少於 6 時，玩家卡在兩欄間平均分配並垂直置中。

**玩家卡**（340×320）由上而下：身分帶（頭像、暱稱、座位、離線標記）→ 數值帶（活人：生命軌、醉意軌、晶石；亡魂：魂火軌，第 7 格標示復活門檻）→ 資產帶（酒館數與同區全佔標記、聖物、道具張數、大牌張數與已公開大牌縮圖）→ 狀態標籤帶（最多 3 個，溢出顯示 +N）→ 決策倒數條。

警示：當前行動者金色外框；活人生命 ≤ 2 紅色；醉意 5 紫色脈衝（回合結束將斷片）；亡魂魂火 ≥ 7 薄荷青（即將復活）；斷片代理時在兩位玩家卡之間畫連線。

### 11.4 演出腳本

伺服器把引擎事件（§5.1）轉成 `VisualAction[]`，以 `S2C_EXECUTE_SCRIPT` 送給大螢幕：

```ts
export type VisualAction =
  | { kind: 'MOVE_TOKEN'; playerId: string; path: number[] }
  | { kind: 'PLACE_TOKEN'; playerId: string; tileId: number }
  | { kind: 'STAT_CHANGE'; playerId: string; stat: 'HP' | 'DRUNK' | 'CRYSTALS' | 'SOUL_FIRE'; from: number; to: number }
  | { kind: 'REVEAL_TAROT'; templateId: string; orientation: 'UPRIGHT' | 'REVERSED'; drawerId: string }
  | { kind: 'DICE'; rollerId: string; die: DieType; raw: number; final: number; steps: DiceStepLog[] }
  | { kind: 'CONSTELLATION_SWITCH'; to: ConstellationId }
  | { kind: 'DUEL_BANNER'; attackerId: string; defenderId: string; minigame: MinigameId }
  | { kind: 'TOAST'; text: string; tone: 'INFO' | 'GOOD' | 'BAD' }
  | { kind: 'PLAYER_DIED' | 'PLAYER_REVIVED'; playerId: string };
```

- 大螢幕依序播放，播完回 `C2S_SCRIPT_ACK`；伺服器最多等 8 秒，逾時即繼續（避免大螢幕卡住整局）。
- 演出只影響畫面時機，**不影響規則**：狀態在伺服器早已更新，大螢幕只是追上去。
- **伺服器依演出節奏釋出狀態**：會在大螢幕揭曉的結果（翻牌、擲骰、對決結果），對手機的 `S2C_VIEW` 延後到對應的演出步驟播放時才送出（以腳本步驟的預計時間或 `C2S_SCRIPT_ACK` 為準），避免看手機的人先知道答案。決策請求同樣等演出播完（或逾時）才送出。
- 只跟本人有關的私密結果（例如自己抽到的道具）不受此限，可立即送出。

### 11.5 音效

- 所有背景音樂與全場音效只由大螢幕播放；手機預設靜音，只在「輪到你」「你被指定為對決對手」時播放短提示音。
- 配樂四段：大廳、探索、聖物爭奪（有人持有聖物或黑市出現聖物）、終局（最後一輪）。切換時淡入淡出 1.5 秒。
- 同一音效 120 ms 內只播一次，避免全場同時喝酒時爆音。
- 瀏覽器要求使用者互動後才能播放聲音：大螢幕在房主按下「開始遊戲」時解鎖；手機在按下「加入」時解鎖。

### 11.6 視覺規範

延用 v1 的設計權杖（`packages/ui-tokens`），兩端共用：

| 用途 | 色碼 |
| --- | --- |
| 舞台底色 | `#06090D` |
| 面板底色 | `#262F38` |
| 古銅金細線 | `#965F15` |
| 彩繪金框線 | `#C8A252` |
| 焦點亮金 | `#F2D279` |
| 羊皮紙底／墨褐字 | `#F3EBD6`／`#1E1610` |
| 聖杯街／寶劍街／錢幣街／權杖街 | `#2E6F7E`／`#7A4978`／`#587A56`／`#8C6D46` |
| 亡魂薄荷青／瀕死紅／斷片紫／晶石藍 | `#5CE6C8`／`#E04848`／`#A855F7`／`#38BDF8` |

字型：標題用支援繁體中文的襯線字（例如 Noto Serif TC），數字用等寬數字（`font-variant-numeric: tabular-nums`）。英文裝飾字（Cinzel 等）只用於英文標題。所有字型都要打包進安裝檔，離線可用。

### 16.4 素材

- 使用現有 PNG/JPG 插畫，建置時產生適合螢幕的縮圖（例如塔羅牌 512 px 寬）與圖集，不直接載入 4～6 MB 的印刷檔。
- 手機端只載入縮圖。
