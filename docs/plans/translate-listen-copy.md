# 翻譯卡聆聽與複製
每張卡獨立播放與複製，組裝層注入 speech-controller 公開入口及剪貼簿能力。
播放狀態 idle → playing → idle；結束、停止、重新翻譯、換頁、換帳號與 dispose 都停止。
playbackRevision 忽略舊回呼；複製與播放分開記錄，revision 忽略重設後的完成結果。
成功提示兩秒後清除，dispose 釋放 timer 與事件。缺少原生剪貼簿時使用暫時 textarea 並恢復焦點。
驗證：公開控制器、既有朗讀、四語系檢查與完整 e2e。手機仍須人工確認裝置聲音及剪貼簿權限。

M10 必要長字串例外：public/locales/ar.json:591、public/locales/en-US.json:591 為完整指南段落的 JSON 字串，不能拆成多行。
