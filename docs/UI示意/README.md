# UI 畫面示意（離線版）

線上的 Design 畫布只有專案擁有者能開，這裡是 2026-12-16 匯出的離線副本，給實作 AI 與審查者使用。

- `png/`：每張畫板的截圖（大螢幕 1920×1080，手機 390×844），實作完成後拿來比對版面。
- `html/`：畫板原始 HTML，圖片改指向 `assets/`，用瀏覽器直接開；字型從 Google Fonts 載入，離線時會改用系統字型。
- `boards.json`：畫板名稱、尺寸與標題。

## 使用規則

1. 這些是**示意圖**，不是像素級規格。尺寸、色票、字級以規格書 v2.8 §11、`docs/UI規範/` 與 `packages/ui-tokens` 為準。
2. 圖中的玩家名字、數值、牌都是假資料，不得寫進程式。
3. 圖中的美術（角色頭像、格子插圖、卡面）是現有素材；缺的素材用佔位（`00_實作AI守則.md` §3 第 11 點）。
4. 已知與後來決定不同的地方：
   - Main25-Over、Main25-Focus（2.5D）是第二階段加分項，MVP 只做平面主畫面（Main）。
   - Phone-Host 的「自訂小遊戲」列要再加「停用小遊戲」設定（P1-40，2026-12-16 使用者決定）。
   - 示意尚未涵蓋的手機畫面（反應道具詢問、騙子骰、裁決、斷線三階段、圖鑑、紀錄、音量、中途加入、換機、撤銷、暫停與提前結束、手機結算、特殊狀態）見 `docs/規劃文件/UI審查報告_2026-12-16.md` 第三節；實作時依規格書與 UI 規範自行排版，截圖交人類確認。

## 畫板清單

| 畫板 | 截圖 | 原始 HTML | 尺寸 |
| --- | --- | --- | --- |
| 大螢幕：標題畫面 | `png/Title.jpg` | `html/Title.html` | 1920×1080 |
| 大螢幕：大廳（等待加入） | `png/Lobby.jpg` | `html/Lobby.html` | 1920×1080 |
| 大螢幕：主遊戲畫面（原棋盤素材，平面） | `png/Main.jpg` | `html/Main.html` | 1920×1080 |
| 視覺語言：命運之輪、色票、圖示、按鈕 | `png/Kit.jpg` | `html/Kit.html` | 1920×1080 |
| 大螢幕：抽牌演出分鏡 | `png/Draw.jpg` | `html/Draw.html` | 1920×1080 |
| 手機・行動分頁：自己回合 | `png/Phone-Act.png` | `html/Phone-Act.html` | 390×844 |
| 手機・行動分頁：等待別人 | `png/Phone-Wait.png` | `html/Phone-Wait.html` | 390×844 |
| 手機・手牌分頁 | `png/Phone-Hand.png` | `html/Phone-Hand.html` | 390×844 |
| 手機・情報分頁 | `png/Phone-Info.png` | `html/Phone-Info.html` | 390×844 |
| 手機・決策面板：黑市 | `png/Phone-Market.png` | `html/Phone-Market.html` | 390×844 |
| 手機・決策面板：偷看與轉向 | `png/Phone-Peek.png` | `html/Phone-Peek.html` | 390×844 |
| 手機・決策面板：斷片代理 | `png/Phone-Proxy.png` | `html/Phone-Proxy.html` | 390×844 |
| 手機・決策面板：對決回報 | `png/Phone-Duel.png` | `html/Phone-Duel.html` | 390×844 |
| 大螢幕 2.5D：全景鏡頭（回合交接時） | `png/Main25-Over.jpg` | `html/Main25-Over.html` | 1920×1080 |
| 大螢幕 2.5D：聚焦行動玩家（阿凱在黑市） | `png/Main25-Focus.jpg` | `html/Main25-Focus.html` | 1920×1080 |
| 手機・加入 1：房間 PIN、暱稱、座位 PIN | `png/Phone-Join.png` | `html/Phone-Join.html` | 390×844 |
| 手機・加入 3：等待房主開局 | `png/Phone-Lobby.png` | `html/Phone-Lobby.html` | 390×844 |
| 手機・房主：房規設定，開始鍵停用＋原因 | `png/Phone-Host.png` | `html/Phone-Host.html` | 390×844 |
| 手機・開局前：18 歲與適量飲酒提醒（無酒精模式不顯示） | `png/Phone-Age.png` | `html/Phone-Age.html` | 390×844 |
| 手機・開局：你的角色（隨機模式標題「命運替你抽到」，自選模式改「你的角色」） | `png/Phone-Role.png` | `html/Phone-Role.html` | 390×844 |
| 大螢幕：玩家卡狀態全集 | `png/Cards.jpg` | `html/Cards.html` | 1920×1080 |
| 大螢幕：事件演出（擲骰、對決、倒數、換季、聖物、斷片） | `png/Events.jpg` | `html/Events.html` | 2792×1362 |
| 大螢幕：狀態畫面（暫停、斷線、中途加入、提前結束） | `png/States.jpg` | `html/States.html` | 1888×1362 |
| 大螢幕：結算畫面（分數勝利） | `png/Result.jpg` | `html/Result.html` | 1920×1080 |
| 手機・加入 2（自選模式）：選角色，已選走的停用並寫原因 | `png/Phone-Pick.png` | `html/Phone-Pick.html` | 390×844 |
