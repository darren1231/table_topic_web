# 後台面板重構（2026-12-30）

## 範圍與部署

只調整後台檔案位置、導覽、載入時機、管理員判定與文字來源；保留既有用量統計、代幣唯讀、回饋分類／備註／issue、調額規則與社群下架。
維持無框架、無建置工具的 UMD／CommonJS。使用者端指南、i18n、語言偏好與共用純邏輯不變。

**部署順序：確認 0001–0008 已套用，先在 Supabase SQL Editor 整檔執行
[0009_admin_check.sql](../../supabase/migrations/0009_admin_check.sql) 一次，再合併並部署新版後台。**
未執行 0009 時，新後台無法判定管理員。Vercel 不會自動執行 migration。
0009 的 `am_i_admin()` 重用 `private.require_credit_admin()`，成功回 true，僅捕捉 insufficient_privilege 回 false；其他資料庫錯誤保留。
未登入及未確認 Email 均回 false，anon／public 不可呼叫。既有各 admin RPC 的授權保留。

## 結構與責任

```text
public/admin/
  index.html     外殼、首頁卡片位置、五個獨立面板容器
  text.js        凍結的繁體中文字串表
  shell.js       組裝、登入登出、管理員判定、hash 導覽、錯誤遮蔽
  usage.js       用量載入、期間／用途／使用者篩選、總計／每人／明細
  tokens.js      代幣載入、使用者篩選、餘額／連續天數／打卡日
  feedback.js    回饋載入、篩選、分類、備註、issue 草稿與提交
  credit.js      調額 adapter 及畫面控制器（兩個工廠、單一功能檔）
  community.js   社群檢舉分頁與下架
```

`usage-stats.js` 仍由主網站使用，留在根目錄。其他共用的 community adapter／domain、feedback issue draft、HTML utilities、Supabase config 與 styles 也留在根目錄。
所有本機 script／css 使用絕對路徑，支援無尾斜線 `/admin`。`/admin.html` 以暫時 redirect 導向 `/admin`。
本機 `scripts/serve-public.mjs` 實作相同入口；e2e 攔截器發現 redirect 時使用原生導覽，避免 fetch 提前跟隨而隱藏導覽，並相容 WebKit 不允許 fulfill 302 的限制。

## 公開面板介面

每個功能檔的工廠回傳 `id`、`title`、`initialize()`、`open()`、`setSession(session, authorized)`、`dispose()`。
工廠名稱沿用既有公開介面：`createFeedbackAdmin`、`createCreditAdmin`、`createCommunityAdmin`；新面板為 `createUsagePanel`、`createTokensPanel`。

- `initialize`：只設定畫面與事件，可重複呼叫，並允許 dispose 後重新初始化；不載入業務資料。
- `open`：只有 active 且授權時才載入，成功後快取至本次 session。重複開啟不重複查詢，首次失敗可再次開啟重試。
- `setSession`：遞增版本、清除舊資料、選取項目、busy 與載入成功記號。舊回應不能修改新 session。
- `dispose`：取消邏輯中的舊結果，清除資料、移除事件與 row handlers；不要求遠端請求真的被取消。

只注入所需的 client／adapter、document、文字函式 `t`（由 text.js 字串表提供）及選用能力。外殼只呼叫上述公開介面，不讀面板私有狀態。
既有 load／render／select／adjust 等公開動作保留供操作及行為測試。credit adapter 的 `list`／`history`／`adjust` 不操作 DOM。
新增功能僅需在 shell 的面板清單新增一項；首頁名稱由面板 title、說明由文字表取得，不呼叫面板 open。

## 狀態、事件與合法轉換

外殼以 active、session、allowed、revision 記錄生命週期與授權：

| 狀態 | 事件 | 下一狀態與副作用 |
| --- | --- | --- |
| 未啟動／已釋放 | initialize | 啟動、綁定一次事件及 Auth 訂閱，取得 session |
| 訪客 | 取得登入 session | 判定中；清除面板，呼叫 am_i_admin |
| 判定中 | true | 已授權；只開啟 hash 指定面板；空／未知 hash 顯示首頁 |
| 判定中 | false | 拒絕；隱藏資料，不載入面板 |
| 判定中 | RPC 錯誤／格式錯誤 | 判定失敗；固定錯誤文字；已知 token、Bearer、JWT 遮蔽 |
| 已授權 | hashchange | 切換面板／首頁，不改變其他面板資料 |
| 任一啟動狀態 | Auth change／登出 | revision 遞增，立即清除所有面板，再判定新 session 或顯示訪客 |
| 任一啟動狀態 | dispose | 釋放事件與訂閱，清除資料；舊 promise 無效 |

面板各自持有載入狀態，允許不同面板並行：

| 狀態 | 事件 | 下一狀態與副作用 |
| --- | --- | --- |
| 未載入 | open 且已授權 | 載入中；重複 open 不重複送出 |
| 載入中 | 成功且版本相同 | 已載入；更新本面板 |
| 載入中 | 失敗且版本相同 | 顯示本面板錯誤；首次失敗可重開重試 |
| 已載入 | open | 保留資料與篩選，不重查 |
| 已載入 | 原有重新載入操作 | 載入中；原有操作語意保留 |
| 任一狀態 | setSession／dispose | 版本遞增、清空資料；舊結果／catch／finally 不更新新狀態 |

回饋的初始載入與更新分別記錄 loadRevision／revision；更新與建立 issue 保留互斥 busy。
額度列表／調額與歷史分別記錄 revision／historyRevision；換帳號、重新選取或調額會拒收舊歷史。
社群保留頁碼、busy 與 revision。沒有新增策略或 subscribe；Auth 訂閱由 shell dispose 解除；延後執行的 Auth 工作在重設或釋放時取消。

## 文字與相容性

後台不載入 i18n、不讀寫使用者語言偏好。text.js 是所有後台標籤、說明與固定錯誤訊息的來源。
只移除確定後台使用的 locale key；保留 `admin.questions`，因使用指南一致性測試引用；保留共用 issue draft 使用的 11 個動態 key，避免擴張這次遷移範圍。
共用 issue draft 的安全聲明與驗證仍留在原模組，後端與前端契約保持一致。

## 驗證

以公開外殼／面板介面測試直接授權、首頁零業務查詢、hash 還原、面板失敗隔離、重複 initialize、dispose、換帳號／登出／釋放後舊結果、錯誤 token 遮蔽與文字表完整性。
既有功能測試改用新路徑，繼續驗證篩選、分類、備註、issue、調額、失敗與社群下架。
PGlite 驗證管理員／一般使用者／未確認 Email／未登入及執行權限。
執行 npm test、SQL 測試以 --test-concurrency=1 串行，再執行 npm run e2e（Chromium 與 WebKit iPhone）；不得與 SQL 套件並行。
生產環境未由本機測試連線；管理員須在執行 0009、部署後實際確認 Google 登入與面板資料。
