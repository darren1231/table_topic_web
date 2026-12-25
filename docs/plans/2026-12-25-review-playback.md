# 複習頁：播放目前這張卡

日期：2026-12-25。分支：feat/review-playback。範圍依使用者測試後確認的單卡播放需求；任務檔不加入 git。

## 行為

- 目前卡片內提供「▶ 播放這張卡」及停止鍵，四語系完整翻譯；無卡片時不顯示按鍵，維持原有空狀態。
- 使用當下 buildReviewQueue 結果：重新學習優先、到期順序、新卡穿插、每日上限與目前語言篩選全部沿用。
- 翻面前後都只讀目前這張卡，不報卡片編號、不接續其他卡：原句提示 → 停頓 → 原文 → 改善句提示 → 停頓 → 改善內容；有文法欄位才加入文法提示與內容。評分或換卡即停止。
- 提示語依介面語言，內容透過 buildAdviceChunks 的原有語言辨識與分段播放；共用已儲存的聲音／速度設定。
- 只聽不評分，不設定 introducedAt、不寫 reviewEvents、不使用新卡名額、不寫任何 practice 資料。
- 複習、分析建議及完整稿共用一個 speech controller；開始另一段朗讀會先終止舊播放。

## 責任與介面

- review-card-presentation.reviewSpeechTexts(card, labels)：純函式，只把畫面上這張卡轉成完整文字清單；不遍歷佇列、不操作 DOM、不修改輸入。
- review-ui：管理按鈕、目前語言、playbackRevision 與播放中的顯示狀態；透過注入的 playTexts／stopPlayback 能力呼叫共用控制器。
- speech-controller.playTexts(texts, { language, onEnd })：使用原有佇列代次與 buildAdviceChunks，讀取既有設定，負責語音、timer 與 wake-lock speech 租約；結束先釋放資源再通知呼叫端。
- app.js：只將 speechController.playTexts／stopAll 公開函式注入 review-ui；既有 onLeave 連接沿用。
- review-ui 的 dispose 僅停止自己擁有的播放並解除自己的按鈕事件；共用 speech controller 的全域生命週期由其 dispose 管理，其他功能仍可使用。
- 無新增持久資料、套件、框架或建置工具，維持 UMD／CommonJS。

## 狀態與合法轉換

| 目前狀態 | 事件 | 下一狀態與副作用 |
| --- | --- | --- |
| idle | 有卡片時按播放 | playing，取得 speech 租約，播放目前卡片完整文字 |
| idle | 無卡片 | idle，不呼叫語音引擎，不顯示按鍵 |
| playing | 再按播放 | playing，忽略重複點擊 |
| playing | 自然完成／錯誤／停止 | idle，清 timer、取消或結束語音、釋放租約並還原按鈕 |
| playing | 語言／名額／評分／揭曉造成重繪、dispose | idle，先遞增 playbackRevision 再取消舊播放；舊 callback 不更新畫面 |
| playing | 離頁、隱藏、pagehide、開始另一段朗讀 | idle，共用 speech 控制器停止舊佇列並通知 view |
| 任一狀態 | 舊代次 callback／timer | 不變，忽略舊結果 |

onEnd 是一次性播放結束通知，沒有新增 subscribe 或事件匯流排；呼叫端錯誤不影響租約釋放。
完整稿與分析建議的分段、速度、聲音、暫停與既有按鈕行為不變。

## 驗證

- TDD：先確認純文字轉換入口、共用 playTexts 入口及複習頁播放鍵缺少的紅燈，再最小實作並擴充失敗與取消案例。
- 純函式測單卡、無編號、空欄位、提示及可選文法；輸入快照維持相同。
- 真實 repository＋review-ui＋假語音引擎整合：播放前後 snapshot 相同、零寫入、無 reviewEvents、無 introducedAt 變更；完成／停止／錯誤／重繪／隱藏／dispose／取代均釋放租約且忽略舊 callback。
- 共用控制器測建議與複習互相取代、完成通知在釋放租約之後、設定不寫回。
- Playwright stub speechSynthesis：確認翻面前後只讀目前卡片、評分換卡即停止、再次播放只讀下一張，以及語言篩選、停止、重繪及導覽釋放、空狀態與今日新卡數不變。
- 執行完整 npm test、npm run e2e、四語完整性、文件連結與修改行長檢查；手機版截圖另做目視檢查。
- 手機實測仍需確認真實聲音、中英混合切換、長時間保持螢幕，以及停止／離頁／切背景後作業系統資源釋放。

新複習入口會在取消舊佇列後恢復仍處於 paused 的語音引擎，再開始播放；僅作用於 playTexts，不更動原完整稿或建議按鈕流程。此接續情境先以失敗測試確認，再做最小修正。

目前選定的語言篩選也提供內容語言的預設值；全部語言時使用介面語言作預設。提示語始終由介面語言翻譯，讓日文漢字不因英文介面被誤判為中文。此情境已先確認紅燈再補修正。

## 行長例外與架構檢查

B 的程式整理：分析建議按鍵與 playTexts 共用內部 startTextList，統一 stopAll → buildAdviceChunks → createQueueState → 旗標／控制項 → acquireSpeechLock → playNextChunk。playingAdvice 改名為 playingTextList。
分析建議仍使用當下聲音／速度選單；playTexts 仍重新讀取儲存設定，並恢復 paused 引擎。只有分析建議入口綁定分析按鍵，複習入口不操作這些控制項。
此項為行為不變的重構，先以公開入口回歸測試建立綠燈基線，再抽函式；保留既有完整稿與分析建議測試，另測設定來源、控制項隔離、錯誤釋放及一次性結束通知。

四語系 JSON 沿用每個訊息一行的格式，不拆開完整譯文。此次超過 200 字元的必要字串為：

- public/locales/en-US.json:358（review.playbackHelp）、:521（guide.section7.item3）。
- public/locales/ja-JP.json:527（guide.section7.item3）。
- public/locales/ar.json:521（guide.section7.item3）。

M1：N/A，app.js 無新增流程；M2–M4：沿用 closure 狀態與明確依賴，文字轉換仍為純函式。
M5–M6、M9：N/A，未新增持久資料寫入或匯入路徑；播放零寫入另由測試驗證。
M7–M8：沿用 dispose、重繪解除事件與 generation 防舊回呼，測試重複初始化、停止及評分換卡。
M10：除上述必要 JSON 字串外，修改程式行皆不超過 200 字元；M11：保留 UMD／CommonJS，執行完整單元與瀏覽器測試。
S1：沿用既有 controller 工廠；S2：不新增策略或訂閱；S3：純函式 node:test、控制器整合與 Playwright 驗證。
