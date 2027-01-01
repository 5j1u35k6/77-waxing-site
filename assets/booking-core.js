import { signInAnonymously } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { collection, doc, documentId, getDocFromServer, getDocsFromServer, onSnapshot, query, runTransaction, serverTimestamp, where } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { firebaseConfigured } from "./firebase-config.js?v=20261026-audit1";
import { getPublicFirebase } from "./public-firebase.js?v=20261026-audit1";
import { loadCatalog, normalizeDurationMinutes, publicCatalog } from "./service-catalog-store.js?v=20261209-dur0b";
import { beforeCareMarkup, showServiceCare } from './service-care-ui.js?v=20261231-care3';
import { bookingWindowText, lastBookableDate } from "./booking-window.js?v=20261231-monthly";
import { extraTimesOf, lockOverlaps, nearbyLockTimes } from "./slot-overlap.js?v=20261231-start";
import { DEPOSIT_RULES } from "./deposit-rules.js?v=20261222-late";
import { PREGNANCY_MAX_WEEKS, PREGNANCY_TEXT, bookingExtraFields, bookingExtrasNote, bookingHealthNote, inPeriodRisk, isFemalePrivateItem, shiftDate, PERIOD_RISK_DAYS, validPregnancyWeeks } from "./booking-extras.js?v=20261222-1";
import { bindIntake, fitBookingNote, intakeKinds, intakeMarkup, intakeNote, maskOffer } from "./booking-intake.js?v=20270101-intake";
import { showPeriodGuide, showPeriodWarning } from "./period-care-ui.js?v=20261222-1";

const B = "";
const TIMES = [];
for (let minutes = 480; minutes <= 1200; minutes += 30) TIMES.push(`${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`);

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
const pad = (value) => String(value).padStart(2, "0");
const parseDate = (value) => { const [year, month, day] = value.split("-").map(Number); return new Date(Date.UTC(year, month - 1, day)); };
const formatDate = (date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
const addDays = (value, amount) => { const date = parseDate(value); date.setUTCDate(date.getUTCDate() + amount); return formatDate(date); };
const monthStart = (value) => `${value.slice(0, 7)}-01`;
const moveMonth = (value, amount) => { const date = parseDate(monthStart(value)); date.setUTCMonth(date.getUTCMonth() + amount); return formatDate(date); };
const monthLabel = (value) => { const date = parseDate(value); return `${date.getUTCFullYear()} 年 ${date.getUTCMonth() + 1} 月`; };
const shortDate = (value) => { const date = parseDate(value); return { weekday: `週${"日一二三四五六"[date.getUTCDay()]}`, label: `${date.getUTCMonth() + 1}/${date.getUTCDate()}` }; };
const calendarCells = (value) => {
  const first = parseDate(monthStart(value));
  const start = first.getUTCDay();
  const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1));
  const count = Math.round((next.getTime() - first.getTime()) / 86_400_000);
  const cells = Array(start).fill(null);
  for (let day = 1; day <= count; day += 1) cells.push(`${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-${pad(day)}`);
  while (cells.length % 7) cells.push(null);
  return cells;
};
const taipeiToday = () => {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
};
const addMinutesToTime = (time, minutesToAdd) => { const [hours, minutes] = time.split(":").map(Number); const total = hours * 60 + minutes + minutesToAdd; return `${pad(Math.floor(total / 60) % 24)}:${pad(total % 60)}`; };
const blockTimes = (time, blockMinutes) => { const [hours, minutes] = time.split(":").map(Number); const start = hours * 60 + minutes; return Array.from({ length: blockMinutes / 30 }, (_, index) => { const point = start + index * 30; return `${pad(Math.floor(point / 60) % 24)}:${pad(point % 60)}`; }); };
const lockId = (date, time) => `${date}_${time.replace(":", "")}`;
// A booking occupies [start, end): a 90 minute booking starting at 18:30
// locks 18:30, 19:00 and 19:30, but never the 20:00 slot.
const blockMinutesFor = (durationMinutes) => Math.max(30, Math.ceil(Number(durationMinutes || 90) / 30) * 30);
// 一筆預約最多 12 小時（Firestore rules 同樣限制 720 分鐘）；店家 2026-12-09 指示不另外設上限。
const MAX_BOOKING_MINUTES = 720;
// 當天預約：開始時間至少要在現在的 30 分鐘後，更早的時段反灰不能選（店家 2026-12-09）。
const SAME_DAY_LEAD_MINUTES = 30;
const taipeiNowMinutes = () => {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Taipei", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return Number(values.hour) * 60 + Number(values.minute);
};
const timeMinutes = (time) => { const [hours, minutes] = String(time).split(":").map(Number); return hours * 60 + minutes; };
const sameDayTooSoon = (date, time) => date === taipeiToday() && timeMinutes(time) < taipeiNowMinutes() + SAME_DAY_LEAD_MINUTES;


const PHONE_COUNTRIES = [
  { name: "Australia", dial: "+61", lengths: [10], trunk: "0" },
  { name: "Austria", dial: "+43", lengths: [10, 11], trunk: "0" },
  { name: "Bangladesh", dial: "+880", lengths: [11], trunk: "0" },
  { name: "Belgium", dial: "+32", lengths: [10], trunk: "0" },
  { name: "Brazil", dial: "+55", lengths: [11], trunk: "" },
  { name: "Cambodia", dial: "+855", lengths: [9, 10], trunk: "0" },
  { name: "Canada", dial: "+1", lengths: [10], trunk: "" },
  { name: "China", dial: "+86", lengths: [11], trunk: "" },
  { name: "Denmark", dial: "+45", lengths: [8], trunk: "" },
  { name: "Finland", dial: "+358", lengths: [10], trunk: "0" },
  { name: "France", dial: "+33", lengths: [10], trunk: "0" },
  { name: "Germany", dial: "+49", lengths: [10, 11], trunk: "0" },
  { name: "Hong Kong", dial: "+852", lengths: [8], trunk: "" },
  { name: "India", dial: "+91", lengths: [10], trunk: "" },
  { name: "Indonesia", dial: "+62", lengths: [10, 11, 12, 13], trunk: "0" },
  { name: "Ireland", dial: "+353", lengths: [10], trunk: "0" },
  { name: "Italy", dial: "+39", lengths: [10], trunk: "" },
  { name: "Japan", dial: "+81", lengths: [11], trunk: "0" },
  { name: "Macau", dial: "+853", lengths: [8], trunk: "" },
  { name: "Malaysia", dial: "+60", lengths: [10, 11], trunk: "0" },
  { name: "Mexico", dial: "+52", lengths: [10], trunk: "" },
  { name: "Myanmar", dial: "+95", lengths: [9, 10], trunk: "0" },
  { name: "Netherlands", dial: "+31", lengths: [10], trunk: "0" },
  { name: "New Zealand", dial: "+64", lengths: [9, 10], trunk: "0" },
  { name: "Norway", dial: "+47", lengths: [8], trunk: "" },
  { name: "Philippines", dial: "+63", lengths: [11], trunk: "0" },
  { name: "Poland", dial: "+48", lengths: [9], trunk: "" },
  { name: "Portugal", dial: "+351", lengths: [9], trunk: "" },
  { name: "Qatar", dial: "+974", lengths: [8], trunk: "" },
  { name: "Saudi Arabia", dial: "+966", lengths: [10], trunk: "0" },
  { name: "Singapore", dial: "+65", lengths: [8], trunk: "" },
  { name: "South Africa", dial: "+27", lengths: [10], trunk: "0" },
  { name: "South Korea", dial: "+82", lengths: [10, 11], trunk: "0" },
  { name: "Spain", dial: "+34", lengths: [9], trunk: "" },
  { name: "Sweden", dial: "+46", lengths: [10], trunk: "0" },
  { name: "Switzerland", dial: "+41", lengths: [10], trunk: "0" },
  { name: "Taiwan", dial: "+886", lengths: [10], trunk: "0" },
  { name: "Thailand", dial: "+66", lengths: [10], trunk: "0" },
  { name: "United Arab Emirates", dial: "+971", lengths: [10], trunk: "0" },
  { name: "United Kingdom", dial: "+44", lengths: [11], trunk: "0" },
  { name: "United States", dial: "+1", lengths: [10], trunk: "" },
  { name: "Vietnam", dial: "+84", lengths: [10], trunk: "0" },
].sort((a, b) => a.name.localeCompare(b.name, "en"));

const phoneCountryOptions = () => PHONE_COUNTRIES.map((country) => `<option value="${esc(country.name)}" ${country.name === "Taiwan" ? "selected" : ""}>${esc(country.name)} (${esc(country.dial)})</option>`).join("");
const phoneCountryFor = (name) => PHONE_COUNTRIES.find((country) => country.name === name) || PHONE_COUNTRIES.find((country) => country.name === "Taiwan");
const phoneRuleText = (country) => `${country.name} (${country.dial})｜手機號碼需 ${country.lengths.join(" 或 ")} 碼`;
const phoneState = (root) => {
  const select = root.querySelector('[name="phoneCountry"]');
  const input = root.querySelector('[name="phone"]');
  const country = phoneCountryFor(select?.value || "Taiwan");
  const local = String(input?.value || "").replace(/\D/g, "");
  const valid = country.lengths.includes(local.length);
  let national = local;
  if (country.trunk && national.startsWith(country.trunk)) national = national.slice(country.trunk.length);
  const international = `${country.dial}${national}`;
  return { country, local, valid, international };
};

let app = null;
let auth = null;
let db = null;
if (firebaseConfigured) {
  ({ app, auth, db } = getPublicFirebase());
}

async function ensureSignedIn() {
  if (!auth) throw new Error("FIREBASE_NOT_READY");
  if (typeof auth.authStateReady === "function") await auth.authStateReady();
  if (auth.currentUser) return auth.currentUser;
  if (!window.__77_PUBLIC_ANON_AUTH_PROMISE__) {
    window.__77_PUBLIC_ANON_AUTH_PROMISE__ = signInAnonymously(auth)
      .then((credential) => credential.user)
      .finally(() => { window.__77_PUBLIC_ANON_AUTH_PROMISE__ = null; });
  }
  return window.__77_PUBLIC_ANON_AUTH_PROMISE__;
}

// 上次的服務清單存在手機裡，下次打開預約頁先直接顯示，背景再跟資料庫同步（店家 2026-12-09 反映載入太久）。
const CATALOG_CACHE_KEY = "77waxing-booking-catalog-v1";
function readCachedCatalog() {
  try {
    const value = JSON.parse(localStorage.getItem(CATALOG_CACHE_KEY) || "null");
    return Array.isArray(value) && value.length ? value : null;
  } catch { return null; }
}
async function fetchCatalogSource() {
  const source = publicCatalog(await loadCatalog());
  try { localStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify(source)); } catch {}
  return source;
}

// 「全腿 / 半腿」這種項目拆成兩個只能擇一的選項；分開建立的「全腿」「半腿」也互斥（店家 2026-12-09）。
const FULL_HALF_PATTERN = /^全\s*(.+?)\s*\/\s*半\s*\1$/;
function splitFullHalf(catalog) {
  return catalog.map((category) => ({
    ...category,
    groups: category.groups.map((group) => group.kind === "addon" ? group : ({
      ...group,
      items: group.items.flatMap((entry) => {
        const match = String(entry.name || "").match(FULL_HALF_PATTERN);
        if (!match) {
          const single = String(entry.name || "").match(/^[全半]\s*(\S.*)$/);
          return [single ? { ...entry, exclusiveGroup: `${category.key}:${single[1]}` } : entry];
        }
        const prices = String(entry.priceLabel || "").split("/").map((part) => part.trim());
        const price = (index) => prices.length === 2 ? (index === 1 && !prices[1].startsWith("$") && prices[0].startsWith("$") ? `$${prices[1]}` : prices[index]) : entry.priceLabel;
        const exclusiveGroup = `${category.key}:${match[1]}`;
        return [
          { ...entry, id: `${entry.id}--full`, name: `全${match[1]}`, priceLabel: price(0), sourceName: entry.name, exclusiveGroup },
          { ...entry, id: `${entry.id}--half`, name: `半${match[1]}`, priceLabel: price(1), sourceName: entry.name, exclusiveGroup },
        ];
      }),
    })),
  }));
}

async function dynamicCatalog({ onFresh } = {}) {
  const cached = readCachedCatalog();
  const fresh = fetchCatalogSource();
  if (cached) {
    fresh.then((source) => { if (JSON.stringify(source) !== JSON.stringify(cached)) onFresh?.(buildCatalog(source)); }).catch((error) => console.error(error));
    return buildCatalog(cached);
  }
  return buildCatalog(await fresh);
}

function buildCatalog(source) {
  const catalog = source.map((category) => ({
    ...category,
    groups: category.groups.map((group) => ({
      ...group,
      items: group.items.map((entry) => ({
        ...entry,
        durationMinutes: normalizeDurationMinutes(entry.durationMinutes),
        durationLabel: entry.durationLabel || `約 ${normalizeDurationMinutes(entry.durationMinutes)} 分鐘`,
        blockMinutes: blockMinutesFor(normalizeDurationMinutes(entry.durationMinutes)),
      })),
    })),
  }));
  window.__77_SERVICE_CATALOG__ = catalog;
  window.dispatchEvent(new CustomEvent("77waxing:catalog-ready", { detail: catalog }));
  return catalog;
}

// 時段鎖只記同一天，特殊時段的施作不能跨過午夜。
const endsSameDay = (time, blockMinutes) => timeMinutes(time) + blockMinutes <= 24 * 60;

const closedTimesOf = (value) => new Set(Array.isArray(value?.blockedTimes) ? value.blockedTimes.map(String) : []);

function groupLocks(snapshot) {
  const locksByDate = new Map();
  snapshot.forEach((snapshotDoc) => {
    const value = snapshotDoc.data();
    const date = String(value.date || "");
    const time = String(value.time || "").slice(0, 5);
    if (!date || !/^\d{2}:\d{2}$/.test(time)) return;
    const day = locksByDate.get(date) || new Set();
    day.add(time);
    locksByDate.set(date, day);
  });
  return locksByDate;
}

async function loadLocks(anchorDate) {
  // 畫面只列出選好的那一天，所以只讀那一天；整個月的狀態由 watchMonth 負責。
  await ensureSignedIn();
  const today = taipeiToday();
  const date = anchorDate < today ? today : anchorDate;
  const [snapshot, daySnapshot] = await Promise.all([
    getDocsFromServer(query(collection(db, "availabilityLocks"), where("date", "==", date))),
    getDocFromServer(doc(db, "settings", `availability_${date}`)),
  ]);
  const daySettings = daySnapshot.exists() ? daySnapshot.data() : {};
  return { windowDates: [date], locksByDate: groupLocks(snapshot), extrasByDate: new Map([[date, extraTimesOf(daySettings)]]), closedByDate: new Map([[date, closedTimesOf(daySettings)]]) };
}

// 和任何一筆預約（待確認或已確認）重疊就不能選。
function overlapsBooking(locksByDate, date, time, blockMinutes) {
  const needed = blockTimes(time, blockMinutes);
  return [...(locksByDate.get(date) || [])].some((lockTime) => needed.some((neededTime) => lockOverlaps(lockTime, neededTime)));
}

// 某一天還沒過、也沒和其他預約重疊的開始時間（不含店家關閉的判斷）。時段列表和月曆反灰共用這一份。
function freeStarts(date, locksByDate, extras, blockMinutes) {
  const earliest = date === taipeiToday() ? taipeiNowMinutes() + SAME_DAY_LEAD_MINUTES : 0;
  return [...new Set([...TIMES, ...extras])].sort().filter((time) => timeMinutes(time) >= earliest && !overlapsBooking(locksByDate, date, time, blockMinutes));
}

function bookingMarkup(catalog) {
  if (!catalog.length) return `<div class="notice"><b>目前沒有開放中的服務</b><p>請稍後再回來檢視，或直接聯絡 77waxing。</p></div>`;
  return `<div class="steps"><span class="on">1 服務</span><span>2 日期時段</span><span>3 資料</span><span>4 確認</span></div>
    <section class="step on" data-step="1"><h2>選擇服務項目</h2><p class="muted booking-multi-hint">可以選多個項目（不同分類也可以），施作時間會自動加總；再點一次即可取消。</p><p class="muted booking-prefill-note" data-booking-prefill-note hidden></p><div class="booking-service-picker"><aside class="booking-service-categories" aria-label="服務分類">${catalog.map((category, index) => `<button type="button" data-booking-category="${esc(category.key)}" class="${index === 0 ? "on" : ""}">${esc(category.name)}</button>`).join("")}</aside><div class="booking-service-items" data-booking-items></div></div><section class="booking-addon-panel" data-booking-addon-step hidden></section><div class="booking-service-note muted" data-booking-service-note></div><p class="booking-duration-total" data-booking-duration hidden></p><div class="actions"><button class="btn dark" type="button" data-next disabled>下一步</button></div></section>
    <section class="step" data-step="2"><h2>選擇日期與時段</h2><p class="muted">先在月曆上選日期，下方會列出那一天所有可預約的時段。</p><p class="muted" data-booking-window></p><div class="flight-calendar"><div class="calbar"><button type="button" data-month-prev>←</button><b data-month-label></b><button type="button" data-month-next>→</button></div><div class="calweek">${"日一二三四五六".split("").map((weekday) => `<span>${weekday}</span>`).join("")}</div><div class="calgrid" data-calgrid></div></div><div class="slotlegend"><span><i class="free"></i>可選</span><span><i class="pick"></i>你的選擇</span></div><div class="booking-sync" data-booking-sync>正在確認可預約時段…</div><div class="dayrail" data-dayrail></div><div class="actions"><button class="btn" type="button" data-prev>上一步</button><button class="btn dark" type="button" data-next>下一步</button></div></section>
    <section class="step" data-step="3"><h2>留下聯絡方式</h2><p class="muted">不用建立會員帳號，填寫資料後即可送出預約需求。</p><div class="fields booking-contact-fields"><label class="booking-contact-field booking-field-name">姓名<input name="name" autocomplete="name"></label><label class="booking-contact-field booking-field-gender">生理性別<select name="gender" required><option value="">請選擇</option><option value="female">生理女</option><option value="male">生理男</option></select></label><label class="booking-contact-field booking-field-phone phone-label">手機<div class="phone-composite"><select name="phoneCountry" aria-label="國際冠碼">${phoneCountryOptions()}</select><input name="phone" inputmode="numeric" autocomplete="tel-national" pattern="[0-9]*" aria-describedby="phone-rule"></div><small class="phone-rule" id="phone-rule" data-phone-rule></small></label><label class="booking-contact-field booking-field-birthday">生日<input name="birthday" type="date" autocomplete="bday"><small data-roc-birthday>選擇日期後將以民國年顯示</small></label><label class="booking-contact-field booking-field-line">LINE ID<input name="line"></label><label class="booking-contact-field booking-field-first">第一次來店？<select name="first"><option value="yes">是</option><option value="no">曾經來過</option></select></label></div><section class="booking-health-panel" data-female-health hidden><div class="booking-addon-head"><h3>女生施作前確認</h3><p>施作前需要先了解，只提供 77 施作時參考。</p></div><div class="booking-health-fields"><label>目前是否懷孕<select name="pregnancy"><option value="">請選擇</option>${Object.entries(PREGNANCY_TEXT).map(([value, label]) => `<option value="${value}">${label}</option>`).join("")}</select></label><label data-pregnancy-weeks hidden>目前懷孕週數<input name="pregnancyWeeks" type="number" inputmode="numeric" min="1" max="${PREGNANCY_MAX_WEEKS}" step="1" placeholder="例：12"><small class="booking-health-hint warn" data-weeks-hint hidden></small></label><div class="booking-last-period" data-last-period hidden><label>上次例假日期（來的第一天）<input name="lastPeriod" type="date"></label><label class="booking-no-period"><input name="noPeriod" type="checkbox"> 目前沒有例假（例如停經、哺乳中）</label><small class="booking-health-hint" data-period-hint></small></div></div></section>${intakeMarkup()}<label class="full">備註<textarea name="note" rows="3" maxlength="300"></textarea></label><p><label><input style="width:auto" type="checkbox" name="ok"> 同意 77美學工作室為處理本次預約使用我填寫的聯絡資料，以及除毛、做臉等身體狀況資料。</label></p><div class="actions"><button class="btn" type="button" data-prev>上一步</button><button class="btn dark" type="button" data-next>確認內容</button></div></section>
    <section class="step" data-step="4"><h2>確認預約需求</h2><div class="summary"></div><div class="notice"><b>送出後先保留</b><p>成功送出後，對應時段會先變成「保留中」，等待 77 後台確認。</p></div><div class="notice booking-before-visit" data-before-visit><b>來之前｜把這段時間，留給自己</b><p>這段時間，我們也只留給您。</p><p>如需改期，請於 48 小時前用 LINE 告訴我們。</p></div><div class="notice booking-deposit-rules" data-deposit-rules><b>定金規則</b><ul>${DEPOSIT_RULES.map((rule) => `<li>${esc(rule)}</li>`).join("")}</ul></div><div class="actions"><button class="btn" type="button" data-prev>上一步</button><button class="btn dark" type="button" data-submit>送出預約需求</button></div></section>
    <section class="success"><h2>預約需求已建立</h2><p>預約需求已送出，該時段已暫時保留，等待 77 確認。</p><p class="booking-duration-total" data-success-duration hidden></p><p class="booking-delivery-note">77waxing 確認後會透過 LINE 官方帳號或電話與你聯絡；若想先詢問，也歡迎直接傳 LINE 給我們。</p><div class="btns" style="justify-content:center"><a class="btn dark" href="${B}/services/">看預約須知與交通</a><a class="btn" href="${B}/booking/">回到預約頁面</a></div></section>`;
}

function currentBookingRoot() {
  const path = location.pathname;
  if (!(path === "/booking" || path === "/booking/")) return null;
  return document.querySelector("#booking");
}

// 可多選施作項目（可跨分類）：合併成一個「組合項目」，主項目與加購的時間加總，沿用原本單一項目的預約流程與資料欄位。
function combineItems(items, addons = []) {
  if (!items.length) return null;
  if (items.length === 1 && !addons.length) return items[0];
  const durationMinutes = [...items, ...addons].reduce((total, entry) => total + Number(entry.durationMinutes || 0), 0);
  return {
    id: items.map((entry) => entry.id).join("+"),
    name: items.map((entry) => entry.name).join(" + "),
    durationMinutes,
    durationLabel: `約 ${durationMinutes} 分鐘`,
    blockMinutes: blockMinutesFor(durationMinutes),
    priceLabel: items.map((entry) => entry.priceLabel).filter(Boolean).join(" + "),
    parts: items,
  };
}

// 小部位（小鬍子、小腹線、鬍子、腋下）不能單獨加購；同分類要選了主部位才會出現加購（店家 2026-12-09）。
const SMALL_AREA_PATTERN = /小鬍子|小腹線|鬍子|腋下/;
const isSmallArea = (item) => SMALL_AREA_PATTERN.test(String(item?.name || ""));

function addonItems(category) {
  return category.groups.filter((group) => group.kind === "addon").flatMap((group) => group.items).filter((entry) => entry.enabled !== false);
}

function mainItems(category) {
  return category.groups.filter((group) => group.kind !== "addon").flatMap((group) => group.items);
}

async function mount(root) {
  if (!root || root.dataset.bookingV3Mounted || root.dataset.bookingV3Mounting === "1" || !firebaseConfigured) return;
  root.dataset.bookingV3Mounting = "1";
  let catalog;
  try {
    // 背景拿到較新的服務清單時，還沒選任何項目就重新顯示；已經在選了就不打斷，下次打開再用新的。
    const onFresh = () => {
      if (!root.isConnected || root.dataset.bookingV3Mounted !== "1" || root.querySelector("[data-booking-item].on")) return;
      delete root.dataset.bookingV3Mounted;
      mount(root);
    };
    catalog = splitFullHalf(await dynamicCatalog({ onFresh }));
  } catch (error) {
    console.error(error);
    if (root.isConnected) {
      root.dataset.bookingV3Mounted = "error";
      root.innerHTML = `<div class="notice"><b>服務資料載入失敗</b><p>請稍後再試。</p><button type="button" class="btn" data-booking-retry>重新載入</button></div>`;
      root.querySelector('[data-booking-retry]').onclick = () => {
        delete root.dataset.bookingV3Mounted;
        mount(root);
      };
    }
    return;
  } finally {
    delete root.dataset.bookingV3Mounting;
  }
  if (!root.isConnected) return;
  root.dataset.bookingV3Mounted = "1";
  root.innerHTML = bookingMarkup(catalog);
  if (!catalog.length) return;

  const earliestDate = taipeiToday();
  const search = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.replace(/^#/, ""));
  const requestedCategoryKey = search.get("category") || hash.get("category") || "";
  const requestedItemName = search.get("item") || hash.get("item") || "";

  let step = 1;
  let selectedCategory = catalog.find((category) => category.key === requestedCategoryKey) || catalog[0];
  // picks：已選的主項目 { category, item }，切換分類時保留；addonKeys：已勾選的加購。
  let picks = mainItems(selectedCategory).filter((entry) => entry.name === requestedItemName || entry.sourceName === requestedItemName).slice(0, 1).map((item) => ({ category: selectedCategory, item }));
  const addonKeys = new Set();
  const addonKey = (category, item) => `${category.key}::${item.id}`;
  const pickedCategories = () => catalog.filter((category) => picks.some((pick) => pick.category === category));
  const picksIn = (category) => picks.filter((pick) => pick.category === category).map((pick) => pick.item);
  const canAddOn = (category) => picksIn(category).some((item) => !isSmallArea(item));
  const addonsIn = (category) => canAddOn(category) ? addonItems(category).filter((item) => addonKeys.has(addonKey(category, item))) : [];
  const chosenAddonItems = () => pickedCategories().flatMap(addonsIn);
  const chosenAddons = () => chosenAddonItems().map((item) => item.name);
  const serviceLabel = () => pickedCategories().map((category) => `${category.name}｜${picksIn(category).map((item) => item.name).join(" + ")}`).join("、");
  const recompute = () => { selectedItem = combineItems(picks.map((pick) => pick.item), chosenAddonItems()); };
  let selectedItem = null;
  recompute();
  let anchorDate = earliestDate;
  let selectedDate = earliestDate;
  let selectedTime = "";
  let calendarMonth = monthStart(earliestDate);
  let availability = { windowDates: [], locksByDate: new Map(), extrasByDate: new Map(), closedByDate: new Map() };
  let availabilityRequest = 0;
  const nextButton = root.querySelector('[data-step="1"] [data-next]');
  const prefillNote = root.querySelector('[data-booking-prefill-note]');
  const carePanel = document.createElement('div');
  carePanel.dataset.bookingCare = '1';
  root.querySelector('[data-booking-service-note]').after(carePanel);
  // 每個已選分類各自一份施作前注意事項。
  const careMarkupFor = (snapshot) => snapshot.map(({ category, items, addons }) => beforeCareMarkup(category, combineItems(items), addons)).join("");
  const careSnapshot = () => pickedCategories().map((category) => ({ category, items: picksIn(category), addons: addonsIn(category).map((item) => item.name) }));
  const drawCare = () => {
    const open = [...carePanel.querySelectorAll('details.care-reminder')].map((details) => details.open);
    const snapshot = careSnapshot();
    carePanel.innerHTML = careMarkupFor(snapshot);
    carePanel.querySelectorAll('details.care-reminder').forEach((details, index) => { if (open[index]) details.setAttribute('open', ''); });
    snapshot.forEach(({ category, items, addons }) => {
      const review = document.createElement('button');
      review.type='button'; review.className='btn care-review-button';
      review.textContent = snapshot.length > 1 ? `檢視完整注意事項（${category.name}）` : '檢視完整注意事項';
      review.onclick=()=>showServiceCare(category,combineItems(items),{addons});
      carePanel.append(review);
    });
  };

  const phoneCountrySelect = root.querySelector('[name="phoneCountry"]');
  const phoneInput = root.querySelector('[name="phone"]');
  const phoneRule = root.querySelector('[data-phone-rule]');
  const syncPhoneField = () => {
    const country = phoneCountryFor(phoneCountrySelect?.value || "Taiwan");
    const maxLength = Math.max(...country.lengths);
    if (phoneInput) {
      phoneInput.maxLength = maxLength;
      const digits = String(phoneInput.value || "").replace(/\D/g, "").slice(0, maxLength);
      if (phoneInput.value !== digits) phoneInput.value = digits;
      phoneInput.placeholder = country.lengths.length === 1 ? `${country.lengths[0]} digits` : `${Math.min(...country.lengths)}–${maxLength} digits`;
    }
    const state = phoneState(root);
    if (phoneRule) {
      phoneRule.textContent = state.local && !state.valid ? `${phoneRuleText(country)}（目前 ${state.local.length} 碼）` : phoneRuleText(country);
      phoneRule.dataset.state = state.local && !state.valid ? "invalid" : "";
    }
    phoneInput?.setCustomValidity(state.local && !state.valid ? phoneRuleText(country) : "");
  };
  phoneCountrySelect?.addEventListener("change", syncPhoneField);
  phoneInput?.addEventListener("input", syncPhoneField);
  phoneInput?.addEventListener("blur", syncPhoneField);
  syncPhoneField();
  const birthdayInput = root.querySelector('[name="birthday"]');
  const birthdayHint = root.querySelector('[data-roc-birthday]');
  const formatRocBirthday = (value) => {
    const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return match ? `民國 ${Number(match[1]) - 1911} 年 ${Number(match[2])} 月 ${Number(match[3])} 日` : "選擇日期後將以民國年顯示";
  };
  const syncBirthday = () => { if (birthdayHint) birthdayHint.textContent = formatRocBirthday(birthdayInput?.value); };
  birthdayInput?.addEventListener("input", syncBirthday);
  birthdayInput?.addEventListener("change", syncBirthday);
  syncBirthday();

  const genderSelect = root.querySelector('[name="gender"]');
  const healthPanel = root.querySelector("[data-female-health]");
  const pregnancySelect = root.querySelector('[name="pregnancy"]');
  const weeksInput = root.querySelector('[name="pregnancyWeeks"]');
  const lastPeriodInput = root.querySelector('[name="lastPeriod"]');
  const noPeriodInput = root.querySelector('[name="noPeriod"]');
  // 顧客已確認「會使用棉條」的組合；改了日期或例假日就要重新確認。
  let tamponConfirmedFor = "";
  const needsPregnancyWeeks = () => genderSelect.value === "female" && pregnancySelect.value === "yes";
  // 懷孕中不會有例假，只問週數。
  const needsLastPeriod = () => genderSelect.value === "female" && pregnancySelect.value !== "yes" && picks.some((pick) => isFemalePrivateItem(pick.category, pick.item));
  const lastPeriodValue = () => needsLastPeriod() && !noPeriodInput.checked ? lastPeriodInput.value : "";
  const periodRiskKey = () => inPeriodRisk(lastPeriodValue(), selectedDate) ? `${lastPeriodValue()}|${selectedDate}` : "";
  // 除毛／做臉的詳細資料：依選的項目決定要填哪一份；懷孕沿用上面的答案。
  const intake = bindIntake(root, () => {
    const waxCategory = pickedCategories().find((category) => canAddOn(category) && intakeKinds(picks.filter((pick) => pick.category === category)).includes("wax"));
    return {
      kinds: intakeKinds(picks),
      pregnancy: genderSelect.value === "female" ? pregnancySelect.value : "",
      // 只選小部位時不能加購（店家 2026-12-09），就不問軟膜。
      mask: waxCategory ? maskOffer(waxCategory, addonItems(waxCategory), chosenAddons().some((name) => /軟膜/.test(name))) : null,
      faceCourse: picks.filter((pick) => intakeKinds([pick]).includes("face")).map((pick) => pick.item.name).join("、"),
    };
  });
  const syncHealthPanel = () => {
    intake.sync();
    healthPanel.hidden = genderSelect.value !== "female";
    root.querySelector("[data-pregnancy-weeks]").hidden = !needsPregnancyWeeks();
    root.querySelector("[data-last-period]").hidden = !needsLastPeriod();
    lastPeriodInput.max = taipeiToday();
    lastPeriodInput.disabled = noPeriodInput.checked;
    // 填的是現在的週數，提醒則以預約當天的週數判斷（39 週以上暫不安排熱蠟，見注意事項）。
    const weeksHint = root.querySelector("[data-weeks-hint]");
    const daysAhead = Math.max(0, Math.round((parseDate(selectedDate) - parseDate(taipeiToday())) / 86_400_000));
    const weeksOnDay = validPregnancyWeeks(weeksInput.value) ? Number(weeksInput.value) + Math.floor(daysAhead / 7) : 0;
    weeksHint.hidden = weeksOnDay < 39;
    weeksHint.textContent = weeksOnDay < 39 ? "" : `預約當天約 ${weeksOnDay} 週。39 週以上暫不安排熱蠟除毛，請先用 LINE 跟 77 確認。`;
    const hint = root.querySelector("[data-period-hint]");
    const lastPeriod = lastPeriodValue();
    const risky = Boolean(periodRiskKey());
    hint.classList.toggle("warn", risky);
    hint.textContent = lastPeriod ? `${shortDate(shiftDate(lastPeriod, -PERIOD_RISK_DAYS)).label}–${shortDate(shiftDate(lastPeriod, PERIOD_RISK_DAYS)).label} 是高風險期，${risky ? `你預約的 ${shortDate(selectedDate).label} 在這幾天內。` : "你預約的日期不在這幾天內。"}` : "例假前 5 天到後 5 天是高風險期，用來確認預約日是否需要避開。";
  };
  [genderSelect, pregnancySelect, weeksInput, lastPeriodInput, noPeriodInput].forEach((control) => {
    control.addEventListener("change", syncHealthPanel);
    control.addEventListener("input", syncHealthPanel);
  });
  const readExtras = () => bookingExtraFields({ gender: genderSelect.value, pregnancy: pregnancySelect.value, lastPeriod: lastPeriodValue() });
  const readHealthNote = () => bookingHealthNote({
    pregnancyWeeks: needsPregnancyWeeks() ? Number(weeksInput.value) : 0,
    noPeriod: needsLastPeriod() && noPeriodInput.checked,
    tamponConfirmed: Boolean(periodRiskKey()) && tamponConfirmedFor === periodRiskKey(),
  });

  const syncPrefillNote = () => {
    if (!prefillNote) return;
    if (selectedItem && requestedCategoryKey && requestedItemName) {
      prefillNote.hidden = false;
      prefillNote.textContent = `已從價目表帶入：${serviceLabel()}`;
    } else {
      prefillNote.hidden = true;
      prefillNote.textContent = "";
    }
  };

  // 選完項目後顯示預估施作時間（各項目時間加總）。
  const durationText = () => {
    if (!selectedItem) return "";
    const addons = chosenAddonItems().length;
    return `已選 ${picks.length} 個項目${addons ? `＋${addons} 個加購` : ""}｜施作約 ${selectedItem.durationMinutes} 分鐘`;
  };
  const drawDuration = () => {
    const line = root.querySelector("[data-booking-duration]");
    if (!line) return;
    line.textContent = durationText();
    line.hidden = !selectedItem;
  };

  const drawCategoryCounts = () => {
    root.querySelectorAll("[data-booking-category]").forEach((button) => {
      const category = catalog.find((entry) => entry.key === button.dataset.bookingCategory);
      const count = category ? picksIn(category).length : 0;
      let badge = button.querySelector("[data-pick-count]");
      if (!badge) { badge = document.createElement("small"); badge.className = "booking-pick-count"; badge.dataset.pickCount = "1"; button.append(badge); }
      badge.textContent = count ? String(count) : "";
      badge.hidden = !count;
    });
  };

  // 加購：選了主項目的分類才會出現該分類的加購，時間一起算進總時長。
  const drawAddons = () => {
    const panel = root.querySelector("[data-booking-addon-step]");
    if (!panel) return;
    const withAddons = pickedCategories().filter((category) => addonItems(category).length);
    const sections = withAddons.filter(canAddOn).map((category) => ({ category, items: addonItems(category) }));
    const smallOnly = withAddons.filter((category) => !canAddOn(category));
    panel.hidden = !sections.length && !smallOnly.length;
    const smallNote = smallOnly.length ? `<p class="booking-addon-small-note muted" data-addon-small-note>${smallOnly.map((category) => esc(category.name)).join("、")}：只選小部位（小鬍子、小腹線、腋下）時不能加購，加選主部位（腿、手、背、私密處）後才可以。</p>` : "";
    panel.innerHTML = sections.length || smallOnly.length ? `<div class="booking-addon-head"><h3>加購項目</h3>${sections.length ? "<p>依照你選的項目，還可以加購以下服務，時間會一起算進去。</p>" : ""}</div>${smallNote}${sections.map(({ category, items }) => `<div class="booking-addon-category">${sections.length > 1 ? `<h4>${esc(category.name)}</h4>` : ""}<div class="booking-addon-options">${items.map((item) => `<label class="booking-addon-option"><input type="checkbox" data-booking-addon-option data-addon-key="${esc(addonKey(category, item))}" value="${esc(item.name)}" ${addonKeys.has(addonKey(category, item)) ? "checked" : ""}><span><b>${esc(item.name)}</b><small>${esc(item.priceLabel || "")}${item.priceLabel ? "｜" : ""}${esc(item.durationLabel)}</small></span></label>`).join("")}</div></div>`).join("")}` : "";
    panel.querySelectorAll("[data-booking-addon-option]").forEach((input) => {
      input.onchange = () => {
        if (input.checked) addonKeys.add(input.dataset.addonKey); else addonKeys.delete(input.dataset.addonKey);
        recompute();
        selectedTime = "";
        drawDuration();
        drawCare();
      };
    });
  };

  // 女性私密處：注意事項關閉後，再顯示例假要避開的日期。
  const showItemCare = (category, item) => showServiceCare(category, item, { beforeOnly: true, onClose: isFemalePrivateItem(category, item) ? showPeriodGuide : null });

  const drawItems = () => {
    const target = root.querySelector("[data-booking-items]");
    const groups = selectedCategory.groups.filter((group) => group.kind !== "addon" && group.items.length);
    const isPicked = (serviceItem) => picks.some((pick) => pick.category === selectedCategory && pick.item.id === serviceItem.id);
    target.innerHTML = groups.length ? groups.map((group) => `<section class="booking-item-group" data-booking-group="${esc(group.id)}"><h3>${esc(group.title)}</h3><div>${group.items.map((serviceItem) => `<button type="button" class="booking-item ${isPicked(serviceItem) ? "on" : ""}" data-booking-item="${esc(serviceItem.id)}" aria-pressed="${isPicked(serviceItem)}"><span><b>${esc(serviceItem.name)}</b><small>施作時間｜${esc(serviceItem.durationLabel)}</small>${serviceItem.priceLabel ? `<strong class="booking-live-price">${esc(serviceItem.priceLabel)}</strong>` : ""}</span></button>`).join("")}</div></section>`).join("") : `<div class="notice"><b>目前沒有可預約項目</b><p>請選擇其他服務分類。</p></div>`;
    root.querySelector("[data-booking-service-note]").textContent = "";
    drawCategoryCounts();
    drawAddons();
    drawDuration();
    target.querySelectorAll("[data-booking-item]").forEach((button) => {
      button.onclick = () => {
        const clicked = mainItems(selectedCategory).find((entry) => entry.id === button.dataset.bookingItem) || null;
        if (!clicked) return;
        const adding = !isPicked(clicked);
        // 全腿／半腿只能擇一：選了其中一個，另一個自動取消。
        const others = adding && clicked.exclusiveGroup ? picks.filter((pick) => pick.item.exclusiveGroup !== clicked.exclusiveGroup) : picks;
        if (adding && (others.reduce((sum, pick) => sum + Number(pick.item.durationMinutes || 0), 0) + Number(clicked.durationMinutes || 0)) > MAX_BOOKING_MINUTES) {
          alert(`一次預約最多約 ${MAX_BOOKING_MINUTES / 60} 小時，其他項目請分開預約，或直接 LINE 詢問 77。`);
          return;
        }
        picks = adding ? [...others, { category: selectedCategory, item: clicked }] : picks.filter((pick) => !(pick.category === selectedCategory && pick.item.id === clicked.id));
        // 依服務清單的順序排列（先分類、再項目），名稱與注意事項才會固定。
        picks.sort((a, b) => catalog.indexOf(a.category) - catalog.indexOf(b.category) || mainItems(a.category).indexOf(a.item) - mainItems(b.category).indexOf(b.item));
        // 分類裡沒有主項目了，該分類的加購也一起取消。
        if (!canAddOn(selectedCategory)) addonItems(selectedCategory).forEach((item) => addonKeys.delete(addonKey(selectedCategory, item)));
        recompute();
        selectedTime = "";
        drawItems();
        nextButton.disabled = !selectedItem;
        if (prefillNote) { prefillNote.hidden = true; prefillNote.textContent = ""; }
        root.querySelector(`[data-booking-item="${CSS.escape(clicked.id)}"]`)?.focus({preventScroll:true});
        if (adding) showItemCare(selectedCategory, clicked);
      };
    });
    drawCare();
  };

  // 切換分類只換顯示的項目，已選的項目保留，可以跨分類放在同一筆預約。
  root.querySelectorAll("[data-booking-category]").forEach((button) => {
    button.onclick = () => {
      selectedCategory = catalog.find((category) => category.key === button.dataset.bookingCategory) || catalog[0];
      root.querySelectorAll("[data-booking-category]").forEach((entry) => entry.classList.toggle("on", entry === button));
      window.dispatchEvent(new CustomEvent("77waxing:booking-category", { detail: selectedCategory }));
      drawItems();
    };
  });

  const show = (nextStep) => {
    step = nextStep;
    root.querySelectorAll(".step").forEach((element) => element.classList.toggle("on", Number(element.dataset.step) === nextStep));
    root.querySelectorAll(".steps span").forEach((element, index) => element.classList.toggle("on", index === nextStep - 1));
    if (nextStep === 2 && selectedItem) refreshAvailability();
    if (nextStep === 3) syncHealthPanel();
  };

  const sameDayExtras = (times) => (times || []).filter((time) => endsSameDay(time, selectedItem.blockMinutes));

  // 月曆反灰（店家 2026-12-31）：看到哪個月就即時監聽哪個月的預約與店家設定，沒有任何可選時段的日期反灰。
  // 資料還沒讀到或讀取失敗時不反灰，點進去仍會看到當天真正的時段。
  const months = new Map();
  let generalSettings = null;
  let watchingGeneral = false;
  const isFullDay = (date) => {
    const month = months.get(date.slice(0, 7));
    if (!selectedItem || !generalSettings || !month?.locksByDate || !month.settingsByDate || date > month.endDate) return false;
    const day = month.settingsByDate.get(date);
    const extras = new Set(sameDayExtras(extraTimesOf(day)));
    const closed = closedTimesOf(day);
    const opens = generalSettings.bookingStartTime || "08:00";
    const closes = generalSettings.bookingEndTime || "20:00";
    return !freeStarts(date, month.locksByDate, extras, selectedItem.blockMinutes).some((time) => !closed.has(time) && (extras.has(time) || (time >= opens && time <= closes)));
  };
  // 只改格子的狀態、不重畫月曆，資料更新時不會打斷正在點選的人。
  const markFullDays = () => {
    const today = taipeiToday();
    const lastDate = lastBookableDate(today);
    root.querySelectorAll("[data-anchor-date]").forEach((button) => {
      const date = button.dataset.anchorDate;
      const outside = date < today || date > lastDate;
      const full = !outside && isFullDay(date);
      button.classList.toggle("full", full);
      // runtime-settings.js 也會設定 disabled，靠 data-day-full 知道這一天要維持不能點。
      if (full) { button.dataset.dayFull = "1"; button.setAttribute("aria-label", `${shortDate(date).label} 沒有可預約的時段`); }
      else { delete button.dataset.dayFull; button.removeAttribute("aria-label"); }
      button.disabled = outside || full || generalSettings?.bookingEnabled === false;
    });
  };
  const watchMonth = async (monthKey) => {
    const today = taipeiToday();
    const lastDate = lastBookableDate(today);
    const monthEnd = addDays(moveMonth(`${monthKey}-01`, 1), -1);
    const startDate = `${monthKey}-01` < today ? today : `${monthKey}-01`;
    const endDate = monthEnd > lastDate ? lastDate : monthEnd;
    if (startDate > endDate || months.get(monthKey)?.endDate === endDate) return;
    months.get(monthKey)?.stop();
    const stops = [];
    const month = { endDate, locksByDate: null, settingsByDate: null, stop: () => stops.splice(0).forEach((stop) => stop()) };
    months.set(monthKey, month);
    const failed = (error) => { console.error("booking month availability", error); month.stop(); if (months.get(monthKey) === month) months.delete(monthKey); markFullDays(); };
    const updated = () => {
      if (!root.isConnected) return month.stop();
      markFullDays();
      // 選好的那一天有變動時，下面的時段一起更新，不會出現日期反灰卻還列著時段。
      if (step !== 2 || !month.locksByDate || !month.settingsByDate || selectedDate.slice(0, 7) !== monthKey || !availability.windowDates.includes(selectedDate)) return;
      const day = month.settingsByDate.get(selectedDate);
      const locks = month.locksByDate.get(selectedDate) || new Set();
      const signature = (lockTimes, extraTimes) => JSON.stringify([[...lockTimes].sort(), [...extraTimes].sort()]);
      if (signature(locks, extraTimesOf(day)) === signature(availability.locksByDate.get(selectedDate) || [], availability.extrasByDate.get(selectedDate) || [])) return;
      availability = { windowDates: [selectedDate], locksByDate: new Map([[selectedDate, locks]]), extrasByDate: new Map([[selectedDate, extraTimesOf(day)]]), closedByDate: new Map([[selectedDate, closedTimesOf(day)]]) };
      if (!freeStarts(selectedDate, availability.locksByDate, new Set(sameDayExtras(extraTimesOf(day))), selectedItem.blockMinutes).includes(selectedTime)) selectedTime = "";
      drawRail();
    };
    try {
      await ensureSignedIn();
      if (months.get(monthKey) !== month) return;
      if (!watchingGeneral) {
        watchingGeneral = true;
        onSnapshot(doc(db, "settings", "general"), (snapshot) => { generalSettings = snapshot.exists() ? snapshot.data() : {}; markFullDays(); }, (error) => { console.error("booking general settings", error); watchingGeneral = false; });
      }
      stops.push(
        onSnapshot(query(collection(db, "availabilityLocks"), where("date", ">=", startDate), where("date", "<=", endDate)), (snapshot) => { month.locksByDate = groupLocks(snapshot); updated(); }, failed),
        onSnapshot(query(collection(db, "settings"), where(documentId(), ">=", `availability_${startDate}`), where(documentId(), "<=", `availability_${endDate}`)), (snapshot) => {
          month.settingsByDate = new Map();
          snapshot.forEach((snapshotDoc) => month.settingsByDate.set(snapshotDoc.id.slice("availability_".length), snapshotDoc.data()));
          updated();
        }, failed),
      );
    } catch (error) { failed(error); }
  };

  const drawCalendar = () => {
    const lastDate = lastBookableDate(taipeiToday());
    root.querySelector("[data-month-label]").textContent = monthLabel(calendarMonth);
    root.querySelector("[data-calgrid]").innerHTML = calendarCells(calendarMonth).map((date) => {
      if (!date) return "<span></span>";
      const disabled = date < earliestDate || date > lastDate;
      return `<button type="button" ${disabled ? "disabled" : ""} class="calday ${date === anchorDate ? "on" : ""} ${date === taipeiToday() ? "today" : ""}" data-anchor-date="${date}">${parseDate(date).getUTCDate()}</button>`;
    }).join("");
    root.querySelectorAll("[data-anchor-date]").forEach((button) => {
      button.onclick = async () => { anchorDate = button.dataset.anchorDate; selectedDate = anchorDate; selectedTime = ""; calendarMonth = monthStart(anchorDate); await refreshAvailability(); };
    });
    markFullDays();
    if (step === 2) watchMonth(calendarMonth.slice(0, 7));
  };

  const drawRail = () => {
    const rail = root.querySelector("[data-dayrail]");
    if (!selectedItem) return;
    // 每分鐘重畫時段時一起更新，頁面開著跨過 25 號 00:00 也會是對的。
    root.querySelector("[data-booking-window]").textContent = bookingWindowText(taipeiToday());
    // 頁面開著一段時間後，已經過了的時段不能還留著被選。
    if (selectedTime && sameDayTooSoon(selectedDate, selectedTime)) selectedTime = "";
    // 只列出選好的那一天真的可以預約的時段（店家 2026-12-31）；關閉的由 booking-slot-status.js 即時隱藏或恢復。
    rail.classList.add("single-day");
    const visibleDates = availability.windowDates.includes(selectedDate) ? [selectedDate] : availability.windowDates.slice(0, 1);
    rail.innerHTML = visibleDates.map((date) => {
      const label = shortDate(date);
      const extras = new Set(sameDayExtras(availability.extrasByDate.get(date)));
      const closed = availability.closedByDate.get(date) || new Set();
      const slots = freeStarts(date, availability.locksByDate, extras, selectedItem.blockMinutes);
      return `<article class="daycol ${date === selectedDate ? "on" : ""}"><button type="button" class="dayhead" data-visible-date="${date}"><small>${label.weekday}</small><b>${label.label}</b></button><div class="times">${slots.map((time) => `<button type="button" class="slot ${closed.has(time) ? "blocked" : selectedDate === date && selectedTime === time ? "pick" : ""}" data-slot-date="${date}" data-slot-time="${time}" ${extras.has(time) ? "data-slot-extra" : ""} ${closed.has(time) ? 'disabled data-manual-blocked="1" data-manual-was-disabled="0"' : ""}><b>${time}</b></button>`).join("")}<p class="booking-no-slots muted">這一天沒有可預約的時段，請選其他日期。</p></div></article>`;
    }).join("");
    rail.querySelectorAll("[data-visible-date]").forEach((button) => button.onclick = () => { selectedDate = button.dataset.visibleDate; selectedTime = ""; drawRail(); });
    rail.querySelectorAll("[data-slot-time]").forEach((button) => button.onclick = () => { selectedDate = button.dataset.slotDate; selectedTime = button.dataset.slotTime; drawRail(); });
  };

  // 手機分頁放著不關再回來時，時段反灰要跟著現在時間更新（店家 2026-12-09 回報）。
  const redrawIfShowingSlots = () => { if (step === 2 && selectedItem && document.visibilityState !== "hidden") { drawRail(); markFullDays(); } };
  setInterval(redrawIfShowingSlots, 60 * 1000);
  document.addEventListener("visibilitychange", redrawIfShowingSlots);
  window.addEventListener("pageshow", redrawIfShowingSlots);
  window.addEventListener("focus", redrawIfShowingSlots);

  // 第一步選項目時，先在背景抓今天的時段，按下一步就不用再等（1 分鐘內有效）。
  let prefetchedLocks = { date: anchorDate, at: Date.now(), promise: loadLocks(anchorDate) };
  prefetchedLocks.promise.catch(() => { prefetchedLocks = null; });

  async function refreshAvailability() {
    if (!selectedItem) return;
    const request = ++availabilityRequest;
    const requestedDate = anchorDate;
    const sync = root.querySelector("[data-booking-sync]");
    sync.textContent = "正在確認可預約時段…";
    sync.classList.add("loading");
    root.querySelector('[data-dayrail]').replaceChildren();
    drawCalendar();
    try {
      const warm = prefetchedLocks && prefetchedLocks.date === requestedDate && Date.now() - prefetchedLocks.at < 60 * 1000 ? prefetchedLocks.promise : null;
      prefetchedLocks = null;
      const next = await (warm || loadLocks(requestedDate));
      if (request !== availabilityRequest || !root.isConnected) return;
      availability = next;
      markFullDays();
      drawRail();
      sync.textContent = `${shortDate(selectedDate).label}（${shortDate(selectedDate).weekday}）可預約的時段`;
    } catch (error) {
      if (request !== availabilityRequest || !root.isConnected) return;
      console.error(error);
      sync.textContent = "目前無法取得可預約時段，請稍後再試。";
    } finally {
      if (request === availabilityRequest) sync.classList.remove("loading");
    }
  }

  root.querySelector("[data-month-prev]").onclick = () => { calendarMonth = moveMonth(calendarMonth, -1); drawCalendar(); };
  root.querySelector("[data-month-next]").onclick = () => { calendarMonth = moveMonth(calendarMonth, 1); drawCalendar(); };

  root.querySelectorAll("[data-next]").forEach((button) => {
    button.onclick = () => {
      if (step === 1 && !selectedItem) return;
      if (step === 2 && selectedTime && sameDayTooSoon(selectedDate, selectedTime)) { drawRail(); return alert("這個時段已經過了，請重新選擇。"); }
      if (step === 2 && (!selectedDate || !selectedTime)) return alert("請選擇日期與時段。");
      if (step === 3) {
        const name = root.querySelector('[name="name"]').value.trim();
        const phone = phoneState(root);
        const birthday = birthdayInput?.value || "";
        const gender = root.querySelector('[name="gender"]').value;
        const accepted = root.querySelector('[name="ok"]').checked;
        if (!name || !phone.local || !birthday || !gender || !accepted) return alert("請填寫姓名、生理性別、生日、手機並勾選同意。");
        if (!phone.valid) { syncPhoneField(); phoneInput?.focus(); return alert(phoneRuleText(phone.country)); }
        const extras = readExtras();
        if (gender === "female" && !extras.customerPregnancy) { healthPanel.scrollIntoView({ block: "center" }); return alert("請回答目前是否懷孕。"); }
        if (needsPregnancyWeeks() && !validPregnancyWeeks(weeksInput.value)) { weeksInput.focus(); return alert(`請填寫目前懷孕週數（1–${PREGNANCY_MAX_WEEKS} 週）。`); }
        if (needsLastPeriod() && !noPeriodInput.checked) {
          if (!extras.customerLastPeriodDate) { lastPeriodInput.focus(); return alert("請填寫上次例假日期；目前沒有例假請勾選下方選項。"); }
          if (extras.customerLastPeriodDate > taipeiToday()) { lastPeriodInput.focus(); return alert("上次例假日期不能晚於今天。"); }
        }
        const unanswered = intake.missing();
        if (unanswered) { unanswered.control.focus(); return alert(`請填寫「${unanswered.label}」。`); }
        // 預約日在例假前後 5 天內：先特別提醒，改日期或確認會用棉條才繼續。
        const riskKey = periodRiskKey();
        if (riskKey && tamponConfirmedFor !== riskKey) {
          showPeriodWarning({
            lastPeriod: extras.customerLastPeriodDate,
            bookingDate: selectedDate,
            onChangeDate: () => show(2),
            onKeep: () => { tamponConfirmedFor = riskKey; button.click(); },
          });
          return;
        }
        const endTime = addMinutesToTime(selectedTime, selectedItem.durationMinutes);
        const summary = { 服務項目: serviceLabel(), 施作時間: selectedItem.durationLabel, 日期: selectedDate, 開始時間: selectedTime, 結束時間: `${endTime}（${selectedItem.durationLabel}）`, 姓名: name, 生理性別: gender === "female" ? "生理女" : "生理男", 生日: formatRocBirthday(birthday), 手機: `${phone.country.name} (${phone.country.dial}) ${phone.local}`, 來店: root.querySelector('[name="first"]').value === "yes" ? "第一次" : "回訪" };
        if (gender === "female") {
          summary.是否懷孕 = PREGNANCY_TEXT[extras.customerPregnancy];
          if (needsPregnancyWeeks()) summary.懷孕週數 = `${Number(weeksInput.value)} 週`;
          if (needsLastPeriod()) summary.上次例假日期 = extras.customerLastPeriodDate || "目前沒有例假";
          if (riskKey) summary.例假提醒 = "預約日在例假前後 5 天內，會使用棉條";
        }
        intake.entries().forEach(({ label, value }) => { summary[label] = value; });
        root.querySelector(".summary").innerHTML = Object.entries(summary).map(([key, value]) => `<div><small>${esc(key)}</small><b>${esc(value)}</b></div>`).join("");
        root.querySelector('[data-care-confirmation]')?.remove();
        const reminder = document.createElement('div');
        reminder.dataset.careConfirmation='1';
        reminder.innerHTML=careMarkupFor(careSnapshot());
        root.querySelector('.summary').after(reminder);
      }
      show(Math.min(4, step + 1));
    };
  });
  root.querySelectorAll("[data-prev]").forEach((button) => button.onclick = () => show(Math.max(1, step - 1)));

  root.querySelector("[data-submit]").onclick = async (event) => {
    const button = event.currentTarget;
    const bookedServiceName = serviceLabel();
    const bookedCare = careSnapshot();
    const bookedItem = selectedItem;
    const bookedDate = selectedDate;
    const bookedTime = selectedTime;
    if (sameDayTooSoon(bookedDate, bookedTime)) { selectedTime = ""; drawRail(); return alert("這個時段已經過了，請回上一步重新選擇時段。"); }
    button.disabled = true;
    button.textContent = "送出中…";
    try {
      const user = await ensureSignedIn();
      const name = root.querySelector('[name="name"]').value.trim();
      const phone = phoneState(root);
      if (!phone.valid) { syncPhoneField(); show(3); phoneInput?.focus(); throw new Error("INVALID_PHONE"); }
      const lineId = root.querySelector('[name="line"]').value.trim();
      const gender = root.querySelector('[name="gender"]').value;
      const birthday = birthdayInput?.value || "";
      const note = root.querySelector('[name="note"]').value.trim();
      const firstVisit = root.querySelector('[name="first"]').value === "yes";
      const bookingExtras = readExtras();
      const extrasNote = bookingExtrasNote(bookingExtras);
      const healthNote = [readHealthNote(), intakeNote(intake.entries())].filter(Boolean).join("\n");
      const lockTimes = blockTimes(bookedTime, bookedItem.blockMinutes);
      const lockIds = lockTimes.map((time) => lockId(bookedDate, time));
      const bookingRef = doc(collection(db, "bookings"));
      const lockRefs = lockIds.map((id) => doc(db, "availabilityLocks", id));
      // 當天已有的時段鎖可能不在整點／半點，送出前重新讀一次，交易內才知道要核對哪些鎖。
      const dayLocks = await getDocsFromServer(query(collection(db, "availabilityLocks"), where("date", "==", bookedDate)));
      const dayLockTimes = [];
      dayLocks.forEach((snapshot) => dayLockTimes.push(String(snapshot.data().time || "")));
      const phoneMetadataNote = `[手機國際資訊] ${phone.country.name} ${phone.country.dial}｜${phone.international}`;
      const compatibilityNote = [note, phoneMetadataNote].filter(Boolean).join("\n") || null;
      // includeExtras=false：線上 rules 還沒更新時，把懷孕與例假資料改寫進備註。
      const writeBooking = async (includePhoneMetadata, includeExtras = includePhoneMetadata) => runTransaction(db, async (transaction) => {
        const [generalSnapshot, manualSnapshot, lockSnapshots] = await Promise.all([
          transaction.get(doc(db, "settings", "general")),
          transaction.get(doc(db, "settings", `availability_${bookedDate}`)),
          Promise.all(lockRefs.map(lockRef => transaction.get(lockRef))),
        ]);
        const settings = generalSnapshot.exists() ? generalSnapshot.data() : {};
        const manual = manualSnapshot.exists() ? manualSnapshot.data() : {};
        if (settings.bookingEnabled === false) throw new Error("BOOKING_CLOSED");
        const today = taipeiToday();
        const blocked = new Set(Array.isArray(manual.blockedTimes) ? manual.blockedTimes.map(String) : []);
        const isExtra = extraTimesOf(manual).includes(bookedTime) && endsSameDay(bookedTime, bookedItem.blockMinutes);
        if (bookedDate < today || sameDayTooSoon(bookedDate, bookedTime) || bookedDate > lastBookableDate(today)
          || (!isExtra && (bookedTime < (settings.bookingStartTime || "08:00") || bookedTime > (settings.bookingEndTime || "20:00")))
          // 關閉的時段只代表不能從那時開始，不佔用前一筆預約的施作時間（店家 2026-12-31）。
          || blocked.has(bookedTime)) throw new Error("SLOT_CONFLICT");
        if (lockSnapshots.some(snapshot => snapshot.exists())) throw new Error("SLOT_CONFLICT");
        const nearbySnapshots = await Promise.all(nearbyLockTimes(lockTimes, [...dayLockTimes, ...extraTimesOf(manual)]).map(time => transaction.get(doc(db, "availabilityLocks", lockId(bookedDate, time)))));
        if (nearbySnapshots.some(snapshot => snapshot.exists())) throw new Error("SLOT_CONFLICT");
        // 顧客備註太長時截短的是備註本身，施作前要知道的資料一定保留。
        const bookingData = { ownerUid: user.uid, customerName: name, customerPhone: phone.local, customerLineId: lineId || null, customerGender: gender, customerBirthday: birthday, serviceName: bookedServiceName, preferredDate: bookedDate, preferredTime: bookedTime, status: "pending_confirmation", isFirstVisit: firstVisit, depositRequired: null, depositAmount: null, paymentStatus: "not_requested", durationMinutes: bookedItem.durationMinutes, bufferMinutes: bookedItem.blockMinutes - bookedItem.durationMinutes, lockIds, lockTimes, note: fitBookingNote((includePhoneMetadata ? note : compatibilityNote) || "", [includeExtras ? "" : extrasNote, healthNote].filter(Boolean).join("\n")), createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
        if (includePhoneMetadata) {
          bookingData.customerPhoneCountry = phone.country.name;
          bookingData.customerPhoneDialCode = phone.country.dial;
          bookingData.customerPhoneInternational = phone.international;
        }
        if (includeExtras) Object.assign(bookingData, bookingExtras);
        transaction.set(bookingRef, bookingData);
        lockRefs.forEach((lockRef, index) => transaction.set(lockRef, { bookingId: bookingRef.id, date: bookedDate, time: lockTimes[index], state: "held", createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
      });
      const attempts = [[true, true], [true, false], [false, false]];
      for (let index = 0; index < attempts.length; index += 1) {
        try {
          await writeBooking(...attempts[index]);
          break;
        } catch (writeError) {
          if (writeError?.code !== "permission-denied" || index === attempts.length - 1) throw writeError;
          console.warn("Booking schema is not accepted by deployed Firestore rules; retrying with compatible schema.");
        }
      }
      window.dispatchEvent(new CustomEvent("77waxing:booking-created", { detail: { bookingId: bookingRef.id } }));
      const reminder = document.createElement('div');
      reminder.innerHTML=careMarkupFor(bookedCare);
      root.querySelector('.success .booking-delivery-note').after(reminder);
      const successDuration = root.querySelector("[data-success-duration]");
      if (successDuration) { successDuration.textContent = `${bookedServiceName}｜施作約 ${bookedItem.durationMinutes} 分鐘`; successDuration.hidden = false; }
      root.querySelectorAll(".step").forEach((element) => element.classList.remove("on"));
      root.querySelector(".steps").style.display = "none";
      root.querySelector(".success").classList.add("on");
    } catch (error) {
      console.error(error);
      if (error instanceof Error && error.message === "INVALID_PHONE") {
        alert(phoneRuleText(phoneState(root).country));
      } else if (error instanceof Error && error.message === "BOOKING_CLOSED") {
        alert("目前暫停線上預約，請稍後再試。");
      } else if (error instanceof Error && error.message === "SLOT_CONFLICT") {
        alert("這個時段剛被其他預約保留，請重新選擇。");
        selectedTime = "";
        show(2);
        await refreshAvailability();
      } else alert("預約送出失敗，請稍後再試。");
    } finally {
      button.disabled = false;
      button.textContent = "送出預約需求";
    }
  };

  root.querySelectorAll("[data-booking-category]").forEach((button) => button.classList.toggle("on", button.dataset.bookingCategory === selectedCategory.key));
  drawItems();
  nextButton.disabled = !selectedItem;
  syncPrefillNote();
  if(selectedItem){
    root.querySelector('[data-booking-item].on')?.focus({preventScroll:true});
    showItemCare(selectedCategory,picks[0].item);
  }
  drawCalendar();
  window.dispatchEvent(new CustomEvent("77waxing:booking-category", { detail: selectedCategory }));
}

function tryMount() {
  const root = currentBookingRoot();
  if (!root) return;
  if (root.dataset.firebaseMounted !== "1" || root.querySelector("[data-booking-sync].loading")) { setTimeout(tryMount, 60); return; }
  mount(root);
}

const appRoot = document.querySelector("#app");
if (appRoot) new MutationObserver(() => queueMicrotask(tryMount)).observe(appRoot, { childList: true, subtree: true });
window.addEventListener("popstate", () => setTimeout(tryMount, 0));
setTimeout(tryMount, 0);

