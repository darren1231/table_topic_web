# 分析結果：播放全部建議

日期：2026-12-11。分支：feat/advice-playback。範圍以已確認的 codex-task-advice-tts.md 為準；任務檔不加入 git。

## 行為與相容性

- 在教練總評標題旁新增「播放全部建議」及停止鍵，歷史分析報告也可使用。
- 順序：各區大標題 → summary／各項 improvements 的 title、detail／每組原句、改善句、文法問題／解釋／規則／例句。空區塊不唸標題，空欄位略過。
- 複用 analysisPairs，以畫面相同順序包含文法修正。不朗讀 rewritten、分數、語速統計或其他介面裝飾文字。
- 完整稿保留既有 buildSpeechChunks、聲音選擇、停頓、速度、暫停／續播；不把建議接到完整稿末尾。
- 建議使用 SpeechUtils 的既有分句、分段與 splitLanguageRuns；只有建議入口補阿拉伯文片段，不改動完整稿的支援語言與分段規則。
- 預設為練習語言，實際中英混合片段切換聲音。使用目前相同 voiceURI／rate；偏好聲音不支援片段語言時，沿用匹配語言的聲音選擇。
- 不呼叫 AI 或音訊 API，不新增持久設定。

## 責任與依賴

- practice-report.adviceTexts：純函式，按報告順序建立文字清單；不存取 DOM、儲存或網路，不修改輸入。
- speech-utils.buildAdviceChunks：建議專用純分段入口；重用原本函式並保留完整稿程式。
- speech-controller：唯一共用佇列與取消代次，控制建議／完整稿互斥、語音引擎、timer、按鈕與租約；沿用工廠 closure 與 dispose。
- practice-controller：產生報告後呼叫注入的 buildAdviceTexts，再透過 bindSpeech 傳入。
- app.js：注入純函式、轉交 adviceTexts，並將導覽 onLeave 連接 speechController.stopAll；既有完整稿 text／language 轉交表達式保留。
- wake-lock.js：不修改，以 acquire／release('speech') 共用租約，與 recording 租約保持獨立。

## 狀態、事件與合法轉換

| 原狀態 | 事件 | 下一狀態與副作用 |
| --- | --- | --- |
| idle | 播放完整稿／建議 | 對應 playing，建立佇列代次、取得 speech 租約並送出第一片段 |
| manuscript-playing | 點既有播放鍵 | manuscript-paused，沿用 pause／清 timer／釋放租約 |
| manuscript-paused | 再點播放鍵 | manuscript-playing，沿用 resume／佇列位置並重新取得租約 |
| 任一播放或暫停狀態 | 開始另一段播放 | 先到 idle：取消舊語音、清 timer、遞增代次、釋放租約，再開始新播放 |
| advice-playing | 最後片段完成／語音錯誤／停止 | idle，取消或完成佇列、還原控制、釋放租約 |
| 任一狀態 | 導覽離頁／隱藏／pagehide／活動歷史對話框關閉／重綁活動報告／dispose | idle，清除 timer 與語音並釋放租約；dispose 另解除全部 binding 與生命週期 listener |
| 任一狀態 | 舊代次 callback／片段重複 callback | 保持狀態，忽略 callback |

原有完整稿 onerror 的跳過片段語意保留；新增錯誤停止規則只作用於建議。取消後的舊事件一律不恢復播放。
bind 可重複，先釋放同容器舊 binding；dispose 可重複，釋放後可重新 bind。

## 驗證與交付

- TDD：先確認 adviceTexts、buildAdviceChunks、新按鈕及控制器入口缺少的紅燈；補重複錯誤 callback、歷史對話框關閉與重複停止標籤的紅燈再修正。
- node:test 驗證順序／空值／不含全文／輸入隔離、混語／預設語言、互斥、完成／停止／錯誤、過期 callback、生命週期與共用錄音租約。
- test/index.js 明列註冊 speech-controller.test.cjs 與 practice-report.test.cjs，確保新功能及原本單獨測試都進入 npm test。
- Playwright 使用假的 speechSynthesis 驗證實際 speak 順序、lang、停止、互斥及離頁釋放，在 Chromium 與 WebKit 執行；保留手機版截圖檢查。
- 執行完整 npm test、npm run e2e，核對四語 catalog／指南、README、CHANGELOG 與本文件。
- 實機需確認 iOS／Android 真實音色、中英混語自然度、已安裝聲音與螢幕保持。自動測試不能證明真實裝置的音訊品質或系統省電行為。

## 使用者測試後的辨識提示

建議清單在總評、逐點改進、句子對照前加入介面語言的大標題，並朗讀每組有提供的句子標題。
每組先說「原句」，停頓後播放原文；再說「改善句」，停頓後播放改善內容；文法說明也先播報提示。
practice-controller 透過既有 t 取得四語標籤，傳給 adviceTexts 的 spokenLabels 參數；純函式不存取介面或全域語系。
提示與內容各為獨立文字項目，沿用建議分段既有的 525ms 段末停頓，沒有改動完整稿分段、速度或控制器狀態。
TDD 先修改順序／語系標籤測試確認缺少提示的紅燈；瀏覽器檢查實際 speak 次序，並量測標題及「原句／改善句」後至少 500ms 的間隔。
