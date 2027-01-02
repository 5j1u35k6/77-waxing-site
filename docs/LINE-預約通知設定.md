# LINE 官方帳號通知（設定步驟）

2026-12-08 起，預約表單已不再收集顧客 Email。顧客的預約通知改由 **LINE 官方帳號** 發送。
下面的步驟要由店家在 LINE 後台完成；完成後把第 4 步的資料交給工程端，再接上程式。

---

## 0. 先了解原理（一分鐘）

- 網站的「LINE 登入」用的是 **LINE Login channel**。
- 官方帳號要主動傳訊息，要用 **Messaging API channel**。
- 只有兩個 channel 放在 **同一個 Provider** 底下時，登入取得的 LINE userId 才能拿來推播。
  這一點設定後無法更改，請務必確認。
- 顧客必須 **加官方帳號好友**，才收得到推播訊息。

---

## 1. 在 LINE Official Account Manager 開啟 Messaging API

1. 登入 <https://manager.line.biz/>，選擇 77waxing 的官方帳號。如果還沒有，先建立一個。
2. 右上角「設定」→ 左側「Messaging API」→「啟用 Messaging API」。
3. 選擇 Provider 時，**選目前網站 LINE 登入所在的同一個 Provider**。
   - 不知道是哪一個：到 <https://developers.line.biz/console/>，看「LINE Login」channel 掛在哪個 Provider 底下。
4. 隱私權政策、服務條款網址可以先留空，按確定。

## 2. 在 LINE Developers 取得 Channel access token

1. 到 <https://developers.line.biz/console/>，進入剛剛的 Provider，點選新出現的 **Messaging API** channel。
2. 「Messaging API」分頁 → 最下方「Channel access token (long-lived)」→ 按「Issue」。
3. 複製這串 token。**它等同密碼，不要貼在聊天室或公開文件。**

## 3. 把官方帳號和 LINE 登入連起來（讓顧客登入時順便加好友）

1. 同一個 Provider 下，點選 **LINE Login** channel →「Basic settings」。
2. 找到「Linked LINE Official Account」（連結的官方帳號），選擇 77waxing 官方帳號，儲存。
3. 之後由工程端在登入網址加上 `bot_prompt=aggressive`。顧客用 LINE 登入時，就會看到「加入好友」的選項。

## 4. 把設定放進 Apps Script（不經過聊天室）

1. 打開網站通知用的 Google Apps Script 專案。
2. 左側「專案設定（齒輪）」→ 最下方「指令碼屬性」→「新增指令碼屬性」。
   - 屬性：`LINE_CHANNEL_ACCESS_TOKEN`，值：第 2 步的 token。
   - 屬性：`LINE_STORE_USER_ID`，值：店家自己的 LINE userId，用來接收「新預約待確認」通知；多人可用逗號分隔。另外所有用 LINE 登入的後台管理員（Firestore `admins`）會自動收到店家通知，不必另外設定。
     - 取得方式：店家用 LINE 登入網站會員一次，再到 Firebase 主控台 → Firestore → `memberProfiles` 找到自己那筆的 `lineId`。
     - 也可以請工程端協助查詢。
3. 儲存。完成後告訴工程端「LINE 屬性已設定」。

## 5. 程式（已完成，2026-12-08）

- `apps-script/LineNotify.gs`：依預約狀態推播 LINE。
  - 顧客會收到：已收到、待付定金、已確認、無法安排。
  - 店家會收到：新預約待確認。
  - 顧客的 LINE userId：LINE 登入的會員從 uid（`line_<userId>`）取得；與 Google 合併的會員從 `memberProfiles` 讀取。
  - 推播失敗不影響預約。
  - 同一筆預約、同一狀態只會送一次。
- LINE 登入網址加上 `bot_prompt=aggressive`。第 3 步連結官方帳號後，顧客登入時會看到「加入好友」。
- 指令碼屬性超過 50 筆時，Apps Script 設定頁會變成唯讀。這時改用暫時的 `setupLineNotify()` 程式寫入屬性，寫完就刪掉那個檔案。

## 5-1. 預約前一天提醒（2026-12-09 新增）

- `apps-script/LineReminder.gs`：每天台北時間 10 點，找出「明天」狀態為「已確認」的預約，用 LINE 提醒顧客（日期、時間、項目、地點、注意事項連結）。只傳給顧客，不傳給店家；同一筆預約只提醒一次。
- 第一次使用：把 `LineReminder.gs` 貼進 Apps Script 後，在編輯器上方選 `setupLineReminderTrigger` →「執行」一次（第一次會要求授權）。之後就會每天自動跑，不用再按。
- 想先看明天會提醒誰、不真的送出：執行 `testTomorrowLineReminders`，在「執行記錄」查看。
- 需要 LINE 登入用的服務帳號設定（與 `LineAuth.gs` 共用），才能讀取預約資料。

## 5-2. 施作後的關心、去角質與回訪提醒（2026-12-24 新增）

- `apps-script/LineAftercare.gs`：每天台北時間 11 點檢查。
  - 施作隔天：問顧客皮膚狀況（附按鈕），並寫明哪一天可以開始去角質。
  - 到了那一天：再傳一張提醒。顧客回報不舒服就不傳，並通知員工。
- 日期推算：週六、日、一施作是週三；週二到週五施作是週日。之後每週一到兩次，固定週三和週日（只寫在卡片上，不每週推播）。
- 滿 4 週：熱蠟提醒回除（4–6 週，寫明日期）、臉部保養（肌膚管理，不含鬆筋與身體項目）提醒回來保養，附預約按鈕。已有之後同類預約的顧客不送。
- 只有後台已按「完成」的預約才會送。顧客需有 LINE 登入並加好友。
- 第一次使用：在編輯器選 `setupLineAftercareTrigger` →「執行」一次。想先看今天會送給誰、不真的送出：執行 `testLineAftercare`。

## 5-4. 顧客沒加官方帳號好友（2027-01-02 新增）

- LINE 對沒加好友或已封鎖的人推播，一樣回 200，但對方收不到。唯一例外是 7 天內傳過訊息給官方帳號的人。所以傳給顧客前先用「取得個人資料」確認。
- 預約頁（`assets/line-friend.js`）：登入後先確認，沒加好友就先請顧客加入，加了才能繼續預約。查不到狀態時不擋。
- 店家：新預約卡片、收定金／確認的回覆與前一天提醒，都會寫明顧客沒收到，請自行聯絡。
- 顧客之後加好友：Webhook 的 `follow` 事件會補送還沒到的預約目前狀態的通知，每則只送一次。2027-01-02 更新前漏掉的不會補。

## 5-3. 壽星優惠券（2026-12-31 新增）

- `apps-script/LineCoupon.gs`：後台「顧客資料 → 生日篩選」按「用 LINE 派券」時才會送，沒有自動排程。
- 每派給一位顧客用掉 1 則官方帳號訊息；本月則數用完時，名單會顯示沒有送出。

## 6. 重新部署 Apps Script

1. 在 Apps Script 新增檔案 `LineNotify.gs`、`LineReminder.gs`，貼上 repo 裡同名檔案的內容；`Code.gs`、`LineAuth.gs` 也換成最新版本。
2. Apps Script 右上「部署」→「管理部署作業」→ 選目前的網頁應用程式 → 鉛筆圖示 → 版本選「新版本」→「部署」。
3. 網址不會改變，網站不用改設定。

## 7. 測試

1. 用自己的手機以 LINE 登入網站，並加入官方帳號好友。
2. 送出一筆測試預約，確認：
   - 店家的 LINE 收到「新預約待確認」。
   - 自己的 LINE 收到「已收到預約需求」。
3. 到後台把這筆預約改成「已確認」，確認 LINE 收到「預約已確認」。
4. 測試完成後，在後台刪除這筆測試預約。

---

## 費用提醒

LINE 官方帳號的推播訊息有每月免費則數，超過需要升級方案。
台灣方案目前大致分為輕用量、中用量、高用量，實際則數與價格請以 LINE 官方公告為準。
每筆預約大約會用 2～3 則（已收到、已確認，有需要時再加付款提醒）。

## 2026-12-09 起：全部只走 LINE

- 網站（預約、77select 商店、兩邊後台）只能用 LINE 登入；Google／WhatsApp 登入與 Email 欄位都已移除。
- Apps Script 已不再寄 Email：`Code.gs` 只負責接收網站通知請求，實際訊息由 `LineNotify.gs` 透過 LINE 官方帳號推播。
  - 預約：送出預約時通知店家＋顧客；待付定金、預約已確認、前一天提醒只通知顧客。
  - 77select 訂單（2026-12-31 起）：新訂單與之後每次狀態更新（接單、處理中、待取貨／出貨、完成、取消）都把完整訂單資訊傳給顧客與所有管理員；在 LINE 卡片上按按鈕的那位管理員只會收到回覆卡片，不會重複收到推播。顧客沒收到時，管理員的卡片會註明。
- `firebase/firestore.rules` 已移除所有 Email 欄位（預約、商店訂單、商店問答），必須在網站更新前先部署：

  ```bash
  firebase deploy --only firestore:rules
  ```
- 後台登入：用 LINE 登入後，若畫面顯示「還沒有後台權限」與一串 UID，請到 Firebase Console → Firestore →
  `admins` 集合，新增一份文件，文件 ID 填那串 UID（內容可留空或加一個 `name` 欄位）。

---

## 定金期限與逾時自動取消（2026-12-09）

1. 把 `apps-script/` 裡的 `Code.gs`、`LineNotify.gs`、新檔 `DepositTimeout.gs` 貼進 Apps Script 專案（新檔用「+ → 指令碼」建立同名檔案），存檔後「部署 → 管理部署作業 → 編輯 → 新版本」。
2. 在編輯器上方選 `setupDepositTimeoutTrigger`，按「執行」一次。之後每 10 分鐘檢查一次逾期未付定金的預約。
3. 想先看會取消哪些預約、不真的取消：執行 `testOverdueDeposits`，在「執行記錄」查看。
4. 後台「網站設定 → LINE 通知與定金」可改「預設定金金額」與「定金匯款資訊」；沒填時用中華郵政（700）0021179 0725657。LINE 付款通知會附上 `deposit/?amount=金額` 的 QR Code 付款頁。單筆金額在預約「編輯」裡改，再按「確認＋收定金」。

## 後台補發定金通知、延長期限（2027-01-02 新增）

- 位置：後台「預約管理 → 編輯」。只有「待付款」的預約能用，按下去立刻生效，不用再按「儲存修改」。
- 延長期限（`assets/admin-deposit-panel.js`）：最晚到預約開始時間。自動取消會改看新的期限。
- 補發（`apps-script/DepositTimeout.gs` 的 `deposit_notice_resend`）：管理員每按一次就再傳一次，30 秒內重複按不會重送。顧客沒加好友或沒綁定 LINE 時不傳，畫面會請店家自行聯絡。
