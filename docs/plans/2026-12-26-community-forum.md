# 社群論壇第一版

範圍依 codex-task-community.md，分支 feat/community-forum。只做本機 commit，不 push、不修改 docs/boundaries.md、不套用正式資料庫。

## 與 2026-12-23 規劃的差異

- 直接建立全體已登入使用者可見的論壇，不做分會空間或邀請碼。
- 分享僅用本機規則提示 Email、電話、網址與長串數字，不呼叫 AI、不自動改寫。
- 心得筆記 PR #73 已關閉，本次從 main 建立，不帶入該功能。
- 額度、收藏、讚及檢舉一併實作；無留言、追蹤或公開匿名訪客瀏覽。

## 資料與權限

community_profiles 保存本人暱稱、匿名選擇與守則同意。community_posts 只保存發布預覽確認的白名單內容，不引用私人 user_data。
公開內容包含標題、原句、改善句、文法欄位、語言、標籤；topic／question 預設空白，使用者勾選才帶入。
列表固定每頁 20 筆摘要，只有 id、時間、標題、原句 excerpt 與改善句 after 各前 120 字、語言、暱稱、讚數與收藏數；點開才取得完整內容，不傳作者 Email 或 UUID。

所有社群表啟用 RLS 並撤銷直接讀寫權限。公開 RPC 檢查已確認登入者；管理員額外透過既有 app_admins 與 auth.users 確認身分，不信任可修改的 user_metadata。
SECURITY DEFINER 的 RPC 為使用者指定架構，固定空 search_path、完整 schema 名稱，撤銷 PUBLIC／anon 權限後僅授權 authenticated。
內部函式位於 private，不授權瀏覽器角色。SQL Editor 手動執行 0006 前須已有 0001～0005。

## 原句／改善句對照修正（使用者測試回饋）

- 0006 已由使用者套用正式 Supabase，保持原檔不變；新增 0007_community_list_after.sql，以 create or replace 更新 community_list。
- 新列表在原有 excerpt 外回傳 left(content->>'after',120)，沿用登入驗證、20 筆分頁、排序與既有 EXECUTE 權限；不變更資料表或獎勵。
- 前端允許缺少 after 的舊摘要，只顯示原句並可開啟全文；若 after 存在，必須是最多 120 個 Unicode 字元的字串，其他未知欄位仍拒收。
- 列表與全文共用 comparison-card／sentence-before／sentence-after 呈現，保留背景色與原句／改善句標籤；社群專用樣式在桌面左右雙欄，手機上下排列，不改動分析結果樣式。
- 全文文法、題目等補充資訊置於對照卡下方；使用 textContent 及 translate="no" 保留原文，避免執行使用者標記。
- 收藏卡片庫原有兩句格式及複習翻面流程無需修改，以 e2e 驗證收藏卡的原句與改善句皆保留。

## 收藏與獎勵

- 收藏先由伺服器 RPC 建立防重紀錄與獎勵，再由 practice-repository.saveCommunityPost 驗證並複製為新卡，introducedAt／dueAt 均為 null。
- 本機失敗不宣稱成功；重試同一 RPC 不重給獎勵，再嘗試本機提交。若貼文已下架，既有收藏者可取回自己首次收藏的快照，其他人無法新收藏。
- 社群來源 ID 防止重複建卡，包含已封存或垃圾桶的既有副本；作者下架或管理員隱藏不會刪除個人副本。
- 2026-12-27 決定獎勵改為既有每日簽到的代幣。可調 SQL 常數 community_reward_tokens()=20、community_reward_cap()=10；每次他人首次收藏加 20 代幣，每位作者每台北日最多 10 次（200 代幣）。
- token_ledger.kind='share_reward'、amount=20，不寫 detail.credit_usd；token_status.balance 加總既有帳本。使用者可循既有代幣兌換流程換取 AI 額度，get_my_ai_balance 的 bonus_credit 僅納入 exchange。
- 分享代幣不視為 check_in／makeup，不增加簽到連續天數；settle_missed_days 會納入其餘額扣罰，makeup_yesterday 可使用代幣並退回昨日罰款。餘額不足的補簽整筆回滾。
- 自收藏無獎勵；同一人對同一貼文只考慮首次收藏。取消僅更新 active，不刪紀錄；超過上限的首次收藏不在隔日補發。
- 收藏與帳本同一交易，以使用者／貼文鎖防重、既有作者代幣鎖序列化每日跨貼文上限。帳本失敗整筆收藏回滾。
- 個人卡片與伺服器收藏並非跨裝置原子交易，文件與錯誤提示保留本機重試語意。

## 模組責任

community-domain：純個資範圍偵測、白名單轉換、Unicode 長度與遠端內容驗證。
community-adapter：Supabase RPC／Auth 協定及錯誤映射，不操作 DOM、不 toast、不洩漏上游細節。
community-ui：論壇、預覽、個資標示、登入狀態與操作生命週期，明確注入 repository 公開動作。
practice-repository：唯一個人複習資料擁有者，持久化成功才發布與同步。
app.js：只建立依賴及串接公開介面。既有 UMD／CommonJS、無新框架或建置工具。

## 驗證與依據

TDD 先測個資範圍、欄位轉換／驗證、repository 零寫入／失敗／防重，再擴充 SQL、adapter、controller 與瀏覽器流程。
SQL 沿用專案的 PGlite 真實 PostgreSQL 測試，涵蓋存取拒絕、公開摘要、獎勵規則、交易回滾與管理員操作。
收藏來源的備份往返及無效來源匯入零寫入有獨立測試；既有匯入流程測試帶入 community 卡片，驗證本機各鍵失敗、雲端拒絕／逾時及重試保留來源。
整體執行 npm test 與 npm run e2e；正式資料庫套用及真實多連線壓力驗證由使用者依完成報告執行。

## 前端狀態與合法轉換

| 範圍 | 事件 | 狀態／副作用 |
| --- | --- | --- |
| 帳號生命週期 | 初始化／Auth 回呼 | 以 owner ID 區分身分；換帳號遞增 revision，清除列表、全文、預覽及草稿，關閉對話框。 |
| 論壇 | 進入／重整／分頁 | idle → loading → ready／error；每頁 20 筆摘要，忙碌時不重送，舊 listVersion 回應不覆蓋新頁。 |
| 全文 | 開啟／關閉／離頁 | 新 detailVersion；只有相同 owner／detailVersion 的回應可顯示，關閉後舊回應不再更新 DOM。 |
| 預覽 | 分享卡片 | 讀取本人設定，private card 僅在本機轉白名單；topic／question 預設空白，載入設定時不可發布。 |
| 發布 | 確認 | idle → publishing → success／error；先保存本人暱稱與守則，確認代次仍有效才發布預覽內容。 |
| 收藏 | 按收藏 | idle → saving → success／error；RPC 成功後再驗證、提交本機卡片，提交前確認 owner 與 repository generation。 |
| 讚／檢舉 | 使用者操作 | 各自獨立 busy，回應只合併相關欄位；按讚與收藏並行不互相覆蓋狀態。 |
| 下架 | 作者確認 | withdrawing → 關閉全文並刷新列表；伺服器檢查作者，不依賴前端按鈕可見性。 |
| 管理 | 載入檢舉／隱藏 | 管理員驗證通過後才啟用，按需載入；owner 重設後拒收舊回應，dispose 解除事件。 |
| 任一 | dispose | 遞增代次、退訂 Auth、清除 timer／listener 與畫面資料；舊 callback 不得發布成功。 |

離頁、關閉或換帳號只能取消前端接收結果，不能撤銷已送達伺服器的交易。收藏重試採伺服器快照與永久防重紀錄，
避免本機失敗或回應遺失重複發獎勵；取消後若發布已送出，可由原作者登入後在論壇下架。
帳號相同時的 Token refresh 不清除草稿；資料匯入或遠端替換改變 repository generation 後，舊收藏結果不得寫入新資料。

貼文及收藏副本以純文字呈現，translate="no" 防止 UI 語言切換改寫原句／改善句；HTML 以 textContent 或跳脫後文字顯示，不執行使用者標記。

## M1–M11 與行長

| 項目 | 自查 |
| --- | --- |
| M1 | app.js 新行只建立依賴、初始化、串接分享／收藏／導航／語言刷新公開介面。 |
| M2 | owner、revision、表單、列表與忙碌狀態位於 controller closure；模組只輸出既有 UMD 靜態工廠。 |
| M3 | community-domain 不讀 DOM、網路或儲存，不修改輸入；adapter 不操作 DOM 或 toast。 |
| M4 | UI 只取得指定 adapter 與 repository 的具名動作、來源狀態／generation 查詢，不持有整份私人資料。 |
| M5 | 個人卡片只經 saveCommunityPost／既有 repository 動作提交，沒有直接 localStorage 寫入或第二份可變真相。 |
| M6 | 快照隔離、儲存失敗無成功與無同步、重複來源防重及安全重試均以公開動作測試。 |
| M7 | initialize／dispose 可重複，動態列表重繪移除舊 listener，Auth 退訂與排程清理有測試。 |
| M8 | 身分、預覽、列表及全文分開記錄代次；收藏／讚／檢舉分別追蹤 busy；換帳號、匯入、取消及 dispose 測舊回應。 |
| M9 | RPC 結果先驗證才進 repository；來源 ID 隨備份保留並驗證。伺服器再次驗證內容、角色、所有權及獎勵資格。 |
| M10 | 程式修改行不超過 200 字元；四語系完整教學訊息依既有單行 JSON 格式列為必要長字串例外。 |
| M11 | UMD／CommonJS 與原有載入格式保留；實際頁面包含新增模組順序，Node 與兩種瀏覽器均驗證。 |

必要長字串例外是 guide.section7.item4：public/locales/zh-TW.json:522、en-US.json:522、ja-JP.json:528、ar.json:522。
理由為完整的四語系操作指南採既有每個 JSON 訊息一行，不把文字拆成無意義的片段。
S1 沿用 controller 工廠，純函式直接匯出；S2 未新增策略或 subscribe 抽象（Auth 訂閱是既有 SDK 的具體能力）；S3 採公開介面與實際 SQL／瀏覽器驗證。

## 完成驗證與部署界線

- 2026-12-27 對照卡修正的 npm test：657 passed，四語系 809 個 UI 訊息驗證通過。
- 完整 npm run e2e：160 passed、8 skipped、0 failed；跳過的是既有 WebKit 假麥克風錄音案例，Chromium 對應案例已執行。
- 社群 e2e 共 12 項，涵蓋兩種瀏覽器的列表／全文對照、手機上下排列、舊 RPC 相容、收藏卡片庫與複習翻面。
- SQL 的 12 項社群測試載入完整 0001–0007，包含雙摘要 Unicode 120 字截斷、全文保留、RPC 權限不變及既有獎勵／扣罰規則。
- PGlite 六個 SQL suite 使用 `--test-concurrency=1` 依序執行共 89 passed，避免分檔並行造成記憶體不足。
- 文件相對連結、staged diff 與行長檢查通過，已目視檢查桌面及 iPhone 的預覽／全文截圖。
- 本次 0007 僅在隔離的 PGlite 資料庫測試，未由本任務套用正式 Supabase，未執行遠端 Advisors 或修改 migration history。
- 0006 已套用正式 Supabase，不修改也不重跑。已安裝者整檔執行 0007 一次；首次安裝確認 0001–0005 後依序執行 0006、0007，各一次。成功後檢查 RPC 權限與 Database Advisors，再用兩個真實測試帳號驗證。
- 多連線並行收藏的資料庫壓力、真實帳號切換及正式 OAuth／同步需部署後人工確認；本機測試未對正式帳號或資料產生副作用。

Supabase 官方文件已核對：

- [Database functions](https://supabase.com/docs/guides/database/functions)：RPC、SECURITY DEFINER 的 search_path、擁有權檢查與撤銷預設執行權限。
- [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)：公開 schema 的 RLS 與資料存取控制。
- [Changelog](https://supabase.com/changelog.md)：檢查近期與本次資料庫／RPC 用法相關的變更；本功能不使用 http extension 或新增 SDK 版本。
