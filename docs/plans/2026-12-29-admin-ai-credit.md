# 後台 AI 額度調整

範圍依已確認的任務 B：管理員列出所有使用者的 Email、累計已用、加碼總額與剩餘；可搜尋、依剩餘排序、加減美元額度並查看調整紀錄。
不修改既有用量或代幣流水，不重跑 0001–0007，不接觸翻譯分支。

## 公開介面與資料擁有者

- `admin_list_ai_credit()`：經確認 Email 的 app_admins 管理員才可讀全部帳號。
- `admin_adjust_ai_credit(uuid, numeric, text)`：唯一新增調額入口，先驗權限，再驗非零金額、絕對值 ≤100、最多四位小數及必填原因（原文最多 200 字）。
- `admin_list_ai_credit_adjustments(uuid)`：時間、管理員 Email、目標 Email、金額、原因；按時間與 id 降冪。
- `get_my_ai_balance()`：納入 exchange 與 admin_credit，新增 base_credit 結果欄位；原有 spent／bonus_credit 保留。
- 帳本由資料庫 RPC 擁有，調額只新增 amount=0 的 admin_credit，不修改舊流水；前端不維護第二份可寫帳本。

## 帳本只能新增

尚未部署的 0008 在同一交易加入 `private.forbid_ledger_mutation()`，security definer、空 search_path，撤銷 public／anon／authenticated 呼叫權限。
token_ledger 與 ai_usage 各有 before update/delete 的 row trigger，以及 before truncate 的 statement trigger。
UPDATE 與 TRUNCATE 一律拒絕，DELETE 僅在 trigger depth >1 且 auth.users 已無該帳號時放行；其餘回固定的 ledger_append_only（42501）。
PGlite 觀測到真正刪帳號 cascade 時，兩張表的 trigger depth 都為 2、父帳號均不存在，故採上述兩條件並用，不需放寬。
直接修改、刪除、清空連資料庫 owner 都被拒絕；刪帳號連帶刪除只影響該帳號。一般管理員調錯時須新增反向調整並寫明原因。
依使用者調整，後台調整區的這行更正說明直接以繁體中文寫入 admin.html，不經 i18n、不新增 locale key；既有 adminCredit 翻譯不變，不新增事件或狀態。

已搜尋 0001–0008 與 api：正常流程只新增這兩張表的資料，沒有 UPDATE／DELETE／TRUNCATE 需要遷移。
tokens 與 community SQL suites 在 0008 啟用下驗證打卡、補打、兌換、分享獎勵及記帳；管理員調額既有完整 migration suite 保持啟用保護。
測試 fixture 清理集中在 test/helpers/ledger-fixtures.cjs，僅於本機 PGlite transaction 暫停指定的四個 trigger，成功即恢復，失敗連同資料一起回滾。
不修改 migration 保護以容許測試；專項測試另驗證 helper 成功／失敗後保護仍有效。較早 migration 的歷史測試保持原本版本，不套用後續規則。

## 基本額度與部署取捨

預設額度唯一來源為不可由一般使用者呼叫／修改的 `private.ai_base_credit()`，0008 固定為 1 美元。
管理頁與 API 都使用資料庫回傳的基本額度；API 不再讀取額度環境變數，也不進行設定比對。
日後若要調整全體預設額度，須新增 migration 修改此 private 函式，毋須同步修改 Vercel 設定。
共用計價函式使用 get_my_ai_balance 的 base_credit；欄位存在時必須是有限非負數字或十進位數字字串，否則回 503，不呼叫上游 AI。
過渡期間僅當舊 RPC 缺少此欄位時，使用程式內 DEFAULT_BASE_CREDIT_USD=1；null 等無效值不可觸發回退。
0008 可在合併前或後整檔執行一次；但合併前不要將使用者淨加碼扣為負數，因為舊 API 不接受負加碼。
現行設計與歷史文件的關係見[預設額度單一來源計畫](2026-12-29-credit-single-source.md)，舊計畫不回寫。

剩餘為 max(0, 基本＋加碼－累計已用)。加碼可因扣額成為負數，總可用額度仍不可為負。
調額交易以既有 user advisory lock 序列化同帳號的調額與代幣兌換；在同一交易檢查帳本及用量後新增紀錄。
這不是預留 AI 花費的系統；已在執行中的 AI 呼叫仍可能稍後新增用量，沿用現有計費限制。
遠端錯誤／逾時不能保證尚未寫入，前端不自動重送，要求先重載餘額及紀錄；成功後重載失敗則明示已寫入，避免重複提交。

## 前端與非同步流程

沿用 UMD／CommonJS 與既有 admin 組裝模式，新增獨立 RPC adapter 及具 closure 狀態的控制器。
adapter 驗證遠端資料並映射固定錯誤，不存取 DOM；控制器只以 textContent 建立資料列。
保留四語系，從「載入使用者」開始查詢，選擇使用者即載入歷史；提交前顯示對象、金額與原因確認。

| 流程 | 狀態 | 事件與合法轉換 |
| --- | --- | --- |
| 授權／生命週期 | inactive、denied、ready | initialize → denied；setSession(管理員) → ready；換帳號、登出及 dispose 清空資料並遞增 revision |
| 列表／調額 | idle、loading、adjusting | idle → loading／adjusting；完成或失敗 → idle；busy 時忽略重複操作；取消確認保持 idle |
| 歷史 | idle、loading | 選擇使用者 → loading；完成／失敗 → idle；換人遞增 historyRevision；與列表使用獨立 pending 狀態 |

每次 await 回來檢查 revision；歷史另外檢查 historyRevision，舊列表、歷史或調額結果不得污染新 session。
initialize／dispose 可重複；dispose 解除靜態與動態按鈕事件並拒收舊結果，之後可重新初始化。
不引入策略、subscribe、框架、建置工具或 ESM 遷移。

## 驗證

公開測試介面沿用任務指定的 SQL RPC、控制器／adapter、mock RPC e2e。
先驗證 API 負加碼紅燈，再實作共用計價相容；SQL RPC 與控制器亦先缺少介面失敗，再完成實作。
SQL 包含未授權／偽造 Email／未確認管理員、角色權限、扣到零與低於零、金額精度與上限、原因與歷史、代幣不變。
既有 tokens suite 套用 0008，保留所有原行為測試，僅更新新增 base_credit 欄位的預期。
控制器涵蓋重複提交、初始化／釋放、過期結果、寫入失敗及成功後重載失敗；e2e 涵蓋兩種瀏覽器的搜尋排序、確認取消、調額歷史、語言及登出。
執行 npm test、SQL suites 與完整 npm run e2e，結果記於未納入 git 的結果檔。
