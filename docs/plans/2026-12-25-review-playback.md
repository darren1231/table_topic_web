# 複習頁：一鍵播放今天全部

日期：2026-12-25。分支：feat/review-playback。範圍依使用者已確認的 codex-task-review-tts.md；任務檔不加入 git。

## 行為

- 複習頁語言篩選下方提供「播放今天全部」及停止鍵；空佇列時停用並維持原有空狀態。
- 使用當下 buildReviewQueue 結果：重新學習優先、到期順序、新卡穿插、每日上限與目前語言篩選全部沿用。
- 每張卡先說簡短的「第 N 張」，再說原句提示 → 停頓 → 原文 → 改善句提示 → 停頓 → 改善內容；有文法欄位才加入文法提示與內容。
- 提示語依介面語言，內容透過 buildAdviceChunks 的原有語言辨識與分段播放；共用已儲存的聲音／速度設定。
- 只聽不評分，不設定 introducedAt、不寫 reviewEvents、不使用新卡名額、不寫任何 practice 資料。
- 複習、分析建議及完整稿共用一個 speech controller；開始另一段朗讀會先終止舊播放。

## 責任與介面

- review-card-presentation.reviewSpeechTexts(queue, labels)：純函式，只把已排好且已篩選的佇列轉成文字清單；不重排、不操作 DOM、不修改輸入。
- review-ui：管理按鈕、目前語言、playbackRevision 與播放中的顯示狀態；透過注入的 playTexts／stopPlayback 能力呼叫共用控制器。
- speech-controller.playTexts(texts, { language, onEnd })：使用原有佇列代次與 buildAdviceChunks，讀取既有設定，負責語音、timer 與 wake-lock speech 租約；結束先釋放資源再通知呼叫端。
- app.js：只將 speechController.playTexts／stopAll 公開函式注入 review-ui；既有 onLeave 連接沿用。
- review-ui 的 dispose 僅停止自己擁有的播放並解除自己的按鈕事件；共用 speech controller 的全域生命週期由其 dispose 管理，其他功能仍可使用。
- 無新增持久資料、套件、框架或建置工具，維持 UMD／CommonJS。

## 狀態與合法轉換

| 目前狀態 | 事件 | 下一狀態與副作用 |
| --- | --- | --- |
| idle | 有卡片時按播放 | playing，取得 speech 租約，播放當下佇列文字 |
| idle | 空佇列按播放 | idle，不呼叫語音引擎，按鈕停用 |
| playing | 再按播放 | playing，忽略重複點擊 |
| playing | 自然完成／錯誤／停止 | idle，清 timer、取消或結束語音、釋放租約並還原按鈕 |
| playing | 語言／名額／評分／揭曉造成重繪、dispose | idle，先遞增 playbackRevision 再取消舊播放；舊 callback 不更新畫面 |
| playing | 離頁、隱藏、pagehide、開始另一段朗讀 | idle，共用 speech 控制器停止舊佇列並通知 view |
| 任一狀態 | 舊代次 callback／timer | 不變，忽略舊結果 |

onEnd 是一次性播放結束通知，沒有新增 subscribe 或事件匯流排；呼叫端錯誤不影響租約釋放。
完整稿與分析建議的分段、速度、聲音、暫停與既有按鈕行為不變。

## 驗證

- TDD：先確認純文字轉換入口、共用 playTexts 入口及複習頁播放鍵缺少的紅燈，再最小實作並擴充失敗與取消案例。
- 純函式測同已篩選佇列順序、名額、空欄位、提示及可選文法；輸入快照維持相同。
- 真實 repository＋review-ui＋假語音引擎整合：播放前後 snapshot 相同、零寫入、無 reviewEvents、無 introducedAt 變更；完成／停止／錯誤／重繪／隱藏／dispose／取代均釋放租約且忽略舊 callback。
- 共用控制器測建議與複習互相取代、完成通知在釋放租約之後、設定不寫回。
- Playwright stub speechSynthesis：確認重新學習 → 到期 → 名額內新卡的實際 speak 順序、語言篩選、停止、重繪及導覽釋放、空狀態與今日新卡數不變。
- 執行完整 npm test、npm run e2e、四語完整性、文件連結與修改行長檢查；手機版截圖另做目視檢查。
- 手機實測仍需確認真實聲音、中英混合切換、長時間保持螢幕，以及停止／離頁／切背景後作業系統資源釋放。

新複習入口會在取消舊佇列後恢復仍處於 paused 的語音引擎，再開始播放；僅作用於 playTexts，不更動原完整稿或建議按鈕流程。此接續情境先以失敗測試確認，再做最小修正。

目前選定的語言篩選也提供內容語言的預設值；全部語言時使用介面語言作預設。提示語始終由介面語言翻譯，讓日文漢字不因英文介面被誤判為中文。此情境已先確認紅燈再補修正。
