# 77waxing｜目前正式基準

> 修改前先閱讀本檔。這裡只記錄「現在仍有效」的產品規則，不保存舊版實作歷史。

## 架構

- 正式站為 GitHub Pages 靜態前台：`/`、`/about/`、`/first-visit/`、`/beginner/`、`/booking/`、`/admin/`。
- 正式資產使用穩定名稱，不再以 `v1/v2/v3/v4` 表示目前版本；核心入口為 `nav.js`、`booking-core.js`、`admin-core.js`、`admin-firebase.js`、`admin-dashboard.js`、`catalog.css`、`footer.css`、`beginner.css`。
- 上線蓋板（店家 2026-12-31）：`assets/launch-cover.js`＋`launch-cover.css`＋插畫 `launch-77.webp`，首頁 `<body>` 最前面載入；樣式是置中的小卡片、後面看得到變暗的官網（店家給的參考圖），不是全螢幕；77select `store/` 有相同的一份，改一邊要同步。每台裝置每天、兩站分別跳一次（店家 2026-12-31；從另一站蓋板過來也照跳），`?cover=1` 一定顯示，直接開某個區塊或商品時不顯示。點蓋板本身沒有作用，只有按鈕有作用。「恭喜晒77！」（粵語寫法）的木棒數兩站、所有訪客共用，由 Cloudflare Worker `77-launch-cheer`（`cloudflare/launch-cheer/worker.js`，Durable Object）即時同步，不寫 Firestore；從螢幕最底往上疊，每 100 根疊過蓋板頂端就清空重疊。下架：移除首頁的 script 與 css 兩行。
- 連結頁 `/link/`（店家 2026-12-31，給 IG 自我介紹用）：`link/index.html` + `assets/link-page.js`，77waxing 與 77select 合併一頁。價目讀 `services/catalog-main`，明星商品讀 77select 的 `shopProducts`／`storefront.stars`（預設清單用 77select `store/catalog.js`），不在這頁另存價格。網址改變時要重做 `assets/link/qr.svg`。
- Firebase Authentication + Cloud Firestore 是正式資料層。
- 公開前台匿名 Firebase Auth 固定使用獨立命名 app `77waxing-public`；不得與管理後台 `[DEFAULT]` 的管理員登入共用 Auth persistence，避免公開頁面匿名登入覆蓋後台 session。
- 管理後台讀寫 `services/catalog-main` 時只能使用 `[DEFAULT]` 的非匿名管理員 Auth；admin context 不得自動執行匿名登入。
- Google Apps Script `apps-script/Code.gs` + `LineNotify.gs` 負責預約與 77select 訂單的 LINE 官方帳號通知（不再寄 Email）。
- 服務／價目唯一公開 renderer 為 `assets/catalog-dynamic.js`；資料來源為 `services/catalog-main`，並使用瀏覽器快取後再背景同步 Firestore。

## 登入與通知（2026-12-09 起只用 LINE）

- 顧客端（網站、77select 會員）只用 LINE 登入；兩邊後台改用帳號密碼（店家 2026-12-31）。Google、WhatsApp、Email 登入與所有 Email 欄位、寄信程式都已刪除，不得再加回。
- 後台帳號密碼：`assets/admin-accounts.js`（77select 有一份相同的 `admin-accounts.js`，改一邊要同步）＋ `apps-script/AdminAccounts.gs`。密碼由 Firebase Auth 保存；帳號在內部接上 `@admin.77waxing.invalid`，不顯示。兩個後台共用同一組帳號。權限看 `admins/{uid}`，名單只能由 Apps Script 寫入，管理員在後台「管理員」頁新增、重設密碼、移除。
- 後台帳號用獨立的 uid（`admin_…`），不可掛在 LINE 會員的 uid 上（會員可以自己改密碼，會繞過後台密碼）。原本用 LINE 的管理員在登入頁按「用 LINE 確認身分並設定」（`assets/admin-line-login.js`）設定一次：名單換成新 uid，舊 uid 存在 `notifyUid`，LINE 店家通知照舊；之後用 LINE 登入前台只是一般會員。
- 網域（2026-12-31）：77waxing 是 `https://77studio.win/`，77select 是 `https://77select.win/`，都由 GitHub Pages 提供（各 repo 的 `CNAME`）。每頁網址直接接在網域後面（`/link/`、`/booking/`），站內路徑一律從 `/` 開始。舊的 `5j1u35k6.github.io/...` 由 GitHub 自動轉到新網址，不要在 LINE 後台刪掉舊的回呼網址。
- 會員全名：顧客登入後沒有 `memberProfiles/{uid}.fullName` 就跳出「輸入全名 → 再確認一次」（`assets/member-auth.js`，兩個 repo 各一份），舊顧客也補填一次；兩站共用同一筆，填過就不再問。LINE 暱稱只存 `lineName`，不可以寫進 `fullName`／`displayName`，也不帶進預約或結帳的姓名欄。預約、結帳時改姓名不會改到全名，顧客要在會員中心修改。後台顧客視窗的「會員全名（本人確認）」和預約姓名分開顯示。
- 兩個網站不同網域，會員登入各自保存。`line-auth/` 回呼頁兩個 repo 各一份（內容相同），只回到自己網域；允許的網址在 `cloudflare/line-auth-proxy.js` 與 `apps-script/LineAuth.gs`（`LINE_CALLBACK_BY_PREFIX`），LINE Developers 的 Callback URL 也要有。
- LINE 推播：`apps-script/LineNotify.gs`（指令碼屬性 `LINE_CHANNEL_ACCESS_TOKEN`、`LINE_STORE_USER_ID`）；網站以 `assets/notify-dispatch.js` 觸發，網址存在 `settings/general.appsScriptUrl`（77select 為 `shopSettings/public.appsScriptUrl`）。LINE 登入網址帶 `bot_prompt=aggressive`。
- 預約通知對象（店家 2026-12-09 確認）：只有「送出預約」店家與顧客都收到；「待付定金」「預約已確認」「前一天提醒」只通知顧客。前一天提醒在 `apps-script/LineReminder.gs`（每天台北 10 點，需執行一次 `setupLineReminderTrigger()`）。
- 施作後提醒（店家 2026-12-24）：後台標「完成」後，熱蠟隔天問皮膚狀況並寫明去角質日期（週六日一施作→週三，週二到五→週日），當天再提醒一次。`apps-script/LineAftercare.gs`（每天台北 11 點，需執行一次 `setupLineAftercareTrigger()`）。滿 4 週提醒熱蠟回除（4–6 週）與臉部保養，已有之後同類預約的不送。
- 77select 訂單通知：新訂單店家＋顧客，之後每次狀態更新只通知顧客。
- 顧客必須用 LINE 登入並加官方帳號好友才收得到推播。
- 新預約建立後以實際 `bookingId` 立即觸發 dispatch，Apps Script 以 bookingId + status + 對象去重。

## 首頁（店家 2026-12-22）

- 「認識 77」內的順序固定：故事 → 關於環境 → Google 評論（`#reviews`，Featurable；手動評論截圖 2026-12-23 拿掉）。
- 首頁只做介紹（店家 2026-12-23）：`#notice` 是「服務流程」四步時間線（預約前、預約後、當天、結束後），不列定金、遲到或施作前後細則；細項在預約時才列（選項目時的注意事項、確認步驟的「來之前」提醒與定金規則）。
- 小幫手只給簡短回覆，不寫定金、遲到等細則（怕顧客誤會），引導到線上預約或 LINE；細則以預約頁的 `DEPOSIT_RULES` 為準。
- 小幫手用珊瑚橘 `#e9b399`（之前頁尾用過的顏色，店家 2026-12-23）；每次進首頁先顯示「有疑問？問小幫手」，5 秒後收合成對話框問號圖示，不再另外跳提示泡泡。
- 小幫手視窗高度固定 612px（店家 2026-12-30 截圖），切分類或多問幾題都不變，內容在裡面捲動；螢幕較矮時才縮到畫面放得下。

## 預約須知與如何前往（`/services/`，店家 2026-12-31）

- 給預約好的客人看：`services/index.html` + `assets/visit-guide.js`／`visit-guide.css`，樣式沿用首頁。LINE 通知的「施作前注意事項」和預約完成畫面都連到這頁。
- 已用 LINE 登入的客人自動顯示自己接下來的預約（待確認、待付定金、已確認），最近的先選；沒登入也能看，自己選分類，同分類須知不同時再選項目。`?for=wax,face`（`service-care-content.js` 的 guides 代號）可直接指定須知。
- 分類讀 `services/catalog-main`，須知只有 `assets/service-care-content.js` 一份，定金規則只有 `DEPOSIT_RULES` 一份。交通資訊和首頁 `#visit` 各有一份 HTML，要一起改（`tests/service-care.cjs` 會比對）。
- 須知以官網首頁為主（店家 2026-12-31）：首頁小幫手有寫的，`service-care-content.js` 必須一致；首頁沒寫的細項由預約頁與這頁列出。沒有專屬須知的項目用同類的須知（腹部緊實用按摩），不顯示「尚待店家確認」。
- 舊的 `/services/<分類>/` 都轉到 `/services/?c=<分類網址>` 並選好分類（四個舊頁是轉址檔，其他由 `404.html` 處理）。舊版面 `catalog-dynamic.js` 已沒有頁面使用。

## 預約前台

- 日期時段步驟：先在月曆選日期，下方只列出那一天的所有時段（2026-12-09 店家指示）。
- 可以約當天（店家 2026-12-09 指示）：當天只開放現在 30 分鐘以後的時段（`SAME_DAY_LEAD_MINUTES`），更早的時段不顯示；過去日期不可選。
- 每 30 分鐘一格；網站設定最早時間可從 `08:00` 開始。
- 顧客預約頁只顯示真的可以預約的時段（店家 2026-12-31）：待確認／已確認的預約、店家關閉、已過或時間重疊的都不顯示；當天一個都沒有時顯示說明文字。後台「時段功能」照舊顯示全部。
- 服務時間依 catalog 個別項目設定，結束時間依實際 duration 計算；整理緩衝仍納入時段鎖定。
- 開放預約範圍（店家 2026-12-31）：每月 25 號（台灣時間 00:00）開放下個月整個月，25 號以前只能預約到當月月底。規則只在 `assets/booking-window.js`，月曆、時段與送出前核對共用；不再有「最遠可預約天數」設定，Firestore 舊的 `maxAdvanceDays` 不使用。
- 顧客選好的時段若之後被占用／封鎖，下一步或送出前必須要求重選。
- 服務頁與價目頁不得先顯示舊資料再覆蓋；首次無快取時只顯示中性載入狀態。
- 預約第一步可多選施作項目，也可以跨分類（切換分類不會清掉已選的項目，分類按鈕顯示已選數量）：合併成一筆預約，`serviceName` 為「分類A｜項目1 + 項目2、分類B｜項目3」。加購在第一步、選了該分類的主項目後才出現，加購時間也算進總時長；只選小部位（名稱含小鬍子、小腹線、鬍子、腋下）時不能加購，同分類要有主部位才會出現加購（店家 2026-12-09）；鎖定時段依加總時間計算。一筆最多 720 分鐘（rules 上限）。選項目時跳出的注意事項視窗只顯示剛點的項目；下方的「施作前注意事項」預設收合。
- 預約聯絡資料的手機欄位使用「英文國名 + 國際冠碼」選單（A→Z，預設 Taiwan +886）與本地號碼同框顯示；依國家嚴格限制允許位數，Taiwan 必須 10 碼、Japan 必須 11 碼。Firestore 保留本地號碼並另外儲存國家、冠碼與完整國際格式。
- 預約送出優先寫入國家、冠碼與完整國際格式；若線上 Firestore rules 尚未同步而回傳 `permission-denied`，前端必須自動改用舊 schema 重試並把國際手機資訊附記到 note，不能讓整筆預約失敗。
- 第一步選項目時，下方即時顯示「已選 N 個項目｜施作約 X 分鐘」（各項目時間加總，加購不計）；成功頁也顯示。Firestore rules 每次請求有 1000 次運算上限，所以預約建立時只檢查第一格與最後一格的時段鎖（每一格的鎖在自己的 create 規則裡確認屬於這筆預約），模擬器測過 720 分鐘可通過。
- 預約表單不再詢問「匯款帳號後五碼」與「預約當天是否可能在生理期」（店家 2026-12-22）；舊預約的 `transferLast5`、`customerPeriodOnDay` 後台照常顯示，後五碼仍可在編輯預約補填。
- 生理女必答「目前是否懷孕」(`customerPregnancy`: no/yes/unsure)；選「懷孕中」時必填懷孕週數（1–42），寫進備註 `[懷孕週數] 12 週`。
- 生理女選了女性熱蠟的私密處主項目時，必填「上次例假日期」(`customerLastPeriodDate`，不能晚於今天)，或勾選「目前沒有例假」（備註 `[例假] 目前沒有例假`）；懷孕中不問。例假日 D 的前 5 天到後 5 天（共 11 天）是高風險期，預約日落在裡面時按「確認內容」會跳出提醒，可改日期，或按「我會使用棉條，維持這天」（備註 `[例假提醒] …`）。目前只看上次例假日，不推算下次週期。
- 除毛／做臉詳細資料（店家 2027-01-01）：第三步依選的項目顯示，兩類都選就兩份都填，全部必填。分類跟施作前注意事項同一套（`WaxingServiceCare.resolve`）：熱蠟填除毛、肌膚管理與臉部鬆筋填做臉，身體項目不填。題目、讀寫格式與後台顯示都在 `assets/booking-intake.js`，答案一題一行寫進備註（`[除毛] 題目：答案`、`[做臉] …`），不用更新 Firestore rules。懷孕沿用「女生施作前確認」的答案，不重複問；軟膜價格讀後台加購項目、每個部位各算一份（私密＋腋下＝ × 2，店家 2027-01-01），只選小部位時不問。備註超過 1000 字時只截短顧客自己打的文字（`fitBookingNote`）。
- 同一份資料會出現在：送出預約時給顧客與店家的 LINE（`apps-script/LineNotify.gs` 的 `lineIntakeText_`，其他狀態的通知不帶），以及後台 CUSTOMER PROFILE／CUSTOMER HISTORY。只有預約本人和管理員讀得到。
- 選女性私密處時，施作前中後注意事項關閉後，接著顯示例假避開日期的動畫（`assets/period-care-ui.js`）。共用文字與判斷在 `assets/booking-extras.js`。沒有欄位的資料一律寫進備註，不用更新 Firestore rules。
- 定金規則（店家 2026-12-09）：NT$1000 多退少補；首次來店或店家按「確認＋收定金」才需要。按下時後台寫入 `depositAmount`（預設 1000）、`depositRequestedAtMs`、`depositDueAtMs`：當天預約或晚上 10 點後才預約隔天的 1 小時，其他 6 小時，不超過預約開始時間（`assets/deposit-rules.js`）。LINE 付款通知寫明金額、期限、匯款資訊（`settings/general.depositBankInfo`）與退款規則。`apps-script/DepositTimeout.gs` 每 10 分鐘把逾期仍「待付款」的預約自動取消（`rejectionReasonCode: deposit_timeout`）、釋出時段並 LINE 通知顧客。取消或改期定金都可退；遲到 15 分鐘以上或未能前來不退（店家 2026-12-22）。預約確認頁列出定金規則。
- 定金付款 QR（2026-12-09）：帳號中華郵政 700／0021179 0725657（`assets/deposit-rules.js` 的 `DEPOSIT_BANK`）。`deposit/?amount=N` 頁面即時產生台灣 Pay 轉帳 QR（TWQRP，金額帶入；部分銀行如國泰不讀金額），可下載與複製帳號。LINE 待付定金訊息附上這頁連結，金額用該筆 `depositAmount`。金額優先順序：單筆「編輯」改的金額 → 後台「網站設定」的預設定金金額（`settings/general.depositAmount`）→ 1000。LINE 待付定金訊息另外附 QR Code 圖片（`deposit/qr/<金額>.png`，`tools/deposit-qr.py` 產生 500～5000 元每 100 元；其他金額只附連結；換帳號時要重跑）。LINE 通知推播前在 script lock 裡佔位，同一則訊息只送一次。
- 後台預約管理的「服務」欄下方顯示懷孕（含週數）、上次例假、例假高風險期等小標籤（需要注意的標紅）；有後五碼才顯示。高風險期依目前的預約日計算。
- 預約表單沒有 Email 欄位，預約資料不寫 `customerEmail`；Firestore rules 也不接受 Email 欄位。

## 管理後台

- 線上預約頁（`booking/`，body class `booking-page`）也沿用新首頁風格：`assets/booking-home-theme.css` 最後載入，只改外觀，預約流程與會員／LINE 登入程式不動。
- 外觀沿用 2026-12-08 新首頁風格（奶油底、咖啡色字、木色 Jost 英文標籤、16px 圓角細框卡片、膠囊按鈕、t 標誌）：`assets/admin-home-theme.css` 最後載入（後台與顧客紀錄頁），各 admin CSS 的舊灰色已換成首頁色票。
- 側欄固定：`總覽 → 預約管理 → 預約行事曆 → 顧客資料 → 服務功能 → 時段功能 → 價格功能 → 網站設定`。
- 顧客資料「生日篩選」（店家 2026-12-31）：在「新增紀錄」右邊，選月份列出壽星，用 LINE 官方帳號派優惠券。一列一張券（項目＋折抵或優惠價＋金額），「＋」新增一列、「－」移除最後一列，最多 10 列；使用期限預設當月月底。畫面在 `assets/admin-birthday.js`，推播在 `apps-script/LineCoupon.gs`，派券紀錄存 `customers/coupon_*`（`kind=customer_coupon`，只有管理員能讀）。
  - LINE 對沒加好友或已封鎖的人推播也回成功，所以派券前一定先查好友狀態，收不到的人不能勾選。已派過、和別人共用同一個 LINE（代訂）的不預設勾選。
  - 每位收件人有固定編號（LINE Retry-Key），連線中斷再按一次不會重複派。
- 側欄沒在用時收合（店家 2026-12-30）：桌機收成 64px 圖示列，滑鼠移上去／鍵盤移入才展開並蓋在內容上，離開就收合；手機只留標誌、目前頁面與選單鈕，選好頁面自動收合（`assets/admin-sidebar.css`、`assets/admin-sidebar.js`）。新增選單項目時要在 `admin-sidebar.css` 補圖示。
- 預約時間必須顯示「開始–服務結束」，例如 `11:00–12:30`。
- 每筆預約必須保留永久「刪除」；永久刪除同步刪除該 booking 的 availability locks。取消與永久刪除是不同操作。
- 打開後台一律從「總覽」開始（`admin/index.html` 進場時清除網址 hash）。
- 預約管理一頁 10 筆，上方分「今天以後／待處理／過去」（預設今天以後，由近到遠）；總覽「前往處理」直接開「待處理」。操作按鈕用短文字排成一行：「收定金」＝確認＋收定金，「免定金」＝確認免定金，「已付款」＝標記已付款（店家 2026-12-22）。
- 手動新增預約（店家 2027-01-01）：預約管理右上「新增預約」登記不是從網站來的預約（`assets/admin-manual-booking.js`，`source: manual`、直接是「已確認」、`ownerUid: null`），同一筆交易佔住時段鎖；店家可選任何日期時間，只擋和其他預約重疊。存好後產生 `/claim/?t=<128 位元亂數>`，由店家自己傳給顧客；之後點「未綁定 LINE・取得連結」可再拿一次、換新連結（舊的失效），綁錯人可解除。
  - 顧客端 `claim/index.html`＋`assets/booking-claim.js`，後端 `apps-script/BookingClaim.gs`：登入前不顯示任何預約內容；登入後先看日期、項目和遮住的姓名，按下確認才綁定。一條連結只有第一個人能綁（以文件 updateTime 防止同時寫入），已取消的不能綁。綁定後補送「預約已確認」LINE，並只帶入會員還沒填的手機、性別、生日。
  - token 存在預約的 `claimToken`，不可放進所有登入者都讀得到的集合（例如 `availabilityLocks`）。手機必填：後台刪除顧客以手機比對。
- 編輯預約可把開始時間每次提早／延後 30 分鐘、時長每次加減 30 分鐘（同一天內）；撞到其他預約不能儲存，交易內重新核對時段鎖並釋出不用的時段。改時長時施作時間跟著改；改時間不會自動通知顧客。
- 服務管理上方固定的分類列跟首頁一致，新增分類就多一格；跟首頁重複的三類（`assets/home-cards.js` 的 `EXTRA_CATEGORY_TABS`）歸到相同內容的那一類，卡片標「首頁沒有這個分類」。這只是後台的顯示分組，不改資料。
- 預約管理的顧客姓名可點擊，顯示：姓名／電話／性別／LINE 綁定／會員全名（平板與桌機併成一列）、除毛／做臉詳細資料、過去預約紀錄、備註。後台各處都不顯示顧客 Email（舊 Email 資料已於 2026-12-09 清除）。
- 預約行事曆：月檢視每格顯示前 3 位顧客（時間＋姓名），點整格或姓名進入該日「日」檢視；日／週檢視的顧客姓名可點擊，開啟 CUSTOMER HISTORY。
- CUSTOMER HISTORY 依序為：基本資料 → 除毛／做臉詳細資料 → 預約歷史 → 備註（顯示最新備註，可展開編輯歷史）→ 資料表。
- 價目只有一份（店家 2026-12-24）：後台「服務管理」的 `services/catalog-main`。後台改價格、新增／刪除／關閉項目，首頁價目視窗（`assets/home-prices.js`）、服務頁和預約頁都直接讀這份，不得在首頁另外寫死價目。說明含「不適用」的直接顯示，其他說明點開才看；時間是預設「約 90 分鐘」時首頁不顯示。
- 首頁服務卡片也跟著後台（店家 2026-12-24）：分類的新增、刪除、關閉、改名、排序直接反映在首頁；「大約多久」由各項目的「顯示時間文字」自動列出，介紹文字裡不寫時間。介紹文字在服務管理按「首頁介紹」修改，存在 `services/home-cards`，預設文字在 `assets/home-cards.js`。女士、男士熱蠟共用「熱蠟」卡片；「私密保養」只在首頁介紹，沒有價目分類。
- 重複分類：臉部保養／臉部放鬆／身體放鬆和對應的肌膚管理／臉部鬆筋／身體保養同時開放時算重複，首頁不顯示，服務管理出現「隱藏重複分類」按鈕（隱藏不刪除，並把「臉部鬆筋加購」搬進臉部鬆筋）。對應分類刪除或關閉後就不算重複，由它接手同一張首頁卡片（店家 2026-12-24 刪除身體保養、保留身體放鬆）。
- 客別只顯示 `新` 或 `舊`。
- 「預約概況 > 待確認」只計算 `pending_confirmation`；「營運總覽 > 待處理」包含待確認與待付款。
- 總覽不顯示版型／資料狀態等系統說明文案；保留指標與圖表本身，空資料直接以 0 或空圖表呈現。
- 時段功能只顯示單一自訂日期按鈕；點擊後開小型月曆，選日後關閉。今天與過去日期不可選。
- 關閉的時段只代表顧客不能從那個時間開始，不佔用前一筆預約的施作時間（店家 2026-12-31：用開放的時段控制開始時間，例如只開 10:00、11:30、19:30）。預約之間仍以時段鎖避免重疊。
- 時段功能「新增特殊時段」（店家 2026-12-31）：只替選好的那一天加開平常不顯示的時間，由店家自行輸入（可以不是整點／半點，例如 19:45；最晚 23:30），存在 `settings/availability_日期.extraTimes`；顧客預約頁當天會多出這些時段，不受營業時間限制，但施作不能跨過午夜。時段鎖一律用 `assets/slot-overlap.js` 以 30 分鐘區間判斷重疊，不能只比對開始時間。後台標示：淺綠「未預約」（點一下移除）、黃色「待確認」、深綠「已預約」、灰色「時間重疊」（被從別的時間開始的預約佔到）；「恢復當天店家設定的時段」只恢復被關閉的時段，不會移除特殊時段。
- 時段功能「一鍵生成空白時段」（店家 2027-01-01）：把還能預約的開始時間整理成可複製的文字，格式依店家圖片（`1/5｜10:00 11:30 19:30`，週日起算、每週空一行），前後附標題、服務項目與提醒。預設從今天到目前開放的最後一天；沒有空檔的日期不列，勾選後才列出有備註的日期（備註平常只在後台看得到）。規則在 `assets/open-slots-text.js`，可選時間要和 `booking-core.js` 一致。
- 店家手動封鎖寫入 `settings/availability_YYYY-MM-DD.blockedTimes`；解除店家封鎖不得刪除顧客 booking lock。
- 編輯預約彈窗底部不得使用深色整塊背景；只保留右下角的「取消／儲存修改」按鈕，取消文字使用紅色。
- 「儲存網站設定」寫入 `settings/general` 後，必須用 Firestore server read-back 驗證主要欄位完全一致；只有驗證成功才能顯示已儲存。
- 服務管理必須可對「服務分類（母項目）／分類內區塊／區塊內服務項目（次項目）」逐層上移、下移；排序直接儲存在 `services/catalog-main.categories` 陣列順序，並同步決定前端服務選單、服務頁置頂切換標籤、價目表分類／內容與預約服務選項順序。

## 首頁（單頁式，2026-12-08 起）

- 首頁 `index.html` 整頁直接採用店家的 artifact「77waxing 沉浸式預覽」（claude.ai/artifact/QdUHR8LAFQBeU9C2qkweWc）原始 HTML／CSS／JS，版面、文案、服務介紹與 77 小幫手內容都以該稿為準；之後店家更新 artifact 時，以新版整頁替換，但價目要保留讀後台資料的做法（`assets/home-prices.js`，稿中的 `const P` 不要放回來）。
- 圖片放在 `assets/home/`（與 artifact 同檔名），HTML／CSS 內以 `/assets/home/` 絕對路徑引用。
- 稿中兩個預留位置已接上：「客人怎麼說」`#google-reviews` 使用店家專屬 Featurable Google 評論元件（`assets/home-reviews.js`，掛載點 `[data-home-recommend-slot]`）；「服務 Q&A」`#ig-videos` 使用 16 支 @77waxing Instagram Reel（`assets/home-qa-videos.js`，可左右滑動；店家 2026-12-31 要像嵌在頁面裡，所以不再用 IG 播放器，影片與 3:4 封面放在 `assets/home/qa/<代碼>.mp4／.jpg`，點封面原地播放。IG 換影片或加新影片時，要一併放入兩個檔案並更新清單）。
- 2026-12-09 店家指示：首頁所有「LINE 預約」改成「預約」（連到網站預約頁 `/booking/`），另加「LINE 聯絡」按鈕（官方帳號 `https://line.me/R/ti/p/@517qsogs`）；頁首、選單、主視覺、「準備好了嗎？」區都有兩個按鈕（手機頁首只放「預約」，LINE 聯絡在選單裡）。之後店家更新 artifact 整頁替換時要保留這個改動。
- 與稿不同之處只有：正式網站標題、favicon、Google 網站驗證、舊網址轉址腳本、上述兩個掛載點及其樣式。
- 舊網址 `/about/`、`/first-visit/` → `#about`；`/space/` → `#space`；`/beginner/` → `#notice`；`/menu/` → `#services`；`/courses/` → `#cat-course`。`/services/*/` → `/services/?c=…`；`/booking/` 線上預約頁維持原狀。

## 首頁動畫

- 首次進入首頁且本 session 尚未播放動畫時，第一個可見畫面必須直接是深色動畫層；不得先閃出首頁內容再切換到動畫。Intro bootstrap 必須在首頁內容 render 前啟動。
- 深色背景中央顯示 `77waxing`；字體使用 Georgia。
- `77` 為 `#C5A070`，`waxing` 在深色背景為 `#F9F6F0`。
- 左到右掃亮約 4.28 秒；`g` 下伸筆畫不可被裁切。
- 桌機與手機字標／掃光維持收斂尺寸，白色斜線不可明顯超出字標範圍。
- 掃亮完成後背景才漸亮成首頁；每個 browser session 播放一次，保留略過與 reduced-motion。

## 目前仍必要的保護／同步層

- `admin-critical-preserve.js`：時間區間與永久刪除最後保護。
- `admin-time-range.js`：預約時間區間顯示；起訖時間計算在 `booking-range.js`。
- `admin-calendar-fit.js`、`admin-calendar-fit.css`：預約行事曆週、月滿版，字級依視窗與預約數自動調整，不藏預約。
- `admin-record-actions.js`：預約／顧客刪除操作。
- `admin-functions.js`：顧客快速資料與時段功能資料操作。
- `admin-slot-calendar.js`：時段功能日期彈窗。
- `booking-slot-status.js`：店家關閉／恢復時段時，預約頁即時隱藏或顯示。
- `nav-service-catalog-sync.js`：預約頁服務選單同步 catalog。

## 修改規則

- 會員中心必須在點擊後立即開啟並顯示會員資料讀取狀態；讀取期間可關閉，關閉後不得因遲到的回應自行重新開啟。
- 開啟已儲存顧客紀錄時，資料讀取完成前顯示載入提示，不呈現可編輯的空白資料表；完成後才顯示唯讀紀錄。
- 上傳檔案轉入顧客資料表後，等待設定及辨識時須持續顯示處理狀態；完成或失敗後停止進度提示。

1. 不新增第二套 renderer 或第二套同功能資料來源。
2. 不用 DOM 位置硬改側欄文字；功能名稱由正式來源直接產生。
3. 不恢復已移除的 demo、legacy、preview、Next.js/server 相容程式。
4. 每次更新後至少檢查 JavaScript syntax、靜態資產引用與 GitHub Pages deploy。
5. 新增不可回歸需求時，更新本檔，只寫「目前狀態」，不堆疊舊版本歷史。
6. 發布方式（店家 2026-12-08 指示）：修改完成並通過檢查後，直接合併進 `main` 讓正式網站（GitHub Pages）更新，不需等店家手動合併。

## 介面用語

- 四個平台與通知信的預約款項名稱統一使用「定金」。

- 顧客與店家操作介面使用自然的台灣用語；避免呈現發布說明、實作細節、內部服務名稱與錯誤代碼。
- 服務出錯時提供可採取的下一步，技術診斷留在維護紀錄，不直接顯示給顧客。
- 文字檢查只針對系統撰寫的介面內容，不改寫顧客輸入、檔案名稱、OCR 原文、本人簽名、同意條款或既有紀錄。
- 台灣用語檢查與四平台錯誤顯示測試納入 Production static check。


## 2026-10-26 四平台檢查與顧客工具

- 預約建立須在同一筆交易重新讀取當下營業設定、人工封鎖及時段鎖；所有讀取在寫入前。時間使用台北日期與半開區間，90 分鐘預約佔三個半小時時段。切換日期與會員時必須忽略舊回應。
- 後台修改、確認、取消及刪除預約，先在交易內核對最新預約與鎖的擁有者。服務編輯從正式目錄載入，不得將較長服務塞進不足的鎖定時間。
- 顧客資料與預約管理中的姓名詳細視窗共用店家備註。`customers/profile_<SHA256(customerRecordKey)>` 為管理員專用顧客主檔，`kind=customer_profile`；`storeNoteHistory` 以隨機修訂編號保存修改前後、編輯者及伺服器時間。不得覆寫既有紙本資料表，也不得將備註顯示在會員頁面。其他管理員已修改時，需先重新讀取，不可靜默覆蓋。
- 紙本資料表清單只訂閱 `kind=waxing_customer_record`；新主檔不可增加預約次數。手機比對沿用 `normalizeRecordPhone`，統一台灣國碼與本地格式。
- 客群分析依既有預約日期與已儲存紙本資料計算。期間統計排除已取消及未來預約；未來預約另列。首次／多次預約依截至今日的有效歷史筆數，不可稱作實際到店或推算營收。未填生日、性別等資料獨立呈現。
- 對外服務文字統一為「鬆筋」。舊服務名稱仍能對應注意事項；歷史資料顯示轉換，不批次改寫顧客內容。
- 商店三個結帳入口共用同一表單送出鎖；庫存調整、促銷變動或購物車變動後需核對再送出。接單時在交易內驗證當前商品、規格及促銷，保留有效折扣與零元贈品；價格或活動不符時不可靜默加價。
- 登出或切換帳號必須立即清除私人畫面、視窗與訂閱；較慢回傳的會員、管理員權限或圖片結果不得套用到新帳號／商品。
- Apps Script 正式服務使用店家寄件帳戶；第 45 版標記 `2026-10-26-platform-bugs`，注意事項版本 `20261026-care1`。更新同一部署網址，勿改用個人帳戶重新發布。寄信採收件對象分別防重送，已付定金不得顯示免付定金，商店通知使用 77 Select。
- 網站自有共用模組與入口使用同一載入版本 `20261026-audit1`，避免不同網址版本重複掛載同一模組。
- 新增檢查：`static-integrity.cjs`、`public-bug-regression.cjs`、`admin-bug-regression.cjs`、`admin-auth-regression.cjs`、`backend-bug-regression.cjs`、`notify-auth-regression.cjs`、`shop-bug-regression.cjs`、`customer-insights-notes.cjs`、`customer-insights-browser.cjs`。商店檢查可用 `--unit-only` 執行純資料測試；完整測試另含獨立瀏覽器，不使用真實訂單。

## 2027-01-02 顧客自填匯款後五碼

- LINE 定金通知最後一則是「我已匯款，填後五碼」按鈕，打開 `/deposit/paid/?b=預約&k=簽章`，不用登入。簽章密鑰是指令碼屬性 `DEPOSIT_REPORT_SECRET`（第一次使用時自動產生，換掉會讓已傳出的按鈕失效）。
- 填完寫入 `transferLast5` 與 `transferReportedAtMs`，並用附「已收到定金／取消預約」按鈕的卡片通知店家。有 `transferReportedAtMs` 的預約逾期不自動取消，等店家核對；店家自己在後台填後五碼不算。
- 測試：`line-webhook-regression.cjs`、`deposit-report-browser.cjs`。

## 77select 商店（已獨立）

- 77select 商店前台、商店後台、肌膚小測驗與前台產生工具都已搬到 `5j1u35k6/77select` repo（網址 `https://77select.win/`），規則寫在那邊的 `PROJECT_STATE.md`。本 repo 的 `shop/` 只剩三個轉址頁（首頁、後台、隱私說明）。
- 兩個平台仍共用的後端（改動時兩邊都要考慮）：Firebase 專案 `waxing-86909`（`firebase/firestore.rules` 的 `shop*` 規則、`admins` 名單、會員帳號）、Apps Script 訂單通知信（`handleShopOrderPost_`）、LINE 登入回呼頁 `line-auth/` 與 Cloudflare `line-auth-proxy`。
- 77waxing 的「產品訂購」連結直接連到 77select 網址。
