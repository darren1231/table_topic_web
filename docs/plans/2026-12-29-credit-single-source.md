# 預設 AI 額度改為資料庫單一來源

使用者已確認修改 #76：預設額度只存在 `private.ai_base_credit()`，目前為 1 美元；0008 尚未套用正式庫，可更新檔頭說明，SQL 行為保持不變。

## 計價與過渡

- `get_my_ai_balance()` 回傳 `base_credit`，balance、respond、transcribe 共用 `getAiCreditBalance(row)`，不再傳入 API 設定值。
- 有此欄位時以其數字或十進位字串計算；負數、NaN、Infinity、null、非數字或其他型別都回 503，respond／transcribe 不呼叫上游 AI。
- 舊 RPC 沒有此欄位時，暫用程式內常數 `DEFAULT_BASE_CREDIT_USD=1`；這只供 0008 套用前過渡，無效欄位不視為缺少。
- `bonus_credit` 維持可正可負；總額度與已用金額驗證沿用既有行為。扣額、代幣及 SQL RPC 的交易規則不變。
- 移除 `AI_USER_CREDIT_USD` 的 API 設定讀取、呼叫端參數、測試環境設定與 README 環境變數表。未發現 public 或 `.env*` 範例需要修改。

## 部署

已套用 0001–0007 者，只需在 SQL Editor 整檔執行 0008 一次；可在合併前或後執行，不需核對 Vercel 額度變數。
若先執行 0008，合併前不要將使用者淨加碼扣為負數，因為舊 API 不接受負加碼。
日後調整全體預設額度須新增 migration 修改 private 函式；單一使用者加減仍使用後台 RPC。

## 文件沿革

現行 [AI 額度管理計畫](2026-12-29-admin-ai-credit.md)、README 與尚未發布的 CHANGELOG 已更新。
[系統 AI 舊計畫](2026-11-08-system-ai-key.md)與[打卡代幣舊計畫](2026-11-12-streak-tokens.md)中曾採用環境變數設定預設額度。
這些歷史記錄維持原文；其環境變數設計由本計畫取代，不再是現行部署步驟。

## 驗證

公開測試介面為計價純函式及三個 HTTP handler，沿用 node:test 與既有 mock RPC／上游邊界。
先以 `base_credit='2'` 令舊 API 回 503 取得紅燈，再修正取值，驗證缺欄位回退、零額度、負加碼、無效資料及記帳前後額度一致。
設定介面另先驗證不再回傳 credit 取得紅燈，再移除舊讀取；其餘模型、價格、簽章與驗證順序不變。
執行 npm test、序列 SQL suites，最後再單獨跑完整 npm run e2e，避免 PGlite 與瀏覽器爭用記憶體。
未新增非同步狀態、事件、timer、持久寫入或載入格式變更。
