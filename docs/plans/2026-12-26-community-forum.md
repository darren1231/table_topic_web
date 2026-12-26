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
列表固定每頁 20 筆摘要，只有 id、時間、標題、120 字前段、語言、暱稱、讚數與收藏數；點開才取得完整內容，不傳作者 Email 或 UUID。

所有社群表啟用 RLS 並撤銷直接讀寫權限。公開 RPC 檢查已確認登入者；管理員額外透過既有 app_admins 與 auth.users 確認身分，不信任可修改的 user_metadata。
SECURITY DEFINER 的 RPC 為使用者指定架構，固定空 search_path、完整 schema 名稱，撤銷 PUBLIC／anon 權限後僅授權 authenticated。
內部函式位於 private，不授權瀏覽器角色。SQL Editor 手動執行 0006 前須已有 0001～0005。

## 收藏與獎勵

- 收藏先由伺服器 RPC 建立防重紀錄與獎勵，再由 practice-repository.saveCommunityPost 驗證並複製為新卡，introducedAt／dueAt 均為 null。
- 本機失敗不宣稱成功；重試同一 RPC 不重給獎勵，再嘗試本機提交。若貼文已下架，既有收藏者可取回自己首次收藏的快照，其他人無法新收藏。
- 社群來源 ID 防止重複建卡，包含已封存或垃圾桶的既有副本；作者下架或管理員隱藏不會刪除個人副本。
- 獎勵單位沿用既有 AI 餘額的美元單位。可調 SQL 常數 community_reward_credit()=1、community_reward_cap()=10；每次他人首次收藏加 1 美元，每位作者每台北日最多 10 次。
- token_ledger.kind='share_reward'、amount=0，不額外發可兌換代幣；detail.credit_usd 計入 get_my_ai_balance 的 bonus_credit。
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
整體執行 npm test 與 npm run e2e；正式資料庫套用及真實多連線壓力驗證由使用者依完成報告執行。

Supabase 官方文件已核對：

- [Database functions](https://supabase.com/docs/guides/database/functions)：RPC、SECURITY DEFINER 的 search_path、擁有權檢查與撤銷預設執行權限。
- [Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)：公開 schema 的 RLS 與資料存取控制。
- [Changelog](https://supabase.com/changelog.md)：檢查近期與本次資料庫／RPC 用法相關的變更；本功能不使用 http extension 或新增 SDK 版本。
