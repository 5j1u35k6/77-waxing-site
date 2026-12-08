# 77waxing｜目前正式基準

> 修改前先閱讀本檔。這裡只記錄「現在仍有效」的產品規則，不保存舊版實作歷史。

## 架構

- 正式站為 GitHub Pages 靜態前台：`/`、`/about/`、`/first-visit/`、`/beginner/`、`/booking/`、`/admin/`。
- 正式資產使用穩定名稱，不再以 `v1/v2/v3/v4` 表示目前版本；核心入口為 `nav.js`、`booking-core.js`、`admin-core.js`、`admin-firebase.js`、`admin-dashboard.js`、`catalog.css`、`footer.css`、`beginner.css`。
- Firebase Authentication + Cloud Firestore 是正式資料層。
- 公開前台匿名 Firebase Auth 固定使用獨立命名 app `77waxing-public`；不得與管理後台 `[DEFAULT]` 的管理員登入共用 Auth persistence，避免公開頁面匿名登入覆蓋後台 session。
- 管理後台讀寫 `services/catalog-main` 時只能使用 `[DEFAULT]` 的非匿名管理員 Auth；admin context 不得自動執行匿名登入。
- Google Apps Script `apps-script/Code.gs` 負責預約 Email。
- 服務／價目唯一公開 renderer 為 `assets/catalog-dynamic.js`；資料來源為 `services/catalog-main`，並使用瀏覽器快取後再背景同步 Firestore。

## Email

- 新預約建立後必須以實際 `bookingId` 立即觸發 Email dispatch；若 Email module 尚未完成 Firebase 初始化要先排隊，並使用 `keepalive` 加一次延遲重送。Apps Script 端以 bookingId + status 去重，因此重送不得造成重複信。
- 寄件顯示名稱為 `77waxing`，店家信箱為 `77waxing.mail@gmail.com`。
- 信件 footer 必須在 Gmail 正文內顯示，不使用 CID/inlineImages 附件 MIME。
- 正式 footer 使用公開 HTTPS 圖片 `assets/email-footer-77waxing-v25.jpg`，整張可點擊回官方網站。

## 預約前台

- 最早可約日期為台北時區的「明天」；今天與過去日期不可選。
- 每 30 分鐘一格；網站設定最早時間可從 `08:00` 開始。
- `held` 顯示黃色且不可點；已確認預約與店家手動封鎖顯示灰色且不可點，時段格不顯示狀態說明文字。
- 服務時間依 catalog 個別項目設定，結束時間依實際 duration 計算；整理緩衝仍納入時段鎖定。
- 顧客選好的時段若之後被占用／封鎖，下一步或送出前必須要求重選。
- 服務頁與價目頁不得先顯示舊資料再覆蓋；首次無快取時只顯示中性載入狀態。
- 預約聯絡資料的手機欄位使用「英文國名 + 國際冠碼」選單（A→Z，預設 Taiwan +886）與本地號碼同框顯示；依國家嚴格限制允許位數，Taiwan 必須 10 碼、Japan 必須 11 碼。Firestore 保留本地號碼並另外儲存國家、冠碼與完整國際格式。
- 預約送出優先寫入國家、冠碼與完整國際格式；若線上 Firestore rules 尚未同步而回傳 `permission-denied`，前端必須自動改用舊 schema 重試並把國際手機資訊附記到 note，不能讓整筆預約失敗。

## 管理後台

- 側欄固定：`總覽 → 預約管理 → 預約行事曆 → 顧客資料 → 服務功能 → 時段功能 → 價格功能 → 網站設定`。
- 預約時間必須顯示「開始–服務結束」，例如 `11:00–12:30`。
- 每筆預約必須保留永久「刪除」；永久刪除同步刪除該 booking 的 availability locks。取消與永久刪除是不同操作。
- 預約管理的顧客姓名可點擊，顯示：姓名／電話／性別、Email／LINE ID、過去預約紀錄。
- 客別只顯示 `新` 或 `舊`。
- 「預約概況 > 待確認」只計算 `pending_confirmation`；「營運總覽 > 待處理」包含待確認與待付款。
- 總覽不顯示版型／資料狀態等系統說明文案；保留指標與圖表本身，空資料直接以 0 或空圖表呈現。
- 時段功能只顯示單一自訂日期按鈕；點擊後開小型月曆，選日後關閉。今天與過去日期不可選。
- 店家手動封鎖寫入 `settings/availability_YYYY-MM-DD.blockedTimes`；解除店家封鎖不得刪除顧客 booking lock。
- 編輯預約彈窗底部不得使用深色整塊背景；只保留右下角的「取消／儲存修改」按鈕，取消文字使用紅色。
- 「儲存網站設定」寫入 `settings/general` 後，必須用 Firestore server read-back 驗證主要欄位完全一致；只有驗證成功才能顯示已儲存。
- 服務管理必須可對「服務分類（母項目）／分類內區塊／區塊內服務項目（次項目）」逐層上移、下移；排序直接儲存在 `services/catalog-main.categories` 陣列順序，並同步決定前端服務選單、服務頁置頂切換標籤、價目表分類／內容與預約服務選項順序。

## 首頁（單頁式，2026-12-08 起）

- 首頁 `/` 為單頁式網站，版面與文案以使用者提供的「77waxing 沉浸式預覽」設計稿為準；檔案為 `index.html`、`assets/site.css`、`assets/site.js`。所有可見文案依設計稿原文，不自行改寫或新增。
- 章節順序：Hero → `01 認識 77`（#cat-know：品牌故事、500+／200+、關於環境、Google 評論截圖、客人怎麼說）→ `02 服務與價目`（#cat-svc：#services 服務項目、#menu 服務價目）→ `03 預約與交通`（#cat-book：#notes 預約須知、#qa 服務 Q&A、#access 如何前往、準備好了嗎）→ 教學課程（#cat-course）→ footer。
- 頂部選單：`認識77 → 服務價目 → 預約交通 → 教學課程 → 77select`，右側 `LINE 預約`（@517qsogs）；手機與平板改為全螢幕選單，各項顯示副標。預約入口全部使用 LINE。
- 「客人怎麼說」使用店家專屬 Featurable Google 評論元件（`assets/home-reviews.js`，掛載點 `[data-home-recommend-slot]`）；不放示範評論或其他商家評論。
- 「服務 Q&A」使用 16 支 @77waxing Instagram Reel（`assets/home-qa-videos.js`，順序同店家提供），橫向滑動；iframe 預設 `pointer-events:none` 並裁切成 9:16，點播放鈕後才可操作該支影片，並提供「在 Instagram 開啟」。
- 服務項目卡片、「了解更多」彈窗與服務價目分頁，都由唯一 renderer `assets/catalog-dynamic.js` 依 `services/catalog-main` 產生（`syncHomeCards`／`syncHomePrices`／`openHomeService`）；女性／男士卡片保留粵語介紹。
- 「關於環境」7 張照片、Google 評論截圖 4 張、課程橫幅放在 `assets/home/`：`t-door.jpg`、`t-sofa.jpg`、`t-sink.jpg`、`t-shower.jpg`、`t-wax.jpg`、`t-skin.jpg`、`t-speaker.jpg`、`rv-1.jpg`～`rv-4.jpg`、`course-hero.jpg`。缺圖時環境導覽顯示編號底圖、評論截圖區隱藏、課程區使用深色底。
- 「77 小幫手」常見問題答案只取自預約須知／熱蠟小提醒／如何前往的既有文字。
- 響應式：mobile first，斷點 600px（平板）與 900px（桌機）；任何寬度不得出現水平捲動。手機底部固定 `LINE 預約` 按鈕，在 Hero 範圍內隱藏。
- 舊網址 `/about/`、`/first-visit/`、`/space/` → `#cat-know`；`/beginner/` → `#cat-book`；`/menu/` → `#menu`；`/courses/` → `#cat-course`（`index.html` 處理 `?p=`，`assets/pages.js` 在服務頁內點回這些網址時整頁導向首頁）。`/services/*/` 服務頁與 `/booking/` 線上預約頁維持原狀。

## 首頁動畫

- 首次進入首頁且本 session 尚未播放動畫時，第一個可見畫面必須直接是深色動畫層；不得先閃出首頁內容再切換到動畫。Intro bootstrap 必須在首頁內容 render 前啟動。
- 深色背景中央顯示 `77waxing`；字體使用 Georgia。
- `77` 為 `#C5A070`，`waxing` 在深色背景為 `#F9F6F0`。
- 左到右掃亮約 4.28 秒；`g` 下伸筆畫不可被裁切。
- 桌機與手機字標／掃光維持收斂尺寸，白色斜線不可明顯超出字標範圍。
- 掃亮完成後背景才漸亮成首頁；每個 browser session 播放一次，保留略過與 reduced-motion。

## 目前仍必要的保護／同步層

- `admin-critical-preserve.js`：時間區間與永久刪除最後保護。
- `admin-time-range.js`：預約時間區間顯示。
- `admin-record-actions.js`：預約／顧客刪除操作。
- `admin-functions.js`：顧客快速資料與時段功能資料操作。
- `admin-slot-calendar.js`：時段功能日期彈窗。
- `booking-slot-status.js`：前端黃色／灰色時段狀態同步。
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
- 新增檢查：`static-integrity.cjs`、`public-bug-regression.cjs`、`admin-bug-regression.cjs`、`admin-auth-regression.cjs`、`backend-bug-regression.cjs`、`email-auth-regression.cjs`、`shop-bug-regression.cjs`、`customer-insights-notes.cjs`、`customer-insights-browser.cjs`。商店檢查可用 `--unit-only` 執行純資料測試；完整測試另含獨立瀏覽器，不使用真實訂單。
