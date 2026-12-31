// 預約須知與如何前往（/services/，LINE 通知的「施作前注意事項」連到這裡）。
// 已用 LINE 登入的客人直接看到自己接下來的預約；其他人自己選分類與項目，不需要登入。
// 分類與項目讀後台「服務管理」（services/catalog-main），須知文字只有 service-care-content.js 一份。
import "./service-care-content.js?v=20261231-care3";
import { PERIOD_RISK_DAYS } from "./booking-extras.js?v=20261222-1";
import { DEPOSIT_RULES } from "./deposit-rules.js?v=20261222-late";
import { FALLBACK_CATEGORIES, isDuplicate } from "./home-cards.js?v=20261224-3";

const care = globalThis.WaxingServiceCare;
const ADDRESS = "基隆市中正區義一路 56 號 2 樓";
const LOAD_TIMEOUT = 10000;
const UPCOMING = { pending_confirmation: "待確認", pending_payment: "待付定金", confirmed: "已確認" };
const $ = (id) => document.getElementById(id);
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const list = (items) => `<ul>${items.map((text) => `<li>${esc(text)}</li>`).join("")}</ul>`;
const withTimeout = (promise) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error("TIMEOUT")), LOAD_TIMEOUT))]);

/* 須知內容 */
function stage(guides, key, waxNote = "") {
  return guides.map((guide) => `${guides.length > 1 ? `<h4>${esc(guide.title)}</h4>` : ""}${list(guide[key])}${guide.id === "wax" ? waxNote : ""}`).join("");
}
function showGuides(guides, label, { female = true } = {}) {
  const during = [...new Set(guides.flatMap((guide) => guide.during))];
  const period = female
    ? `<p class="period">女生做私密處，請避開例假前後 ${PERIOD_RISK_DAYS} 天。當天有使用棉條就不用擔心，可以照常施作。</p>` : "";
  const extras = guides.filter((guide) => guide.extra).map((guide) => `<details><summary>${esc(guide.extraTitle)}</summary>${list(guide.extra)}</details>`).join("");
  $("guide").innerHTML = `<div class="card guide"><h3>施作前</h3><p class="for">${esc(label)}</p>${stage(guides, "before", period)}<details><summary>施作中</summary>${list(during)}</details><details><summary>施作後</summary>${stage(guides, "after")}</details>${extras}</div><p class="safety">${esc(care.safety)}</p>`;
}
const press = (root, active) => root.querySelectorAll("button").forEach((button) => button.setAttribute("aria-pressed", String(button === active)));
function pill(text, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  button.setAttribute("aria-pressed", "false");
  button.addEventListener("click", () => onClick(button));
  return button;
}

/* 自己選分類；同一分類裡須知不同時，再選項目 */
function categoryChoices(category) {
  const entries = (category.groups || []).filter((group) => group.kind !== "addon")
    .flatMap((group) => group.items.map((item) => ({ item, guides: care.forSelection(category, item, group) })));
  return entries.length ? entries : [{ item: null, guides: care.forSelection(category, { name: "" }, {}) }];
}
function selectCategory(category, button) {
  press($("mine"), null);
  press($("cats"), button);
  const options = { female: category.key !== "men" };
  const choices = categoryChoices(category);
  const same = new Set(choices.map(({ guides }) => guides.map((guide) => guide.id).join())).size === 1;
  $("items").hidden = same;
  if (same) return showGuides(choices[0].guides, category.name, options);
  const row = document.createElement("div");
  row.className = "pills";
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", "服務項目");
  row.append(...choices.map(({ item, guides }) => pill(item.name, (itemButton) => {
    press(row, itemButton);
    showGuides(guides, `${category.name}｜${item.name}`, options);
  })));
  const ask = document.createElement("p");
  ask.className = "ask";
  ask.textContent = "是哪一項？";
  $("items").replaceChildren(ask, row);
  $("guide").innerHTML = "";
}
function showCategories(categories) {
  $("cats").replaceChildren(...categories.map((category) => pill(category.name, (button) => selectCategory(category, button))));
}

/* 登入中的客人：接下來的預約，最近的先顯示 */
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
function dateLabel({ preferredDate, preferredTime }) {
  const [year, month, day] = preferredDate.split("-").map(Number);
  return `${month} 月 ${day} 日（${"日一二三四五六"[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]}）${preferredTime || ""}`;
}
async function loadUpcoming() {
  const [{ getPublicFirebase }, { collection, getDocs, query, where }] = await Promise.all([
    import("./public-firebase.js?v=20261026-audit1"),
    import("https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js"),
  ]);
  const { auth, db } = getPublicFirebase();
  await auth.authStateReady();
  if (!auth.currentUser || auth.currentUser.isAnonymous) return [];
  const rows = await getDocs(query(collection(db, "bookings"), where("ownerUid", "==", auth.currentUser.uid)));
  const from = today();
  return rows.docs.map((row) => row.data())
    .filter((row) => UPCOMING[row.status] && /^\d{4}-\d{2}-\d{2}$/.test(row.preferredDate || "") && row.preferredDate >= from)
    .sort((a, b) => `${a.preferredDate} ${a.preferredTime || ""}`.localeCompare(`${b.preferredDate} ${b.preferredTime || ""}`));
}
function showBookings(bookings, selectFirst) {
  const box = $("mine");
  const card = document.createElement("div");
  card.className = "card bk";
  card.hidden = true;
  const row = document.createElement("div");
  row.className = "pills";
  row.setAttribute("role", "group");
  row.setAttribute("aria-label", "你的預約");
  const select = (booking, button) => {
    card.innerHTML = `<span>你的預約・${UPCOMING[booking.status]}</span><b>${esc(dateLabel(booking))}</b><span>${esc(String(booking.serviceName || "").replace(/\u64a5筋/g, "鬆筋"))}</span>`;
    card.hidden = false;
    press($("cats"), null);
    press(row, button);
    $("items").hidden = true;
    showGuides(care.forBooking(booking), "你預約的項目", { female: booking.customerGender !== "male" });
  };
  const buttons = bookings.map((booking) => pill(dateLabel(booking), (button) => select(booking, button)));
  row.append(...buttons);
  // 只有一筆時也留著按鈕，看過其他項目後可以回來。
  box.replaceChildren(card, row);
  box.hidden = false;
  $("ask").textContent = "也可以看其他項目";
  // 連結已指定，或客人已經自己選了，就不換掉畫面，預約只列成按鈕。
  if (selectFirst) select(bookings[0], buttons[0]);
}

async function start() {
  $("deposit").innerHTML = DEPOSIT_RULES.map((rule) => `<li>${esc(rule)}</li>`).join("");
  // 店家傳的連結可以直接指定須知，例如 /services/?for=wax,face。
  const linked = (new URLSearchParams(location.search).get("for") || "").split(",").filter((id) => Object.hasOwn(care.guides, id)).map((id) => ({ id, ...care.guides[id] }));
  // 舊的分類頁（/services/women-waxing/ 等）轉過來時帶 ?c=分類網址。
  const slug = new URLSearchParams(location.search).get("c");
  const touched = () => Boolean(document.querySelector("#care button[aria-pressed=true]"));
  if (linked.length) showGuides(linked, "你預約的項目");
  const bookings = withTimeout(loadUpcoming()).catch((error) => { console.warn("upcoming bookings unavailable", error); return []; });
  let categories;
  try {
    const { loadCatalog, publicCatalog } = await import("./service-catalog-store.js?v=20261209-dur0b");
    const all = publicCatalog(await withTimeout(loadCatalog()));
    categories = all.filter((category) => !isDuplicate(category.key, all) && category.groups.some((group) => group.items.length));
    if (!categories.length) throw new Error("EMPTY_CATALOG");
  } catch (error) {
    console.error("visit guide catalog load failed", error);
    categories = FALLBACK_CATEGORIES;
  }
  showCategories(categories);
  if (!linked.length) $("guide").innerHTML = "";
  const index = linked.length ? -1 : categories.findIndex((category) => category.slug === slug);
  if (index >= 0) selectCategory(categories[index], $("cats").children[index]);
  const upcoming = await bookings;
  if (upcoming.length) showBookings(upcoming, !linked.length && !touched());
}

$("copy").addEventListener("click", async ({ currentTarget: button }) => {
  try {
    await navigator.clipboard.writeText(ADDRESS);
    button.textContent = "已複製地址";
  } catch {
    // 有些 App 內建瀏覽器不能複製，改成選取地址讓客人長按複製。
    getSelection().selectAllChildren(document.querySelector(".v-addr"));
    button.textContent = "請長按地址複製";
  }
  setTimeout(() => { button.textContent = "複製地址"; }, 2600);
});
start();
