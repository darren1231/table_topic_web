# Practice repository：PR3 接線與相容入口

## 已完成的界線

- `PracticeRepository.create` 在 closure 持有唯一 root；`getSnapshot()` 回傳 JSON 隔離副本。
- `addHistory`、`clearHistory`、`addReviewCard`、`appendUsage` 是新程式使用的領域動作。
- 領域動作以完整候選 root 提交；本機寫入失敗維持舊 root，不排程雲端。成功後才發布並排程隔離快照。
- 排程若拋錯，不撤銷已完成的本機提交；雲端實際失敗仍由既有同步 UI 處理。
- 新領域 API 不提供任意 setter、`save()`、subscribe；不新增全域資料容器。舊寫入只經下述相容入口。
- `initialize()` 寫入啟動正規化結果；失敗回傳 false，資料保護封鎖期間不寫入。
- 啟動時 recovery 保留損壞原文，但用 `persistFallback: false` 將 practice 預設值的寫入交給 repository。
- 匯入透過 `replaceFromImport(practice, commitOtherKeys)` 提交；callback 為同步的 AI／語言／lease 提交流程。
- 任一本機 key 失敗時，各擁有者還原自己寫過的 key；全部成功才發布 practice root。還原失敗會顯示可恢復警告。
- 雲端透過 `attachRepository` 接線；遠端還原經 `restoreRemote` 驗證、寫入、發布，不將還原結果排程上傳。
- 替換 root 後，舊紀錄 handle 失效，避免晚到的舊寫入復活被替換的資料；保留既有雲端 reload 行為。
- 這仍沿用整份雲端覆蓋；多裝置合併與帳號隔離不屬於 PR3。

## 暫時的相容入口

- `repository.legacy` 是轉接到當前 root 的 Proxy；app.js 的 `const saved` 只綁定這個 facade，沒有資料副本。
- 讀取會跟隨最新 root；紀錄以唯一 id 定位，重複 id 的舊資料依原陣列位置定位。
- `legacy.data` 是固定 facade；property set／delete 與陣列 push／splice 等操作只建立 repository 內部的候選草稿。
- 已提交 root 始終是唯一權威資料；`getSnapshot()` 不發布未提交草稿，外部也拿不到草稿的可變參照。
- `persist()` 只連接 `legacy.commit()`；本機成功才一次發布多欄修改，失敗丟棄候選草稿並保留舊 root。
- 領域動作以目前候選草稿為基底，成功時一併提交，避免舊流程與新動作交錯時遺失修改；失敗不發布。
- 每次成功提交只排程一份隔離快照；連續提交仍沿用既有雲端 debounce。
- 新功能不得使用 `saved`／`legacy`／`persist()`。後續逐個移除舊修改方式及提交邊界，改為領域動作。
- 此 facade 是為了保留既有巢狀寫法而設的過渡入口，不是新功能的通用可變資料 API。

## 後續遷移清單：仍經相容入口的函式

以下列出讀取者及寫入者；只列範圍，不要求本 PR 一次改完。

- 備份／統計讀取：`buildBackup`、`updateBackupSummary`、`updateStats`、`renderHistory`、`calculateStreaks`。
- 圖表／日曆讀取：`trendEntries`、`filteredHistory`、`openDayDetail`。
- 報告／用量讀取：`renderSystemUsageDashboard`、`filteredApiUsage`、`renderApiUsageDashboard`、`renderCoachReport`、`openHistoryDetail`。
- BYOK 用量寫入：`recordApiUsage`；設定事件中的清除用量：`initSettings`。
- 練習卡寫入：`toggleReviewCard`、`toggleGrammarReviewCard`。
- 複習／卡片庫讀取：`dueCards`、`updateReviewBadge`、`renderReviewPage`、`filteredLibraryCards`。
- 複習／卡片庫讀取：`cardReviewTimeline`、`renderLibraryCard`、`openLibraryEditor`。
- 複習／卡片庫寫入：`rateReview`、`bindLibraryActions`、`trashReviewCards`、`restoreReviewCards`。
- 複習／卡片庫寫入：`permanentlyDeleteCards`、`saveLibraryEditor`、`bulkSetStatus`、`bulkSetDueDate`。
- 講稿讀取：`currentScript`、`filteredScripts`、`openScript`、`renderScriptComparison`。
- 講稿寫入：`newScript`、`ensureScriptWorkspace`、`saveScriptBrief`、`addScriptParagraph`、`bindScriptParagraphActions`。
- 講稿寫入：`analyzeScriptParagraph`、`applyScriptSuggestion`、`restoreScriptVersion`、`toggleScriptReviewCard`。
- 講稿寫入：`runFullScriptReview`、`setScriptStatus`、`deleteScriptPermanently`、`transcribeScriptParagraph`。

`analyzeAnswer` 的新增 history、清除 history 按鈕、`recordSystemUsage` 已改用領域動作。
舊讀取者持有 facade，不持有第二份 practice；由 `currentScript` 等取得的紀錄 handle 亦不直接暴露內部物件。
