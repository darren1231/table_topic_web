# Practice repository：簡化後的讀寫界線

## AI 設定與呼叫路徑

- `AiSettings` 唯一持有 AI 設定；以 `getSnapshot`、`getActiveProject`、`getProjectFor` 唯讀，專案異動走具名動作。
- 備份匯入先由多鍵提交寫入儲存，再以 `replaceAll(..., { persist: false })` 發布記憶體快照。
- 系統 AI 請求由 `SystemAIGateway` 持有 owner、用量寫入、餘額與打卡協調；呼叫端負責呈現。
- BYOK 只提供啟用時的 provider adapter；不選 provider、不處理系統 AI fallback，透過 gateway 共用用量記錄。

## 公開入口

- 唯一已發布 root 留在 factory closure；發布前 deep-freeze 整棵資料，外部拿不到未凍結的原始 root。
- getSnapshot() 維持 JSON 隔離副本的契約，副本可修改，不影響內部。
- getReadOnlySnapshot() 是另外命名的普通唯讀物件入口；同一版本回傳相同的 deep-frozen root，沒有深層 Proxy。
- 畫面及備份在函式入口取得唯讀快照，再直接存取普通欄位／陣列；跨 helper 取得同一已發布版本不會重新複製資料。
- addHistory、clearHistory、addReviewCard、appendUsage 及複習卡具名動作都經 repository 提交。
- 本機寫入成功後才發布，然後傳一份凍結的唯讀資料給同步排程；cloud 在真的排程時保留自己的佇列副本。
- 已發布 JSON 字串僅作為同步更新的不可變序列化快取；用於 getSnapshot 副本與略過無變更提交，不是第二份可變資料。
- 不新增 subscribe、框架、建置工具或全域資料容器。

## 替換與恢復

- initialize 寫入啟動正規化結果；失敗回傳 false，資料保護封鎖期間不寫入。
- recovery 保留原始損壞文字，practice 使用 persistFallback: false，預設值由 repository 提交。
- 匯入仍經 replaceFromImport，全部本機 key 成功才發布；部分失敗由各資料擁有者還原。
- cloud 還原經 restoreRemote，不回傳上傳；保留既有 reload 行為。
- getGeneration 只在匯入／遠端替換成功時增加；一般用量或 history 提交不讓同一次 AI 請求失效。
- 舊唯讀快照仍可讀，寫入流程不得把它當成目前資料。
- 匯入／還原、換帳號或紀錄消失後，不存舊結果，顯示四語 practice.resultDiscarded 提示並恢復按鈕。
- `PracticeController.analyze` 亦檢查此 context；請求的實際用量先記錄，回應失效不撤銷費用或自動重送。
- 既有整份雲端覆蓋及帳號隔離議題另案處理。

## 剩餘相容入口

- 僅保留 legacy.withDraft(callback)：同步取得 repository 擁有的候選副本，callback 結束後一次本機提交。
- callback 不可為 async、回傳 thenable 或呼叫巢狀資料動作；違反時不發布、不排程。
- callback 外取得的是已凍結的唯讀資料；callback 回傳資料另行隔離，保留的 draft 在提交後也不能修改 root。
- 已移除 legacy.data、legacy.commit、全域 saved 及 persist()。新功能不使用 legacy.withDraft，逐項改為領域動作。
- 確認／驗證失敗且資料未變時，不寫入也不排程；儲存失敗維持舊 root。

### 明列的舊寫入者（後續逐項移除 withDraft）

- initSettings 清除 apiUsage 時仍使用 legacy.withDraft；此為目前唯一的 app.js 相容寫入者。

其餘原有讀取者已使用唯讀快照，不再列為可變相容入口。`PracticeController.analyze`、清除 history 按鈕、`SystemAIGateway.recordUsage` 使用領域動作。

- 領域動作只複製變動的集合；未變動的深凍結分支安全共用。legacy.withDraft 仍以完整 draft 提供過渡期隔離。

- `PracticeScriptActions.capture`／`discardIfStale`：保護 `PracticeController.analyze` 的非同步結果。

## 練習流程控制器

- `PracticeController` closure 擁有 mode、題目草稿、講稿草稿、目前題目索引與最近 history id；`app.js` 只透過公開方法切換、出題、分析及重設草稿。
- `validateAnalysis`、`switchPracticeDraft`、`createHistoryEntry` 是純函式；分析仍由既有 coach 介面執行，history 仍由 repository `addHistory` 提交。
- `PracticeReport` 純函式輸出教練報告與歷史詳情 HTML；事件綁定及朗讀仍由組裝端的公開控制器介面連接，不再臨時改 DOM id。
