# 隨處翻譯逐段加入複習

## 資料形狀

同一次翻譯呼叫回傳三種說法，每種保留 `style`、完整 `text`、說法說明 `note`，並新增
`segments: [{ source, target }]`。依語意排列並對齊原文與譯文，不另外呼叫 AI。
API 與前端各自在既有驗證邊界檢查 1–20 段、非空字串、原文最多 300、譯文最多 1200 Unicode code points，拒絕額外欄位。
不新增後端對前端模組的依賴。

`TranslationCoach.createSegmentDrafts` 是無 I/O、無輸入修改的純函式。
每段草稿使用 `sourceType: 'translation'`，`before` 為該段原文，`after` 為該段譯文。
保留 `translationStyle`、`explanationLanguage`、`translationNote`，新增從 0 開始的
`segmentIndex` 與 `segmentCount`。說法說明仍放在每張卡的背面，方便獨立複習時了解語氣，不插入原文或譯文。

ID 以 `translation-segment:` 加上 URI 編碼的 JSON 陣列組成，包含目標語言、說法、完整原文、完整譯文、段序及段落對照。
相同輸入與結果可重現，無隨機或內容雜湊碰撞；較長 ID 是避免新增結果持久化集合的取捨。
repository 仍依既有 NFC 正規化後的原文、譯文、語言及說法偵測內容重複，採用其回傳的實際卡片 ID。
重新整理後結果畫面本身仍依既有行為清空；再次取得相同結果時，從 repository 還原勾選狀態。

新增卡片明確設定 `introducedAt: null`、`dueAt: null`，進入既有每日新卡佇列。
不新增第二個持久化入口；新增經 `practiceRepository.addReviewCard`，移除與還原經複習控制器公開動作。
勾選狀態依 repository 的已提交卡片判定，區域狀態只保存忙碌與錯誤。

## 狀態、事件與轉換

- 翻譯：`idle/error/ready` 接受 submit → `loading`；有效成功 → `ready`，有效失敗 → `error`。
- 編輯原文、改目標語言、換帳號、invalidate、dispose → `idle`，增加 revision 並清除結果與操作狀態。
- `loading` 忽略重複 submit；只有目前 revision 且 owner 相同的回應可以更新畫面。
- 每個說法與段序各自記錄 `idle/pending/error`，不同段可以同時操作。
- 未收藏 → 勾選 → `pending` → 新增成功後勾選；失敗 → `error`，仍不勾。
- 已收藏 → 取消勾選 → 有複習紀錄（沿用 repetitions > 0）先確認；拒絕保留勾選。
- 確認或無紀錄 → 移至垃圾桶成功後不勾；失敗保留已提交狀態並顯示錯誤。
- 垃圾桶 → 勾選 → 還原原卡；不重建、不清除複習紀錄。
- 同段 pending 忽略重複事件；新結果、換帳號及 dispose 後忽略舊完成、錯誤與 finally。
- 確認之後、跨非同步動作之前再次檢查 owner/revision，避免舊確認或舊新增結果觸發後續還原。
- 已交給持久化動作且完成的寫入不回滾；同步本機動作仍由既有 repository 負責提交與雲端排程。

initialize/dispose 可重複呼叫；dispose 解除委派事件、帳號事件、停止朗讀並清除複製 timer。
朗讀與複製沿用既有獨立狀態及 generation，不與每段儲存互斥。

## 相容與費用

新 schema/prompt 要求 segments；若舊 AI 回應未提供，驗證允許保留舊形狀，前端草稿轉為整段唯一一段。
明確提供無效 segments 則拒絕，不靜默降級。既有整段卡不搬移、不重寫。
複習頁原已使用 before 作正面、after 作背面，此次以瀏覽器測試確認，毋須修改顯示方向。

維持 8000 output tokens，未改 AI 驗證、額度檢查或記帳順序。原文最多 300 code points、三種譯文各最多 1200，
常見分段只新增三份原文及 JSON 結構，既有上限可容納一般輸入；它不是極端 20 段長譯文的保證。
新增固定指示與重複原文／譯文會增加實際 token 數，沿用實際 usage 計費，不新增呼叫。
回應截斷仍走既有無效結果流程；不提高上限以擴大單次最大輸出成本。

## 驗證

公開介面：API 與前端結果驗證、純草稿、控制器事件及 repository 快照、瀏覽器複習畫面與新卡數。
單元／整合測試涵蓋無效段落、舊格式、重複、失敗與重試、垃圾桶、確認、過期非同步結果及 dispose。
e2e 模擬多段翻譯，勾選兩段後重新整理並重取結果，確認勾選狀態與兩張新卡；亦檢查正反面與既有聆聽／複製。
執行 npm test、翻譯用量 SQL 套件、npm run e2e；SQL 與 e2e 不並行。
