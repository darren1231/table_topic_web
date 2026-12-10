# 複習新卡佇列：目前架構改寫

日期：2026-12-10。行為參考 [PR #45](https://github.com/darren1231/table_topic_web/pull/45)；不合併或 cherry-pick 舊分支。使用者測試後調整為手動勾選建卡，其餘佇列規則保留。

## 範圍

- 分析完成後只保存紀錄，改善比較句及錯誤文法修正的勾選框預設不勾選。手動勾選才建立佇列卡，取消勾選移入垃圾桶，再勾選恢復且不重複建卡。
- 每日 0–200 張，預設 10；首次評分才引入並使用全語言共用名額，本地午夜換日，不累積。
- 到期卡不限量，重新學習優先，其餘由舊到新，新卡依固定比例穿插。
- 語言篩選在新卡選取之前進行；首頁與徽章顯示全部語言，複習頁同時顯示目前及全部語言。
- 佇列新卡批次設定日期直接引入，沒有首次評分事件，因此不使用當日名額。
- 舊卡以 createdAt 補 introducedAt，維持原排程；新增設定隨備份及雲端資料往返。

## 模組與提交責任

- review-cards.js：公開純函式選卡、計數、分析選項、卡片 draft、引入、評分與批次日期計算；不改輸入。
- practice-data.js：沿用既有原地正規化契約，新增舊卡升級及備份驗證；匯入先驗證再提交。
- practice-repository.js：唯一持久資料擁有者，addHistory、addReviewCard、setNewCardsPerDay、rateCard 與批次動作先寫入再發布。
- practice-controller.js：分析紀錄透過 addHistory 保存；手動勾選透過 addReviewCard 建卡，introducedAt 與 dueAt 皆為 null；結果與歷史報告的取消／恢復只走公開 review 介面。
- practice-report.js：比較句與文法修正共用公開 analysisPairs，使用穩定來源 ID 呈現勾選。
- review-ui.js：控制器 closure 保管篩選與生命週期；設定 listener 可重複初始化／釋放，錯誤時還原設定值。
- app.js：僅補公開動作的委派連接；維持 UMD／CommonJS，不引入套件或建置流程。

## 狀態與驗證

本次不變更非同步狀態機；沿用分析 requesting → ready／error／discarded 與既有過期結果保護。
新卡為 queued（introducedAt、dueAt 都為 null）；評分或批次日期設定後進入 scheduled；取消勾選進入 trashed，明確再勾選才 restore。
設定與 repository 提交均同步；寫入失敗不發布記憶體或同步排程。

TDD 以公開函式及 repository 動作先確認紅燈再實作，並適配舊 PR 的排序、名額與本地午夜案例。
驗證包含不可變輸入／快照、本機寫入失敗、重試、語系完整性、控制器事件與完整 npm test、npm run e2e。
瀏覽器沿用目前 hash 導覽；跨日案例重新載入頁面以重新計算。

## 相容性

rateReview 回傳 { card, previousIntervalDays }，bulkSetDueDate 回傳新陣列；所有既有呼叫端已轉接。
未觸及的 bulkSetStatus 沿用舊的草稿修改契約，僅由 repository 對自己的複本呼叫。
不新增 subscribe、策略或全域可變容器；沒有新非同步流程。

首次評分事件增加可選 introducedNewCard 布林值，以區分當天建立的舊卡與真正的佇列引入。
舊 PR 備份沒有此欄位時，仍使用 introducedAt 與第一筆事件的本地日期相交判定；新寫入則明確標記，舊卡首次評分不占名額。
備份驗證要求未引入卡的 dueAt 也為 null，並檢查新事件欄位型別。

卡片庫編輯保留新卡的空日期；只改文字不引入，明確指定日期才直接排程且不占名額。補控制器、repository 與雙瀏覽器測試。

## 手動建卡需求調整

移除 addAnalysisHistory、queueAnalysisCards 與沒有生產呼叫端的 cardsFromAnalysis，自動建卡路徑不再保留。
分析與選卡分別提交；分析失敗不會建卡，手動建卡寫入失敗不發布卡片或成功通知。
勾選文法修正使用 grammarIndex，改善比較句使用 comparisonIndex，避免把 grammar:0 寫進數字欄位。
先確認「分析後 0 張、手動勾選加入、取消移除、再勾恢復」與文法選取的紅燈，再實作並重跑公開介面與完整瀏覽器測試。
原有每日名額、首次評分、排序、計數、批次排程、再一次歸零及舊卡升級均維持原規則。
