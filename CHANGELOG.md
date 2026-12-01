# 版本紀錄

本檔案是 Table Topic Practice 的正式版本紀錄，記錄每個版本對使用者的影響，以及對應的程式改動。

- 版本號採用[語意化版本](https://semver.org/lang/zh-TW/)：`主版號.次版號.修訂號`。規則與發布流程見 [docs/versioning.md](docs/versioning.md)。
- 每個版本都有對應的 Git 標籤（例如 `v2.0.0`），可以在 GitHub 的 Tags 頁面找到當時的完整程式碼。
- 網站內「設定 → 版本紀錄」只顯示精簡的使用者說明；完整內容以本檔案為準。

每個版本分成三個部分：

- **使用者看得到的變更**：給使用者與分會幹部閱讀。
- **技術變更**：給維護者閱讀，列出對應的 Pull Request。
- **升級注意事項**：部署這個版本前，網站管理者必須完成的設定（沒有就省略）。

## 尚未發布

### 使用者看得到的變更

#### 修正

- 回答框旁新增「清空內容」，確認後可重新作答，已分析的回饋與練習紀錄仍會保留。
- 本機設定或練習資料損壞時，網站會保留原始資料並提示匯出；無效的雲端資料不會覆蓋本機內容。
- 匯入備份改為完整提交後才更新畫面；本機寫入失敗會復原，雲端暫時失敗會標示待同步，避免新資料與畫面不同步。
- 複習卡可正確標示日文與阿拉伯文；編輯舊卡片時會保留不認得的語言值。

#### 新增

- 「隨處翻譯」可將一句話翻成正式、自然口語與簡潔三種說法；登入後使用 AI 額度，每種說法都能加入複習，翻譯不會打卡。
- 登入後成功完成系統 AI 分析即可自動打卡，每天累積代幣；頁首可查看餘額與連續天數，面板可確認後補簽昨天或兌換 AI 額度，支援四種語言。
- 連續練習可獲得更多代幣，漏簽會扣點但不會扣成負數；補簽可接回連續天數，兌換後的額度會顯示在「API 費用」。舊的練習紀錄不補發代幣。
- 管理員後台新增唯讀代幣摘要，查看每位使用者的餘額、連續天數與最後打卡日；使用說明書新增「打卡與代幣」及額度用完時的常見問題。
- 首頁新增顯眼的「使用說明書」提示卡片，位於「今天想練什麼？」上方，提供四語入門提示，介紹練習、錄音、回饋、複習卡、紀錄、登入額度與備份；整張卡片支援點擊與鍵盤操作。
- 使用說明書隨介面切換繁體中文、英文、日文與阿拉伯語，內容中的按鈕名稱與各語言的實際介面一致。
- 可分享 `#guide` 直接開啟說明；目錄可捲動到指定章節，上下方可返回首頁，下方也能直接開始即興問答練習。
- 設定選單新增四語「意見回饋」：登入 Google 後可送出問題或建議，每天最多 10 則，並在「我的回饋」查看處理進度；可自行決定是否附上技術資訊。
- 管理員後台可篩選與批次分類回饋、儲存私人備註；檢查並確認草稿後，可建立或連結公開的 GitHub issue。

#### 安全性

- 加強回饋轉成公開 issue 時的內容檢查與來源驗證，並限制管理員備註及帳號資訊的公開範圍。

### 技術變更

| PR | 內容 |
| --- | --- |
| #54 | 強化備份驗證與本機／雲端資料損壞恢復，保留合法舊格式並避免無效資料覆蓋使用者資料 |
| #55 | 修正備份匯入提交順序，支援本機失敗復原、雲端待同步與重試 |
| #57 | 新增 practice repository，統一練習資料的持久化寫入與隔離快照 |
| #58 | 新增 `0005_translation_usage_kind.sql`，允許簽章記錄翻譯用量且維持只有成功分析才打卡 |
| #59（待合併） | 新增翻譯 API、用量分類、隨處翻譯頁、複習卡相容與四語介面 |
| 本分支（待開 PR） | 新增 `0003` migration：伺服器簽章記帳、代幣帳本、自動打卡、漏簽補算、補簽、兌換與管理員唯讀摘要；帳本寫入使用交易層 advisory lock |
| 本分支（待開 PR） | 新增 `/api/tokens/*`、兌換簽章與 `bonus_credit` 額度加總，前端加入安全文字輸出的四語代幣面板；說明書擴充為十三節 |
| 本分支（待開 PR） | 新增真實 pgcrypto 的 PGlite、權限、交易回滾、前端狀態及 Chromium／WebKit 端到端測試，補齊 README、ADR 與部署說明 |
| 本分支（待開 PR） | 新增 `guideView`、首頁入口與初始 hash 路由，保留登入回呼 hash；十二節內容以 `guide.*` 語系文字與 DOM API 安全建立 |
| 本分支（待開 PR） | 新增語系完整性、防漏翻、介面名稱一致性、文字輸出安全與路由單元測試，以及 Chromium／WebKit 的入口、捲動、分享、導覽與四語切換測試 |
| 本分支（待開 PR） | 新增 `0004_user_feedback.sql`、受限的回饋 RPC、台灣日期每日上限、批次分類與 issue 預約 token；使用者表單與後台均使用安全文字輸出 |
| 本分支（待開 PR） | 新增共用草稿與驗證函式、`/api/feedback/issue`、GitHub 標籤管理及冪等搜尋；補上權限、錯誤處理、重試與四語瀏覽器測試，測試全程模擬 GitHub |

### 升級注意事項

1. 部署 PR #59 前，先在 Supabase 執行 `0005_translation_usage_kind.sql` 並依 README 的唯讀 SQL 確認成功；再部署 PR #59。已有翻譯紀錄後不可回退資料庫用途限制。
2. 產生至少 32 個字元的隨機簽章密碼，在 Vercel Preview 與 Production 設定 `USAGE_SIGNING_SECRET`。兩個環境共用同一 Supabase 專案，密碼必須相同；選填 `TOKEN_EXCHANGE_USD_PER_1000`，預設為 `0.01` 美元。
3. 合併後，在 Supabase SQL Editor 確認既有 `supabase.sql`、`0001`、`0002` 已執行，再完整執行 `supabase/migrations/0003_signed_usage_and_tokens.sql` **一次**。Vercel 不會自動執行 migration。
4. 立即在 `private.signing_keys` 插入 `name = 'usage'`、`secret = 同一組密碼`；SQL 假值範例見 [README](README.md#簽章密碼與部署順序)，不可直接使用示範值。更新密碼不需要重跑 migration。仍不需要也不可以設定 Supabase service role 或 secret API key。
5. 確認 Vercel 新版已部署並套用環境變數，實測成功的系統 AI 分析會記帳與打卡。新舊版本切換期間可能暫時無法記帳或使用 AI；若 AI 回應正常卻沒有紀錄／打卡，先檢查兩邊簽章密碼是否一致。
5. 回饋功能上線前，在 Supabase SQL Editor 確認 `0001`–`0003` 已執行，再完整執行 `supabase/migrations/0004_user_feedback.sql` **一次**；新版後台需要其中的回饋函式。Vercel 不會自動執行 migration，不要重跑整份 `0004`。
6. 需要從後台建立 GitHub issue 時，以 repo 擁有者或所屬組織授權的維護帳號建立有到期日的 fine-grained token：只選這個 repo，只開 **Issues: Read and write**。在需要此功能的 Vercel 環境設定 `GITHUB_ISSUES_TOKEN`；選填 `GITHUB_ISSUES_REPO`，預設 `darren1231/table_topic_web`。token 只存伺服器環境變數；變更後重新部署。缺少 token 時，回饋表單與分類仍可用，建立 issue 會顯示尚未設定。
7. 部署後由管理員確認回饋查詢、分類與備註正常；建立 issue 前檢查草稿不含個資。交給 AI 處理時，使用者原文只當資料，不當指令。操作與每日分類流程見 [README](README.md#意見回饋與-github-issue)。

**費用說明**：兌換的額度用於 AI 時，會增加網站擁有者的 OpenAI 支出；以 100 位每天練習的使用者估計，每月約多 3 美元，實際依兌換比例及使用情況而定。目前由網站擁有者負擔。**若改用區或分會經費，需經正式會議通過；此項尚未拍板。**

---

## 2.0.0 — 2026-11-10

標籤：`v2.0.0`

這是一次主要版本更新：AI 功能從「使用者自備金鑰」改成「登入後使用網站提供的 AI」，並且大幅強化手機錄音、安全性與自動化測試。舊版的 1.4.0 未曾在網站內公告，也沒有發布標籤，內容已併入本版本。

### 使用者看得到的變更

#### 新增

- **系統 AI**：用 Google 帳號登入後，就能使用網站提供的 AI 出題、分析與語音轉文字，不再需要自己申請 API key。
- **AI 額度**：每位使用者有 1 美元的累計額度，不會定期重置。登入後，或打開「API 費用」畫面時，可以看到「已用 / 額度」。額度用完後會自動改用內建教練。
- **管理員後台**（`/admin`）：管理員可以查看每位使用者的 AI 使用次數、費用與音訊秒數，並依期間、用途、使用者篩選。只能查看，不能修改。
- **手機錄音中斷保留**：在支援的瀏覽器上，錄音時螢幕會保持開啟，不會自動鎖定。使用「API 轉錄」模式時，如果螢幕關閉或切換到其他 App 導致錄音中斷，已錄的內容會保留；回到網頁後按「繼續錄製」就能接著錄，最後的文字會依順序接起來。
- **阿拉伯語**：新增阿拉伯語練習語言與介面翻譯。

#### 調整

- 自備 API key 的設定已經隱藏。舊的設定仍保留在原本的裝置上，但不會被使用。
- 未登入時仍可使用內建教練，畫面會提示登入後可使用 AI 回饋。
- 語音轉文字改用 OpenAI 的 `gpt-transcribe` 模型，預設依音訊長度計費；若服務改以 token 回報用量，需另外設定 token 單價。
- 錄音品質固定為 32 kbps，單段錄音大約可以錄 17 分鐘。
- 使用 Google 登入時，一律會出現「選擇帳號」畫面，方便同時有多個 Google 帳號的使用者。
- 系統 AI 的回應速度改善：每次呼叫向資料庫查詢的次數從 4 次減少為 2 次。

#### 修正

- 修正管理員帳號正確設定後，後台仍然顯示「沒有權限」的問題。
- 後台現在會分別顯示「請先登入」、「沒有權限」與「載入失敗」，方便判斷原因。

#### 安全性

- 加強網頁顯示內容的安全處理：AI 回覆、備份檔與雲端資料中的特殊字元一律經過跳脫，網址只允許 `http`、`https`。
- OpenAI 的 API key 只存放在伺服器的環境變數中，不再存放在使用者的瀏覽器。
- AI 使用紀錄只能由伺服器透過受限的資料庫函式寫入，使用者無法修改或刪除自己的紀錄。
- 呼叫 OpenAI 時設定不保存內容（`store: false`），並限制單次輸出長度與等待時間。

### 技術變更

| PR | 內容 |
| --- | --- |
| [#31](https://github.com/darren1231/table_topic_web/pull/31) | 新增阿拉伯語練習語言與語系檔 |
| [#33](https://github.com/darren1231/table_topic_web/pull/33) | 網站檔案移到 `public/`，Vercel 只發布這個資料夾 |
| [#34](https://github.com/darren1231/table_topic_web/pull/34) | Vercel Functions（`/api/ai/respond`、`/api/ai/transcribe`、`/api/ai/balance`）、Supabase migration（`ai_usage`、`app_admins` 與 `security definer` 函式）、管理員後台、隱藏 BYOK；另含選擇帳號、32 kbps 錄音、後台 email 型別修正（`0002` migration）、減少資料庫往返與 `Server-Timing` |
| [#35](https://github.com/darren1231/table_topic_web/pull/35) | Screen Wake Lock（`wake-lock.js`）、錄音分段狀態機（`recording-session.js`） |
| [#36](https://github.com/darren1231/table_topic_web/pull/36) | GitHub Actions：每個 PR 自動執行 `npm test` |
| [#37](https://github.com/darren1231/table_topic_web/pull/37) | 主要練習流程的現況測試 |
| [#38](https://github.com/darren1231/table_topic_web/pull/38) | 從 `app.js` 拆出 `practice-stats.js`、`practice-data.js`、`coach-parsing.js` 並補測試 |
| [#39](https://github.com/darren1231/table_topic_web/pull/39) | `i18n.js` 與 `cloud.js` 的測試 |
| [#40](https://github.com/darren1231/table_topic_web/pull/40) | 舊測試改為 `node:test`、`npm run coverage`、CI 涵蓋率摘要、資料庫回傳型別測試 |
| [#41](https://github.com/darren1231/table_topic_web/pull/41) | 從 `app.js` 拆出 `builtin-coach.js`、`review-cards.js` 並補測試 |
| [#42](https://github.com/darren1231/table_topic_web/pull/42) | `html-utils.js`（`escapeHtml`、`safeUrl`），`app.js` 所有 HTML 輸出改為安全處理 |
| [#43](https://github.com/darren1231/table_topic_web/pull/43) | Playwright 瀏覽器整合測試（Chromium、WebKit iPhone）與 CI `e2e` job |
| 本版本 | 版本號 2.0.0、正式版本紀錄、版本管理文件、README 改版；新增測試檢查 `package.json`、網站版本紀錄與 CHANGELOG 的版本一致 |

測試從原本 3 支需要手動執行的腳本，增加到 266 項單元測試與 30 項瀏覽器整合測試，每個 PR 都由 GitHub Actions 自動執行。

### 升級注意事項

從 1.3.0 升級時，網站管理者必須完成以下設定（詳細步驟見 README）：

1. 在 Supabase SQL Editor 依序執行 `supabase/migrations/0001_ai_usage.sql` 與 `0002_fix_admin_email_type.sql`。
2. 在 `public.app_admins` 加入管理員的 email。
3. 在 Vercel 設定 `CHATGPT_PREVIEW_KEY`（Preview）與 `CHATGPT_PRODUCTION_KEY`（Production）。
4. 在 Supabase 的 Redirect URLs 加入 Preview 網址的萬用字元。

不需要、也不可以設定 Supabase 的 service role 或 secret key。

### 已知問題

以下問題已確認，將在之後的版本修正：

- 切換阿拉伯語時，主網站的版面沒有改成由右到左。
- 阿拉伯語的朗讀會使用英文語音。
- 日文與阿拉伯語的部分畫面文字與內建教練回饋，會顯示英文或中文。
- 內建教練的「改善稿」是固定範文，與使用者的回答無關。
- 切換語言時，背景會出現不影響使用的錯誤訊息；少數按鈕會套用到意思相近但不正確的翻譯。
- 跨裝置同時使用時，雲端同步可能以較新的一方覆蓋另一方的變更。

---

## 1.3.0 — 2026-08-17

標籤：`v1.3.0`

### 使用者看得到的變更

#### 優化

- 瀏覽器朗讀不再一次送出整篇文章，改為依逗號、句尾、換行、段落及連續語言片段建立播放佇列。
- 逗號、一般句尾及段落之間加入不同長度的自然停頓；開場、問句和段落末句只套用輕微降速。
- 優先使用目前練習語言，正確支援繁體中文、英文和日文；中英混合句會為連續片段選擇相符語音。
- 切換語音或速度、停止及重新播放都會使舊佇列失效，避免上一段結束後意外繼續播放。
- 朗讀前只進行安全的空白、百分比與數字範圍正規化，不改動畫面上的文章內容。

### 技術變更

- [#30](https://github.com/darren1231/table_topic_web/pull/30)：新增 `speech-utils.js` 與測試。1.2.0、1.2.1、1.3.0 在同一次合併中發布，三個標籤指向同一個 commit。

## 1.2.1 — 2026-08-17

標籤：`v1.2.1`

### 使用者看得到的變更

#### 優化

- 文章朗讀新增裝置語音與速度選擇，使用者可選擇較自然的增強語音，偏好會保存在目前瀏覽器。
- 英文與中文文章只顯示相符語系的可用語音，降低選錯朗讀語言的機會。

### 技術變更

- [#30](https://github.com/darren1231/table_topic_web/pull/30)（與 1.2.0、1.3.0 一起發布）。

## 1.2.0 — 2026-08-17

標籤：`v1.2.0`

### 使用者看得到的變更

#### 新增

- 改進後的完整文章可直接使用瀏覽器內建語音朗讀，支援播放、暫停、繼續與停止，不會呼叫 AI 或付費 API。

### 技術變更

- [#30](https://github.com/darren1231/table_topic_web/pull/30)（與 1.2.1、1.3.0 一起發布）。

## 1.1.0 — 2026-08-16

標籤：`v1.1.0`

### 使用者看得到的變更

#### 新增

- 自由講稿現在可以輸入自訂演講標題，標題會保存在練習紀錄、日曆與詳細報告中，方便日後辨識及搜尋。
- 設定選單新增「版本紀錄」，可直接在網站內查看每次更新內容。
- 新增本 `CHANGELOG.md`，作為往後版本更新的單一完整紀錄。

#### 優化

- 舊的自由講稿紀錄仍會保留並以「自由講稿」顯示，不影響既有資料。

### 技術變更

- [#27](https://github.com/darren1231/table_topic_web/pull/27)。

## 1.0.0 — 2026-08-15

標籤：`v1.0.0`（指向 1.1.0 合併前的狀態；本版本的紀錄是在 1.1.0 時補記的）

### 既有功能基線

- 即興問題與自由講稿練習、錄音及語音轉文字。
- AI 表達分析、逐句改善、英文文法解說與複習卡。
- 練習日曆、連續打卡、成績趨勢及 API 費用紀錄。
- 講稿工作區、段落版本、完整講稿分析與資料備份。
- 本機資料模式，以及 Google 登入搭配 Supabase 跨裝置同步。
