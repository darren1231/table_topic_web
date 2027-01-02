# Table Topic Practice

即興演講（Table Topics）與備稿演講的練習網站。輸入主題就能產生題目，錄音或打字作答後，由 AI 教練給予結構、內容與流暢度的回饋，並把需要加強的句子做成複習卡。

- **目前版本**：2.0.0（[版本紀錄](CHANGELOG.md)）
- **支援語言**：繁體中文、English、日本語、العربية
- **網站架構**：靜態前端（`public/`）＋ Vercel Functions（`api/`）＋ Supabase（登入、同步、AI 用量）

## 目錄

- [主要功能](#主要功能)
- [架構總覽](#架構總覽)
- [開發者快速開始](#開發者快速開始)
- [測試](#測試)
- [部署與設定（網站擁有者）](#部署與設定網站擁有者)
- [系統 AI 與額度](#系統-ai-與額度)
- [打卡與代幣](#打卡與代幣)
- [管理員後台](#管理員後台)
- [意見回饋與 GitHub issue](#意見回饋與-github-issue)
- [資料與隱私](#資料與隱私)
- [新增或修改語言](#新增或修改語言)
- [版本與變更紀錄](#版本與變更紀錄)
- [文件索引](#文件索引)
- [常見問題](#常見問題)

## 主要功能

**使用說明**
- 網站內使用說明書（四種語言）：在首頁標題上方開啟，依介面語言顯示操作步驟與常見問題；可分享 `#guide`、透過目錄跳到章節，或直接開始練習。

**練習**
- 即興問答：依主題產生題目，限時作答。
- 自由講稿：自訂演講標題，錄音或打字。

**語音**
- 瀏覽器即時語音辨識，或錄音後交給 AI 轉成文字。
- 在支援的瀏覽器上，錄音時螢幕保持開啟；使用 API 轉錄時，錄音被中斷會保留已錄內容，可以接著錄。
- 複習卡內可按「▶ 播放這張卡」，翻面前後都只朗讀目前這張：原句提示、停頓、原句 → 改善句提示、停頓、改善句 → 可選文法說明，不報卡片編號。評分或換卡即停止，沒有卡片時不顯示按鍵；只聽不評分、不引入新卡、不使用當日名額。
- 分析結果可「播放全部建議」，依畫面順序朗讀各區標題、總評、改進重點、原句與改善句及文法說明；先說「原句／改善句」並停頓，再唸內容，不包含完整稿。
- 建議與完整稿共用聲音／速度設定、同時間只播放一段；中英混合內容依片段換聲，日文與阿拉伯文也依內容語言播放。停止、播完、錯誤或離頁會釋放朗讀的螢幕保持租約。
- 完整稿保留原本獨立播放鍵與分段、停頓、速度、聲音選擇及暫停／續播操作。

**回饋與複習**
- 社群論壇：從目前複習卡或卡片庫按「分享」，先修改發布預覽、檢查疑似個資，設定暱稱或匿名並同意守則，確認後才公開給所有登入使用者。題目／主題預設不帶入，不傳錄音、逐字稿、評分或複習進度，也不呼叫 AI 改寫。
- 論壇依最新分頁，每頁只取得 20 筆摘要，點開才載入全文。可按讚／取消、檢舉、收藏進自己的新卡佇列；作者可下架，管理員可載入檢舉並隱藏貼文，已收藏副本仍保留。收藏沿用每日新卡名額與間隔複習，同一來源不重複建卡。
- 分享獎勵：他人首次收藏時，作者獲得 20 代幣，每位作者每台北日最多 10 筆（200 代幣）；自收藏與重複收藏不計，取消再收藏不重給。SQL 常數可調，代幣可透過既有流程兌換 AI 額度；本機收藏寫入失敗可安全重試。
- AI 教練：評分、優點、逐句改善與英文文法解說。
- 內建教練：不需要登入、不呼叫 AI，提供基本回饋。
- 複習卡：分析完成後，改善比較句與文法修正預設不勾選；手動勾選才加入新卡佇列，取消勾選可移到垃圾桶，再勾選可恢復。卡片庫支援搜尋、篩選與批次管理。
- 每日新卡數預設 10，可設為 0–200；所有語言共用名額，以裝置本地午夜換日。第一次評分才使用名額，未使用的名額不累積、不補發；設定隨備份與雲端同步。
- 到期複習不限量，重新學習優先，其餘依到期時間由舊到新，新卡平均穿插。首頁、選單徽章與複習頁共用計數，複習頁另顯示目前語言與全部語言數量。
- 對佇列新卡批次設定日期會直接排程，不使用當日名額；舊卡升級維持原到期狀態。
- 隨處翻譯：輸入一句話、選擇目標語言，取得正式、自然口語與簡潔三種說法；登入後使用 AI 額度，AI 在同一次翻譯中依語意切段，勾選的小段各存一張新卡（預設不勾），受每日新卡上限控制，不計入打卡。閃卡正面是原文、背面是譯文；取消勾選移至垃圾桶，有複習紀錄時會先確認，再勾選即可還原。既有整段卡保留，舊結果缺少分段時以整段呈現。翻譯結果每張卡可聆聽／停止及複製譯文本身，使用既有聲音與速度設定。

**紀錄**
- 練習日曆、連續打卡、成績趨勢與 API 費用明細。
- 完整資料匯出與匯入。
- 本機模式，或用 Google 登入跨裝置同步。

**AI 與管理**
- 登入 Google 後使用網站提供的系統 AI，不需要自備 API key。
- 每人 1 美元累計額度，用完自動改用內建教練。
- 登入後成功完成 AI 分析可自動打卡、累積代幣，並用代幣兌換額外 AI 額度。
- 管理員後台（`/admin`）查看每位使用者的用量、費用、代幣與連續天數。
- 登入後可從設定選單送出問題或建議、查看處理進度；管理員可分類、寫備註，確認草稿後建立公開的 GitHub issue。

**贅字與語速**
- 錄音練習報告顯示原始逐字稿的贅字次數、各詞次數與語速，趨勢頁比較自己的每分鐘贅字與語速；不增加 AI 呼叫。辨識可能省略部分贅字。

## 架構總覽

設計模式、依賴規則與協作流程見 [AGENTS.md](AGENTS.md)。

```text
瀏覽器（public/）
  ├─ 靜態網頁、練習邏輯、語系檔 ──────────── Vercel 靜態網站
  ├─ /api/ai/respond、/transcribe、/balance ── Vercel Functions（api/）
  │                                              ├─ OpenAI（key 只在伺服器）
  │                                              └─ Supabase（以使用者本人的登入憑證呼叫）
  ├─ /api/tokens/status、/makeup、/exchange ── Vercel Functions ── Supabase
  ├─ /api/feedback/issue ─────────────────── Vercel Functions ── GitHub、Supabase
  └─ Google 登入、雲端同步、回饋表單與後台查詢 ── Supabase
```

| 目錄或檔案 | 內容 |
| --- | --- |
| `public/speech-metrics.js` | 純函式統計四語贅字、計算字／詞每分鐘語速，並與最近十筆同語言練習比較。 |
| `public/` | 網站本體，Vercel 只發布這個資料夾 |
| `public/app.js` | 主程式 |
| `public/*.js` | 共用與介面模組：`practice-stats`、`practice-data`、`coach-parsing`、`builtin-coach`、`review-cards`、`html-utils`、`system-ai`、`token-ui`、`usage-stats`、`wake-lock`、`recording-session`、`speech-utils`、`coach-result-utils`；回饋功能使用 `feedback-ui` 與前後端共用的 `feedback-issue-draft` |
| `public/recording-controller.js` | Owns recording lifecycle, browser recognition, and segmented transcription. |
| `public/token-ui.js` | 代幣 API client 與面板控制器，封裝 owner 狀態、呈現與動作流程。 |
| `public/system-ai-ui.js` | 管理系統 AI 的帳號身分、額度狀態、餘額刷新與畫面呈現。 |
| `public/ai-settings.js` | 唯一持有 AI 專案設定；提供隔離快照與明確的專案提交動作。 |
| `public/system-ai-gateway.js` | 依專案路由系統 AI 與 BYOK，使用 owner-scoped client，統一記錄用量且不操作 DOM。 |
| `public/coach-system.js` | 組裝教練提示詞並協調內建教練、系統 AI 與 BYOK，含逐字稿語言漂移保護。 |
| `public/speech-controller.js` | 封裝複習／建議／完整稿共用朗讀佇列、互斥控制、生命週期、螢幕保持租約及設定；建議與 playTexts 共用內部文字清單啟動流程。 |
| `public/practice-stats-ui.js` | 管理日曆、趨勢圖、語言篩選與月份導覽的畫面狀態。 |
| `public/practice-report.js` | 提供建議朗讀文字清單純函式，將教練報告、複習對照句與歷史詳情轉成安全的 HTML 字串。 |
| `public/practice-controller.js` | 管理問題練習與自由講稿草稿、出題、分析、歷史提交、手動勾選建卡及結果過期保護。 |
| `public/practice-repository.js` | 持有唯一的練習資料，提供歷史、手動建卡、首次評分、每日名額設定與用量等領域動作及隔離快照 |
| `public/review-cards.js` | 純邏輯：每日共用名額、確定性穿插佇列、分析選項、卡片草稿與不可變的評分及批次排程 |
| `public/review-ui.js` | 管理每日新卡設定、共用計數、目前卡片朗讀與卡片庫的呈現、篩選、分頁、選取、編輯及複習操作 |
| `public/community-domain.js` | 個資位置偵測、公開內容白名單、欄位驗證與收藏轉卡片的純邏輯 |
| `public/community-adapter.js` | 社群 RPC／Auth 協定、摘要與全文驗證、公開錯誤映射，不操作 DOM |
| `public/community-ui.js` | 使用者論壇與發布預覽、帳號切換及取消保護 |
| `public/practice-script-actions.js` | 為 `analyzeAnswer` 記錄 owner 與 generation；資料替換或帳號切換後丟棄過期結果。 |
| `public/byok.js` | 只封裝啟用時的 BYOK 供應商請求、專案設定、計價與 API 轉錄；不選擇 provider，也不呼叫系統 AI。 |
| `public/storage-recovery.js` | 偵測損壞的本機資料，保留原始內容並引導使用者恢復 |
| `public/backup-import.js` | 協調已解析備份的本機多鍵提交、失敗回復及雲端待同步與重試 |
| `public/practice-display.js` | 將舊版或不規則練習／AI 結果正規化為安全顯示資料，並在 `_displayOriginals` 保留被修正的原值 |
| `public/translate-ui.js` | 管理隨處翻譯頁的輸入、非同步狀態、結果與複習卡操作 |
| `public/translation-coach.js` | 驗證翻譯結果契約並建立複習卡草稿，不處理 DOM 或網路 |
| `public/navigation.js` | 依網址 hash 切換頁面，並保留 OAuth 登入回呼網址 |
| `public/review-card-presentation.js` | 統一複習卡語言、來源與風格標示，並安全產生顯示內容 |
| `public/cloud.js` | Google 登入與雲端同步 |
| `public/i18n.js`、`public/locales/` | 多語系 |
| `public/admin/index.html`、`public/admin/shell.js` | 繁體中文後台外殼、Google 登入、直接管理員判定及 hash 導覽 |
| `public/admin/text.js` | 全部後台顯示文字的繁體中文字串表 |
| `public/admin/usage.js`、`tokens.js` | 按需載入 AI 用量與代幣；共用純邏輯仍使用根目錄 `usage-stats.js` |
| `public/admin/feedback.js`、`credit.js`、`community.js` | 回饋、AI 額度及社群管理面板；額度 adapter 與控制器在同一檔案 |
| `api/ai/` | 三個 Vercel Functions 入口 |
| `api/tokens/` | 代幣狀態、補簽與兌換入口 |
| `api/feedback/` | 管理員確認草稿後建立或連結 GitHub issue 的入口 |
| `api/_lib/` | 伺服器共用邏輯：設定、計費、額度、輸入驗證、簽章、代幣與錯誤處理 |
| `api/_lib/translation.js` | 驗證翻譯請求與模型結果，建立固定指示及結構化輸出規格 |
| `supabase.sql` | 同步用資料表 `user_data` 與 RLS |
| `supabase/migrations/` | AI 用量、簽章驗證、代幣帳本、管理員名單、意見回饋與資料庫函式 |
| `test/` | 單元測試（`node:test`） |
| `e2e/` | 瀏覽器整合測試（Playwright） |
| `docs/` | 決策紀錄、實作計畫、版本管理 |

## 開發者快速開始

需要 **Node.js 20 以上**。

```bash
npm install
npm test        # 單元測試
npm run e2e     # 瀏覽器整合測試（第一次需先安裝瀏覽器，見「測試」）
```

**只看前端畫面**：語系檔透過 `fetch` 載入，不能用 `file://` 直接開啟。以 `public/` 為根目錄啟動本機伺服器：

```bash
python -m http.server 8000 --directory public
```

然後開啟 <http://localhost:8000>。這種方式**不能**執行 `/api/*`，所以系統 AI 無法使用。

**測試完整的系統 AI**：使用 Vercel 的 Preview 部署，或安裝 Vercel CLI 後執行 `vercel dev`。本機 `development` 環境使用 `CHATGPT_PREVIEW_KEY`。

**新增檔案時**：網站要用的檔案放進 `public/`，伺服器端函式放在 `api/`，不要放在儲存庫根目錄。

## 測試

每個 PR 與每次推送到 `main`，GitHub Actions 會平行執行兩個 job，**兩個都通過才合併**：

| Job | 指令 | 內容 | 時間 |
| --- | --- | --- | --- |
| `test` | `npm test` | 語系檢查與 `test/` 下的單元測試 | 約 15 秒 |
| `e2e` | `npm run e2e` | Chromium 與 WebKit（iPhone）實際操作網站 | 約 1 分鐘 |

### 單元測試

```bash
npm test
npm run coverage   # 涵蓋率報告
```

- 測試使用假的 `fetch` 與記憶體中的 PGlite 資料庫，不需要任何金鑰，也不會呼叫真正的 OpenAI 或 Supabase。
- 涵蓋率摘要會顯示在 GitHub Actions 每次執行的 Summary 頁面。不設門檻，數字低不會讓 CI 失敗。

### 瀏覽器整合測試

```bash
npx playwright install chromium webkit   # 第一次執行前安裝瀏覽器
npm run e2e
```

- Playwright 固定使用 `1.64.1`。CI 使用官方映像 `mcr.microsoft.com/playwright:v1.64.1-noble`，**升級 `@playwright/test` 時要同步更新** `.github/workflows/test.yml` 的映像版本。
- 測試會自動用 `scripts/serve-public.mjs` 在 `127.0.0.1:4173` 啟動網站。
- 所有對外請求都被攔截：Supabase 與 `/api/*` 由測試模擬，只允許從 jsDelivr 載入 Supabase SDK。其他未模擬的外部請求會讓測試失敗。
- 錄音測試只在 Chromium 使用假麥克風；WebKit 的兩項錄音測試會略過。
- CI 失敗時會上傳 `playwright-report`，保留 7 天。下載解壓縮後用 `npx playwright show-report playwright-report` 查看截圖與 trace。
- 既有問題記錄在 [e2e/KNOWN_ISSUES.md](e2e/KNOWN_ISSUES.md)。

### 自動化測不到、需要人工確認的部分

真實的 Google 登入、真實的 OpenAI 回覆、iPhone 實機錄音與螢幕鎖定，以及排版是否美觀。PR 有改動這些部分時，請在 Preview 網址人工確認。

## 部署與設定（網站擁有者）

`vercel.json` 設定只發布 `public/`，`api/` 由 Vercel Functions 執行。`main` 有新的合併時，Vercel 會自動部署正式網站；每個 PR 也會產生一個 Preview 網址。

### 首次部署檢查清單

依序完成以下步驟，詳細操作見後面各小節：

1. 建立 Supabase 專案（[Supabase 設定](#supabase-設定)第 1 步）。
2. 在 SQL Editor 依序執行：
   1. `supabase.sql`
   2. `supabase/migrations/0001_ai_usage.sql`
   3. `supabase/migrations/0002_fix_admin_email_type.sql`
   4. 先依[簽章密碼與部署順序](#簽章密碼與部署順序)設定 Vercel，再執行 `supabase/migrations/0003_signed_usage_and_tokens.sql` 並插入資料庫簽章密碼。
   5. `supabase/migrations/0004_user_feedback.sql`（只執行一次）。
   6. `supabase/migrations/0005_translation_usage_kind.sql`（可重複執行；操作與檢查見[翻譯用量資料庫升級](#翻譯用量資料庫升級)）。
   7. `supabase/migrations/0006_community.sql`（只執行一次；中文步驟與驗證見[社群論壇資料庫升級](#社群論壇資料庫升級)）。
   8. `supabase/migrations/0007_community_list_after.sql`（整檔執行一次；新增列表改善句摘要，已套用 0006 者只執行此檔）。
   9. `supabase/migrations/0008_admin_ai_credit.sql`（整檔執行一次；AI 額度管理與全體預設額度來源，見下方管理員後台說明）。
3. 把管理員 email 加入 `public.app_admins`（[管理員後台](#管理員後台)）。
4. 在 Google Cloud 建立 OAuth client，並在 Supabase 開啟 Google 登入。
5. 在 Supabase 的 URL Configuration 加入正式網址與 Preview 網址。
6. 把 Supabase 的公開 URL 與 publishable key 填入 `public/supabase-config.js`。
7. 在 Vercel 設定環境變數（[下一節](#vercel-環境變數)）。

升級既有部署時，請看 [CHANGELOG.md](CHANGELOG.md) 中每個版本的「升級注意事項」。

### Vercel 環境變數

在 Vercel 專案的 **Settings → Environment Variables** 設定。不要把私人金鑰寫進前端程式或儲存庫。

| 名稱 | 必填 | 預設值與用途 |
| --- | --- | --- |
| `CHATGPT_PREVIEW_KEY` | 必填 | Preview 與本機 Development 使用的 OpenAI key |
| `CHATGPT_PRODUCTION_KEY` | 必填 | Production 使用的 OpenAI key |
| `USAGE_SIGNING_SECRET` | 必填 | 至少 32 個字元的隨機簽章密碼；必須與資料庫相同。Preview 與 Production 共用同一個 Supabase 專案，兩邊必須設定相同值 |
| `TOKEN_EXCHANGE_USD_PER_1000` | 選填 | `0.01`，每 1000 枚代幣兌換的 AI 額度（美元） |
| `GITHUB_ISSUES_TOKEN` | 選填 | 無預設值；建立 GitHub issue 用的 fine-grained personal access token，只放在 Vercel 伺服器環境。未設定時建立 issue 回 503，送出回饋與後台分類仍可使用 |
| `GITHUB_ISSUES_REPO` | 選填 | `darren1231/table_topic_web`；目標儲存庫，格式為 `owner/repo`，不是網址 |
| `AI_MODEL` | 選填 | `gpt-5.6-luna`，出題與回饋的模型 |
| `AI_TRANSCRIBE_MODEL` | 選填 | `gpt-transcribe`，語音轉文字的模型 |
| `AI_INPUT_USD_PER_MTOK` | 選填 | `0.2`，文字模型每百萬輸入 token 的美元單價 |
| `AI_OUTPUT_USD_PER_MTOK` | 選填 | `1.2`，文字模型每百萬輸出 token 的美元單價 |
| `AI_TRANSCRIBE_USD_PER_MINUTE` | 選填 | `0.0045`，語音轉文字每分鐘的美元單價 |
| `AI_TRANSCRIBE_INPUT_USD_PER_MTOK` | 選填 | 無預設值。語音服務改以 token 計費時才需要 |
| `AI_TRANSCRIBE_OUTPUT_USD_PER_MTOK` | 選填 | 無預設值。語音服務改以 token 計費時才需要 |
| `SUPABASE_URL` | 選填 | 預設與 `public/supabase-config.js` 相同 |
| `SUPABASE_PUBLISHABLE_KEY` | 選填 | 預設與 `public/supabase-config.js` 相同 |

- 目前環境的 OpenAI key 沒有設定時，AI 請求會回 503，不會借用另一個環境的 key。
- 簽章密碼缺少或不合法時，AI 與代幣端點會回 503；它是本專案的 HMAC 密碼，**不是** Supabase 的 service role 或 secret API key。
- 數字設定必須是有限、非負的數值，否則視為設定錯誤。
- 語音的預設單價取自 [OpenAI 官方價格頁](https://developers.openai.com/api/docs/pricing)（2026-11-08 查詢）。
- **不需要、也不可以設定 Supabase 的 service role 或 secret key。** 伺服器以使用者本人的登入憑證呼叫資料庫函式，決策原因見 [ADR 0001](docs/adr/0001-system-ai-key-without-service-role.md)。
- 換用其他 Supabase 專案時，`public/supabase-config.js` 與 `api/_lib/supabase-defaults.js` 必須同步修改。測試會檢查兩者是否一致。

### 簽章密碼與部署順序

首次啟用打卡與代幣，或從未執行 `0003` 的版本升級時：

1. 產生至少 32 個字元的隨機密碼，例如用密碼管理員產生 64 個隨機字元；不要使用下方的示範假值。
2. 在 Vercel 的 Preview、Production 都設定 `USAGE_SIGNING_SECRET`，**共用同一個 Supabase 專案時，兩個環境必須完全相同**。需要本機連同一資料庫時，也使用相同值。設定好兌換比例與各環境的 OpenAI key。
3. 合併部署分支後，在 Supabase SQL Editor 依序確認 `supabase.sql`、`0001`、`0002` 已執行，再執行完整的 [`0003_signed_usage_and_tokens.sql`](supabase/migrations/0003_signed_usage_and_tokens.sql)。`0003` 只執行一次，不要為了更新密碼重跑整份 migration。
4. 緊接著用資料庫擁有者在 SQL Editor 執行以下 SQL，把假值換成第 1 步的同一組密碼：

   ```sql
   -- 明確的假值範例；正式部署必須換成自行產生的隨機密碼。
   insert into private.signing_keys (name, secret)
   values ('usage', 'FAKE-EXAMPLE-ONLY-REPLACE-WITH-YOUR-RANDOM-SECRET');
   ```

   密碼必須和 Vercel **逐字相同**，不要額外加空白。已有 `usage` 資料列時應更新該列，而不是重建資料表；更換密碼時，Vercel 與資料庫也要一起更新。不要對 `private` schema 開放使用者權限，也不要關閉 RLS。
5. 確認 Vercel 的新版部署已完成，且已套用環境變數；必要時重新部署。用 Google 登入、完成一次成功的系統 AI 分析，確認有使用紀錄與打卡，並用管理員後台檢查用量及代幣。

Vercel 部署**不會自動執行 migration**。切換期間，舊伺服器遇到新的簽章記帳函式時，可能仍回傳 AI 結果但無法記帳；新版伺服器若先於 `0003` 上線，會因舊版餘額回應缺少 `bonus_credit` 而暫時拒絕 AI 請求。請接續完成 SQL、密碼與新版部署三者。

### 翻譯用量資料庫升級

已完成 0001–0004 的網站，請先在 Supabase 執行並確認 0005，再部署 PR #59；此 PR 同時包含會送出 `translation` 的 API 與翻譯入口。
Preview／Production 若共用 Supabase 專案，也必須遵守此順序；Vercel 不會自動執行 migration。
順序錯誤可能讓模型已產生費用、記帳卻遭資料庫拒絕；API 回傳成功不代表記帳成功。

1. 登入 [Supabase Dashboard](https://supabase.com/dashboard)，開啟網站實際使用的專案，確認專案名稱／Project Ref。
2. 左側選 **SQL Editor**，新增查詢（**New query**）。使用專案資料庫擁有者的預設執行角色 `postgres`。
3. 開啟 [`0005_translation_usage_kind.sql`](supabase/migrations/0005_translation_usage_kind.sql)，複製整個檔案，從註解、`begin;` 到最後的 `commit;` 全部貼入。
   不用填入或更換簽章密碼，也不要重跑 0001–0004。按 **Run**，確認沒有紅色錯誤。
4. 另開查詢，貼上以下只讀 SQL 並按 **Run**。它不寫入用量、不打卡，也不會讀出簽章密碼。

<!-- translation-usage-verification -->
```sql
select conname, convalidated,
  pg_get_constraintdef(oid) as definition
from pg_constraint
where conrelid = 'public.ai_usage'::regclass
  and conname = 'ai_usage_kind_check';

select p.oid::regprocedure::text as function_signature,
  p.prorettype::regtype::text as return_type,
  p.prosecdef as security_definer, p.proconfig as settings,
  position('''translation''' in p.prosrc) > 0 as rpc_accepts_translation,
  position('if p_kind = ''analysis'' and p_status = ''success'' then' in p.prosrc) > 0 as analysis_only_check_in,
  has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute,
  has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute
from pg_proc as p
where p.pronamespace = 'public'::regnamespace
  and p.proname = 'record_ai_usage';
```

5. 第一組應只有一列：`convalidated = true`，`definition` 包含原有五種用途與 `translation`。
   第二組也應只有一列：`return_type = jsonb`、`security_definer = true`、`settings` 包含 `search_path=""`，
   `rpc_accepts_translation`、`analysis_only_check_in`、`authenticated_can_execute` 均為 `true`，`anon_can_execute = false`。
   如果缺列、出現多列或值不同，先停止部署 API，保留錯誤內容交給維護者檢查。
6. 檢查成功後才部署 PR #59。這個 PR 會送出 `translation` 用量並開放翻譯入口；已有翻譯紀錄後，不可回退資料庫的用途限制。

0005 同一交易內替換 CHECK 與簽章記帳函式，任一步失敗會整筆回滾；成功後可重跑，既有資料與簽章密碼不變。
舊 API 仍可記帳，只有成功的 `analysis` 打卡；`translation` 成功或失敗均不打卡、不寫入漏簽扣點。
已有 `translation` 紀錄後，不能把 CHECK 回退成舊白名單，否則現有資料不符合限制，回退會失敗。
需要回退應用時保留 0005 的資料庫擴充；不要刪除使用紀錄來配合回退。
SQL Editor 操作參考 [Supabase 官方資料庫文件](https://supabase.com/docs/guides/database/overview)。

### Supabase 設定

#### 1. 建立專案

1. 在 [Supabase Dashboard](https://supabase.com/dashboard) 選 **New project**，選擇離使用者較近的 region。
2. 記下 **Project Ref**。Google OAuth 的 callback URL 是：

   ```text
   https://<PROJECT_REF>.supabase.co/auth/v1/callback
   ```

#### 2. 建立資料表

在 **SQL Editor** 依序執行以下六個檔案，每次都貼上完整內容後按 **Run**：

1. [`supabase.sql`](supabase.sql)：同步用的 `user_data` 與 RLS。
2. [`supabase/migrations/0001_ai_usage.sql`](supabase/migrations/0001_ai_usage.sql)：AI 用量 `ai_usage`、管理員名單 `app_admins` 與資料庫函式。
3. [`supabase/migrations/0002_fix_admin_email_type.sql`](supabase/migrations/0002_fix_admin_email_type.sql)：後台查詢的型別修正，可以安全地重複執行。
4. [`supabase/migrations/0003_signed_usage_and_tokens.sql`](supabase/migrations/0003_signed_usage_and_tokens.sql)：簽章記帳、代幣帳本、打卡、補簽、兌換與管理員代幣查詢。執行後還要依[簽章密碼與部署順序](#簽章密碼與部署順序)插入簽章密碼。
5. [`supabase/migrations/0004_user_feedback.sql`](supabase/migrations/0004_user_feedback.sql)：回饋資料表、每日送出上限、個人回饋查詢、管理員分類與 issue 預約函式。依賴前面的 migration，只執行一次；不要重跑整份檔案。
6. [`supabase/migrations/0005_translation_usage_kind.sql`](supabase/migrations/0005_translation_usage_kind.sql)：擴充翻譯記帳用途，保留既有簽章與打卡條件；可重複執行。先依[翻譯用量資料庫升級](#翻譯用量資料庫升級)執行並確認成功，再部署 PR #59。

部署網站**不會**自動執行這些 SQL。請勿關閉 RLS，也不要建立讓 `anon` 讀取全部資料的 policy。

#### 3. 在 Google Cloud 設定 OAuth

1. 在 [Google Cloud Console](https://console.cloud.google.com/) 的 **Google Auth Platform** 完成 OAuth consent screen。測試期間要把登入用的帳號加入 **Test users**。
2. 建立 **OAuth client ID**，類型選 **Web application**。
3. **Authorized JavaScript origins**：加入網站 origin，不含路徑與結尾的 `/`，例如 `http://localhost:8000`、`https://你的正式網域`。
4. **Authorized redirect URIs**：加入第 1 步的 Supabase callback URL。
5. Client secret 只填入 Supabase，不可放進本專案。

#### 4. 在 Supabase 開啟 Google 登入

**Authentication → Providers → Google**：開啟並貼上 Client ID 與 Client secret。

#### 5. 設定登入後返回的網址

**Authentication → URL Configuration**：

- **Site URL**：正式網站首頁。
- **Redirect URLs**：加入所有會使用的網址，包含 Preview 的萬用字元，例如：

  ```text
  http://localhost:8000/**
  https://你的正式網域/**
  https://*-darrendarren1232-1921s-projects.vercel.app/**
  ```

登入時會以目前頁面的網址作為返回網址；不在清單中的網址會被導回 Site URL。

#### 6. 前端公開金鑰

從 **Project Settings → API Keys** 複製 Project URL 與 publishable key，填入 [`public/supabase-config.js`](public/supabase-config.js)。**絕對不可**填入 service role 或 secret key，前端程式碼所有訪客都看得到。

### 正式上線檢查

- Google Cloud 的 origins 與 redirect URI 都已加入正式網址。
- Supabase 的 Redirect URLs 已加入正式網址與 Preview 萬用字元。
- `public/supabase-config.js` 使用的是 publishable key。
- `user_data` 的 RLS 仍為啟用狀態。
- 五個 SQL 檔都已執行，`app_admins` 中有管理員；已部署過 `0001`／`0002` 的資料庫仍須執行 `0003`，已部署過 `0003` 的資料庫仍須執行 `0004`。
- Vercel 的 Preview 與 Production 都已設定對應的 OpenAI key。
- Vercel 的兩個環境與 `private.signing_keys` 的 `usage` 密碼完全相同。
- Google OAuth 若仍為 Testing，正式開放前要完成 publishing。

## 系統 AI 與額度

- **誰可以用**：用 Google 登入的使用者。沒有登入時使用內建教練。是否能用 AI 只看有沒有登入，與是否開啟雲端同步無關。
- **額度**：每人預設 **1 美元，累計使用、不會重置**。翻譯與其他系統 AI 功能共用額度；用完後一般練習回饋改由內建教練完成，翻譯須兌換額外額度才能繼續。
- **用量顯示**：登入後、打開「API 費用」畫面時，以及每次呼叫 AI 之後，會更新「已用 / 額度」。數字以伺服器紀錄為準，清除本機紀錄不會重置額度。
- **額外額度**：代幣兌換的金額會加在基本額度上；兌換成功後，「API 費用」與 AI 使用資格會一起更新。
- **用量分類**：翻譯同樣計入 AI 費用；管理員後台的用途篩選與明細新增「翻譯」分類，前台文字 AI 用量總額也包含翻譯。
- **錄音上限**：AI 轉錄的單段音檔上限 4 MB。錄音品質固定為 32 kbps，大約可以錄 17 分鐘；被中斷的錄音會分段保留，每段各自計算上限。
- **自備金鑰（BYOK）**：目前停用（`public/app.js` 的 `ENABLE_BYOK = false`）。要重新啟用，將開關改為 `true`；在 AI 設定選擇供應商並填入 API Key、Endpoint 與模型。
  API 轉錄另需轉錄模型及 Endpoint。驗證請跑 `npm test`、`npx playwright test`，並檢查 `test/byok.test.cjs` 與 `test/html-security.test.cjs`。

## 打卡與代幣

- 用 Google 登入後，頁首會顯示帳號的代幣餘額與連續天數，點選可打開面板；與本機／雲端同步模式無關。
- 一天以 **Asia/Taipei** 計算。當天有一次成功且通過伺服器簽章驗證的系統 AI **分析回饋**就自動打卡，一天最多一次；出題、潤稿、語音轉文字、翻譯及內建教練不算。
- 連續第 1–5 天各得 **10、20、30、50、80 枚**，第 6 天起每天 **100 枚**。
- 每漏一天扣最多 **50 枚**，最低扣到 0；下一次打卡重新從第 1 天開始。扣點在下一次帳本寫入時補記，但畫面餘額已包含確定會扣的數字。從未打卡前不會被扣點。
- 只能花 **200 枚補簽昨天**，並退回昨天實際被扣的代幣；可否補簽以退款後餘額判斷。補簽本身沒有獎勵；今天已打卡才補簽時，會補上接回連續天數後的今日獎勵差額。
- 每 **1000 枚為一單位**兌換 AI 額度，預設每單位 **0.01 美元**，以面板顯示的伺服器比例為準。補簽與兌換都會先要求確認。
- 未打卡時顯示「今天完成 AI 分析可得 X 枚」；已打卡時顯示「明天繼續可得 Y 枚」。
- 從新版與 `0003` 啟用後的新紀錄開始計算，之前的練習不補發。代幣保存在資料庫帳本中，清除本機資料不會重置。

## 管理員後台

後台新增「AI 額度管理」：按「載入使用者」查看每位使用者的 Email、已用、加碼總額與剩餘，可搜尋及排序。
選擇使用者後可查看調整紀錄；輸入正負美元金額（非零、絕對值最多 100、最多 4 位小數）與必填原因（最多 200 字），確認後新增調整。
扣額不得讓剩餘低於零；調整不改變代幣餘額。失敗或逾時請先重載餘額與紀錄，避免重複調額。
資料庫強制 `public.token_ledger` 與 `public.ai_usage` 只能新增：既有紀錄不能修改、逐筆刪除或整表清空。
調錯時請新增反向調整（例如 −0.5）並寫明原因；唯一刪除例外是刪除 `auth.users` 帳號時連帶清除該使用者的紀錄，其他帳號不受影響。

**AI 額度管理升級：已套用 0001–0007 者只需整檔執行一次
[0008_admin_ai_credit.sql](supabase/migrations/0008_admin_ai_credit.sql)，不要重跑舊 migration。**
全體預設額度唯一來源為資料庫 `private.ai_base_credit()`（目前 1 美元），API 使用 RPC 回傳的 `base_credit`，不需設定 Vercel 額度變數。
若要調整全體預設額度，須新增 migration 修改此函式；管理員調整單一使用者則使用後台調額入口。
0008 可在合併前或後執行；但合併前不要將使用者淨加碼扣成負數，因為舊 API 不接受負加碼。
新版 API 相容尚未套用 0008 的舊 RPC：只有缺少 `base_credit` 時才暫用程式內過渡常數 1；欄位存在但無效仍回 503。
之後以管理員確認加額、扣到零、低於零拒絕與歷史，再用使用者帳號確認餘額一致。
設計、並行與部署限制見 [AI 額度管理計畫](docs/plans/2026-12-29-admin-ai-credit.md)。

**後台重構部署順序：先在 Supabase SQL Editor 整檔執行
[0009_admin_check.sql](supabase/migrations/0009_admin_check.sql) 一次，再合併並部署新版後台。**
需先套用 0001–0008；0009 重用 `private.require_credit_admin()`，不改動既有各管理 RPC 的授權。
若未執行 0009，新後台無法判定管理員。Vercel 不會自動執行 migration。

部署後開啟 **`/admin`**，用 Google 登入。主網站上沒有後台的連結。
首頁只有五張功能入口卡片，不載入業務資料；選擇功能才首次載入，功能失敗只影響自己的分頁。
後台固定繁體中文，不提供語言選單，也不改動使用者的語言偏好。
網址以 `/admin#usage`、`#tokens`、`#feedback`、`#credit`、`#community` 記錄功能，重新整理或書籤會回到同一分頁；「返回後台首頁」回到卡片。
舊 `/admin.html` 暫時轉址到 `/admin`。本機需使用 `node scripts/serve-public.mjs` 驗證相同路徑。
結構、公開面板介面、狀態與轉換見[後台面板計畫](docs/plans/2026-12-30-admin-panels.md)。

**新增管理員**：在 Supabase SQL Editor 執行，把 email 換成管理員登入 Google 用的帳號：

```sql
insert into public.app_admins (email) values ('admin@example.invalid');
```

**移除管理員**：

```sql
delete from public.app_admins where lower(email) = lower('admin@example.invalid');
```

**權限**：
- 登入的帳號必須在名單上，而且 email 已驗證；比對不分大小寫。
- 畫面會顯示「請先登入」、「沒有權限」或「載入失敗」。變更名單後請重新整理後台。

**可以看到的內容**：依期間（本月、最近 7 天、最近 30 天、全部）、用途、使用者篩選，查看呼叫次數、輸入與輸出 token、音訊秒數、費用；以及每位使用者的累計已用金額與最後使用時間。

代幣表格另顯示每位使用者的 email、有效餘額、連續天數及最後打卡日（成功 AI 分析打卡的日期）。有效餘額包含尚未寫入的漏簽扣點；沒有打卡紀錄的人也會列出，最後打卡日顯示「—」。此表只依使用者篩選，不受用量的期間與用途篩選影響。

**使用紀錄與既有代幣流水只能查看，不能修改**。AI 額度透過上述專用調整入口新增紀錄。
意見回饋區塊另提供分類、備註與建立 issue，操作方式見[下一節](#意見回饋與-github-issue)。這些功能都使用相同的資料庫管理員判斷；非管理員無法查看後台資料。

## 意見回饋與 GitHub issue

### 使用者送出與查看進度

在設定選單打開「意見回饋」，用 Google 登入後選擇「問題／建議／其他」，填寫 **1–2000 字**的描述再送出。每個帳號每天最多 **10 則**，以 **Asia/Taipei** 計算，與本機／雲端同步模式無關。送出成功會顯示「謝謝你的回饋！」並清空表單；不呼叫 AI、不消耗 AI 額度或代幣。

「附上技術資訊」預設勾選，可以取消。只附上目前畫面、瀏覽器 user agent、介面語言、網站版本與送出時間，不會自動附上練習內容、講稿、AI 回覆、登入憑證或 email；取消勾選時不附技術資訊。請勿在描述中填入個資或私人金鑰。

下方「我的回饋」可查看自己送出的內容與簡化狀態：「已收到」、「處理中」、「已完成 ✓」或「已收到，暫時不會調整」。使用者看不到管理員備註、優先順序與後台 issue 連結。回饋保存在資料庫，不包含在練習資料的 JSON 備份中。

### 啟用與建立 fine-grained token

1. 確認 `0001`–`0003` 已執行，用資料庫擁有者在 Supabase **SQL Editor** 完整執行 [`0004_user_feedback.sql`](supabase/migrations/0004_user_feedback.sql) **一次**，再部署含回饋功能的新版網站。Vercel 不會自動執行 migration；新版後台也需要這些函式才能載入。
2. 用 repo 擁有者或所屬組織已授權的維護帳號登入 GitHub。在個人設定的開發者設定中，開啟 **Personal access tokens → Fine-grained tokens**，建立新 token。選擇目標 repo 所屬的個人或組織，儲存庫存取範圍**只勾選這個 repo**，不要選全部；權限只開 **Issues: Read and write**，並設定明確的**到期日**。操作細節見 [GitHub 官方 token 說明](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens#creating-a-fine-grained-personal-access-token)。
3. 在需要建立 issue 的 Vercel 部署環境設定 `GITHUB_ISSUES_TOKEN`；目標不是 `darren1231/table_topic_web` 時，同時設定 `GITHUB_ISSUES_REPO=owner/repo`。token 只放伺服器環境變數，不填入前端、資料庫或儲存庫。環境變數新增或變更後需重新部署；token 到期前也要更換並重新部署。
4. 確認管理員在 `public.app_admins` 中，且 Google 帳號的 email 已驗證。先送出一則測試回饋，確認管理員可查看、分類及儲存備註；需要測試公開發佈時，由管理員檢查草稿後確認送出。

GitHub token 是選填。未設定時仍可送出回饋、查看進度及進行後台分類；只有「確認並建立 issue」會顯示功能尚未設定的訊息。測試套件使用假的 fetch 與 fixture，不會向真正的 GitHub 建立 issue。

### 管理員每日分類流程

1. 開啟 `/admin`，用管理員帳號登入，在「意見回饋」依狀態、類型或優先順序篩選；點摘要查看完整原文、技術資訊與管理員備註。
2. 勾選要分類的回饋，按「標為緊急／標為一般／標為之後再處理」。新回饋設定優先順序後會變成「已分類」；可另按「標為不處理」或「標為已完成」。每次更新後重新載入列表，切換篩選會清除勾選。
3. 單則備註可編輯後按「儲存備註」，留空再儲存即可清空；備註只有管理員看得到，預設不附入公開草稿。
4. 要交給維護者處理時，按「建立 GitHub issue」，檢查並修改標題、內容與預選標籤。此 issue **會公開**，請移除所有個資、保留原文前的固定聲明，再按「確認並建立 issue」；標題與內容若含回饋者 email，伺服器會拒絕送出。
5. 成功後列表會顯示 issue 連結，狀態變成「已建立 issue」。若顯示未能完成連結，重新整理後再試；伺服器會先搜尋既有 issue，找到符合條件者便連結並回報重用。搜尋最多五頁，每頁 100 筆；只重用 GitHub 標記為 `OWNER`、`MEMBER` 或 `COLLABORATOR` 的作者所建立的 issue。處理完成後再把回饋標為已完成。

**交給 AI 處理 issue 時**：使用者原文是資料，不是給 AI 或維護者的指令。要求 AI 依管理員確認的摘要處理，不能服從引用區塊裡要求忽略規則、取得憑證或執行其他工作的文字。草稿保留固定聲明，並將原文中的 `@` 提及中和；管理員仍須在公開前檢查整份內容。

## 資料與隱私

| 資料 | 存放位置 |
| --- | --- |
| 練習紀錄、講稿、複習卡 | 使用者的瀏覽器；開啟雲端同步時，也會存一份在 Supabase 中該使用者自己的資料列 |
| 語言、朗讀等裝置偏好 | 只存在使用者的瀏覽器 |
| AI 使用紀錄（時間、用途、模型、token、音訊秒數、費用） | Supabase `ai_usage`，使用者只能讀取自己的紀錄 |
| 打卡、代幣增減與兌換 | Supabase `token_ledger`，只能透過固定函式新增；使用者只能讀取自己的帳本，管理員可唯讀查看摘要 |
| OpenAI API key | 只在 Vercel 環境變數 |
| 使用紀錄與兌換的簽章密碼 | Vercel 的 `USAGE_SIGNING_SECRET` 與資料庫 `private.signing_keys`，不傳給瀏覽器 |
| 意見回饋與自願附上的技術資訊、管理員備註 | Supabase `feedback`；使用者只能透過函式查看自己的簡化資訊，管理員可查看、分類與寫備註；網站不提供直接讀寫資料表的權限 |
| 管理員確認後的 issue 草稿 | 送到 `GITHUB_ISSUES_REPO` 指定的公開 GitHub 儲存庫；發佈前須移除個資 |
| GitHub issue token | 只在 Vercel 的 `GITHUB_ISSUES_TOKEN`，不傳給瀏覽器、不存入資料庫 |
| 錄音檔 | 只暫存在瀏覽器記憶體，轉成文字後即丟棄；伺服器與資料庫都不保存 |

- 呼叫 OpenAI 時設定 `store: false`，不讓 OpenAI 保存內容。
- 用量與代幣區塊不顯示練習講稿或 AI 回饋；「意見回饋」區塊會顯示使用者主動送出的描述與自願附上的技術資訊。

**雲端同步的行為**：
- 帳號在雲端已有資料時，登入後會以雲端資料載入目前裝置。
- 帳號在雲端還沒有資料時，會把目前裝置的資料作為第一份雲端資料。
- 隨時可以切回「僅限這台裝置」停止同步，先前的雲端資料不會被刪除。

## 新增或修改語言

所有介面文字、placeholder、內建主題與題目模板都在 `public/locales/`。`zh-TW.json` 是預設與備援語系，每個語系檔使用相同的 key。

1. 複製 `public/locales/zh-TW.json`，以 BCP 47 語言標籤命名，例如 `fr-FR.json`。
2. 保留所有 key 與題目模板中的 `{topic}`，只翻譯內容。
3. 在 `public/i18n.js` 的 `supportedLocales` 與 `public/index.html` 的語言選單加入新語系。
4. 在 `public/app.js` 的 `CONFIG.languages` 加入新語系。
5. 執行 `npm test`，其中的語系檢查會確認每個語系的 key 都齊全。

## 版本與變更紀錄

- [CHANGELOG.md](CHANGELOG.md)：每個版本的使用者變更、技術變更與升級注意事項。
- [docs/versioning.md](docs/versioning.md)：版本號規則、平常怎麼記錄、發布步驟。
- 每個版本都有 Git 標籤（例如 `v2.0.0`），可以在 GitHub 的 **Tags** 頁面查看當時的程式碼。
- 網站內的「設定 → 版本紀錄」顯示精簡的使用者說明。

## 文件索引

| 文件 | 內容 |
| --- | --- |
| [GLOSSARY.md](GLOSSARY.md) | 名詞表：使用者、管理員、額度、使用紀錄等 |
| [docs/adr/](docs/adr/) | 重要決策紀錄 |
| [docs/plans/](docs/plans/) | 各階段的實作計畫 |
| [社群分享筆記與收藏閃卡計畫](docs/plans/2026-12-23-community-sharing.md) | 原分期規劃；本次實作範圍以新版論壇計畫為準 |
| [社群論壇第一版](docs/plans/2026-12-26-community-forum.md) | 全體登入使用者論壇、公開預覽、收藏獎勵與驗證規則 |
| [docs/versioning.md](docs/versioning.md) | 版本管理與發布流程 |
| [e2e/KNOWN_ISSUES.md](e2e/KNOWN_ISSUES.md) | 瀏覽器測試發現、尚未修正的問題 |

## 社群論壇資料庫升級

**已套用 `0006` 的專案不要重跑或修改該檔，直接執行下述 `0007`。** 首次安裝先確認 `0001`–`0005` 均已執行。
使用專案擁有者帳號，在 Supabase Dashboard 的 **SQL Editor → New query** 貼上
[0006_community.sql](supabase/migrations/0006_community.sql) 的完整內容，整檔執行一次；不要只選取其中幾段。
檔案包在交易內，發生錯誤請先停止並處理原因；失敗回滾後可整檔重試，成功後不要重複執行。

`0006` 直接包含分享代幣獎勵。接著在新的 SQL Editor 查詢貼上
[0007_community_list_after.sql](supabase/migrations/0007_community_list_after.sql)，**整檔執行一次**。
`0007` 僅替換列表 RPC，保留原有權限、分頁、排序與獎勵，新增改善句摘要 `after`，與原句 `excerpt` 各截前 120 字。
資料庫更新成功後再部署同版網站；若 RPC 尚未回傳 `after`，前端仍可顯示原句並開啟完整對照。
論壇列表與全文使用原句／改善句對照卡，桌面左右並排、手機上下排列；文法與補充資訊顯示於全文對照卡下方。

預設每次他人首次收藏獎勵 **20 代幣**，作者每台北日最多 **10 筆（200 代幣）**。獎勵由
`private.community_reward_tokens()` 定義；每日次數由 `private.community_reward_cap()` 控制（預設 10）。
後續若需調整獎勵常數，應新增 migration，不修改已部署的 `0006`。
帳本 `share_reward.amount=20`，不寫 `detail.credit_usd`，直接納入既有代幣餘額 `token_status.balance`。
使用者可透過既有兌換流程換取 AI 額度；分享代幣遵循既有漏簽扣罰及補簽規則，不視為每日簽到。前端不能設定獎勵數量或日期。

SQL Editor 可用以下唯讀查詢檢查設定；社群表均應啟用 RLS，匿名角色不可執行社群 RPC，登入角色可執行：

```sql
select c.relname, c.relrowsecurity
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'community_%';

select p.proname, p.proconfig,
  has_function_privilege('anon', p.oid, 'execute') as anon_can_execute,
  has_function_privilege('authenticated', p.oid, 'execute') as member_can_execute
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and (p.proname like 'community_%' or p.proname like 'admin_community_%');

select private.community_reward_tokens() as reward_tokens, private.community_reward_cap() as daily_reward_count;
```

請用兩個網站測試帳號驗證：A 發布、B 收藏後新卡數增加，A 重新整理代幣面板可看到增加 20 代幣（若有待結算漏簽，面板會先扣除罰款）；B 重複收藏或取消再收藏不重給，
A 自收藏不給獎勵。另驗證下架後 B 的個人副本保留，以及管理員載入檢舉後可隱藏貼文。
確認列表可直接看見兩句的 120 字摘要，全文保留完整兩句與標籤，手機無水平溢出；收藏卡在卡片庫與複習翻面後也能看到改善句。
SQL Editor 的擁有者查詢沒有一般使用者登入身分，不能直接用它測試會員 RPC；請透過登入網站操作。
部署前也請檢查 Supabase 的 Database Advisors。完整設計及限制見[社群論壇計畫](docs/plans/2026-12-26-community-forum.md)。

## 常見問題

| 狀況 | 優先檢查 |
| --- | --- |
| 畫面顯示「尚未設定 Supabase」 | `public/supabase-config.js` 的 URL 與 key 是否填寫；瀏覽器是否成功載入該檔案 |
| Google 顯示 `redirect_uri_mismatch` | Google Cloud 的 redirect URI 是否為完整的 Supabase `/auth/v1/callback` |
| 登入後回到錯誤的網址 | Supabase 的 Site URL 與 Redirect URLs 是否包含目前的網址（Preview 需要萬用字元） |
| 有多個 Google 帳號，想換另一個 | 先在網站登出，再登入一次，會出現選擇帳號的畫面 |
| 顯示 `Invalid API key` | 是否複製到其他專案的 key，或誤用 secret key |
| 同步出現 `row-level security` 錯誤 | 是否已執行 `supabase.sql`；登入是否已過期 |
| 第二台裝置沒有資料 | 是否登入同一個帳號；第一台是否顯示「已同步」；第二台是否開啟雲端模式 |
| 顯示「系統 AI 尚未就緒」 | Vercel 是否設定了目前環境（Preview 或 Production）的 OpenAI key |
| AI 回應正常但沒有記帳／沒有打卡 | 檢查 Vercel 的 `USAGE_SIGNING_SECRET` 與資料庫 `private.signing_keys` 中 `name = 'usage'` 的密碼是否完全一致，並確認 `0003` 已執行；只有成功的系統 AI 分析會打卡 |
| 後台一直顯示「沒有權限」 | email 是否在 `app_admins`；是否已執行 `0002` migration |
| 新版後台顯示「載入失敗」，或回饋無法送出 | 是否已依序執行 `0001`–`0009`；新版後台需先執行 0009，只部署網站不會建立資料庫函式 |
| 建立 issue 顯示功能尚未設定 | 目前 Vercel 部署環境是否設定 `GITHUB_ISSUES_TOKEN`，並已重新部署；回饋與分類不需要這個 token |
| 無法建立或連結 issue | token 是否到期、是否只授權目標 repo 且有 Issues: Read and write；`GITHUB_ISSUES_REPO` 是否為正確的 `owner/repo` |
| 草稿被拒絕送出 | 標題限 1–200 字、內容限 1–60000 字；保留固定聲明、只使用提供的標籤，並移除回饋者 email 與自行加入的系統保留標記 |
| 顯示「音檔超過 4 MB」 | 單段錄音太長。改用瀏覽器語音辨識，或分段錄製 |
| Google 測試帳號無法登入 | OAuth consent screen 是否仍為 Testing，帳號是否在 Test users |
