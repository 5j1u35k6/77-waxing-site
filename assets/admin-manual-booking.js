// 預約管理「新增預約」（店家 2027-01-01）：登記不是從網站來的預約，佔住時段，
// 並產生一條專屬連結，由店家自己傳給顧客；顧客用 LINE 登入後，預約就綁到顧客的帳號。
// 綁定由 apps-script/BookingClaim.gs 處理，顧客看到的是 /claim/。
import { doc, getDoc, runTransaction, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { MAX_SLOTS, durationFor, ensureDb, loadDaySlots, lockIdFor, modal, slotTimes, slotsFor, toSlot, validRange } from "./admin-booking-editor.js?v=20270102-deposit";
import { loadCatalog, publicCatalog } from "./service-catalog-store.js?v=20261209-dur0b";
import { isTime, lockOverlaps, nearbyLockTimes } from "./slot-overlap.js?v=20261231-start";
import { DEPOSIT_AMOUNT, validDepositAmount } from "./deposit-rules.js?v=20261209-3";
import { normalizeRecordPhone } from "./customer-record-data.js?v=20261208-1";

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei" }).format(new Date());
// 128 位元亂數，猜不到。只用 0–9、a–f，貼到 LINE 時連結不會被標點切斷。
const randomId = () => [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
export const claimUrl = (token) => `${location.origin}/claim/?t=${token}`;

// 服務名稱與加購備註的格式跟網站預約相同：「分類A｜項目1 + 項目2、分類B｜項目3」。
export function describeServices(picked) {
  const mains = picked.filter((item) => !item.addon), byCategory = new Map();
  mains.forEach((item) => byCategory.set(item.category, [...(byCategory.get(item.category) || []), item.name]));
  return {
    serviceName: [...byCategory].map(([category, names]) => `${category}｜${names.join(" + ")}`).join("、"),
    addonNote: picked.some((item) => item.addon) ? `[加購項目] ${picked.filter((item) => item.addon).map((item) => item.name).join("、")}` : "",
    minutes: picked.reduce((total, item) => total + item.minutes, 0),
  };
}

export async function createManualBooking(db, id, token, input, knownTimes = []) {
  const { date, time, slots, durationMinutes } = input;
  const phone = normalizeRecordPhone(input.phone);
  if (!input.name) throw new Error("NAME_REQUIRED");
  if (!/^\d{8,15}$/.test(phone)) throw new Error("PHONE_INVALID");
  if (!["female", "male"].includes(input.gender)) throw new Error("GENDER_REQUIRED");
  if (!input.serviceName) throw new Error("SERVICE_REQUIRED");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isTime(time) || !validRange(toSlot(time), slots)) throw new Error("TIME_INVALID");
  if (input.depositPaid && !validDepositAmount(input.depositAmount)) throw new Error("DEPOSIT_INVALID");
  const lockTimes = slotTimes(toSlot(time), slots), lockIds = lockTimes.map((value) => lockIdFor(date, value));
  const taiwan = /^09\d{8}$/.test(phone);
  const ref = doc(db, "bookings", id), refs = lockIds.map((lockId) => doc(db, "availabilityLocks", lockId));
  await runTransaction(db, async (tx) => {
    // 連線中斷後再按一次：第一次其實已經存好，就不再新增。
    if ((await tx.get(ref)).exists()) return;
    const nearby = nearbyLockTimes(lockTimes, knownTimes).map((value) => doc(db, "availabilityLocks", lockIdFor(date, value)));
    if ((await Promise.all([...refs, ...nearby].map((lock) => tx.get(lock)))).some((snapshot) => snapshot.exists())) throw new Error("SLOT_TAKEN");
    tx.set(ref, {
      source: "manual", ownerUid: null, claimToken: token,
      customerName: input.name, customerPhone: phone, customerGender: input.gender, customerBirthday: input.birthday || "", customerLineId: null,
      ...(taiwan ? { customerPhoneCountry: "Taiwan", customerPhoneDialCode: "+886", customerPhoneInternational: `+886${phone.slice(1)}` } : {}),
      serviceName: input.serviceName, preferredDate: date, preferredTime: time, status: "confirmed", isFirstVisit: Boolean(input.firstVisit),
      depositRequired: Boolean(input.depositPaid), depositAmount: input.depositPaid ? Number(input.depositAmount) : null, paymentStatus: input.depositPaid ? "paid" : "not_requested",
      durationMinutes, bufferMinutes: slots * 30 - durationMinutes, lockIds, lockTimes, note: input.note || null,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    });
    refs.forEach((lock, index) => tx.set(lock, { bookingId: id, date, time: lockTimes[index], state: "confirmed", createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  });
}

// 換新連結：舊連結立刻失效；已經綁定的會一起解除。expectedOwner 不符代表剛剛有人綁定或改過。
export async function renewClaimLink(db, id, token, expectedOwner) {
  await runTransaction(db, async (tx) => {
    const ref = doc(db, "bookings", id), snapshot = await tx.get(ref);
    if (!snapshot.exists() || snapshot.data().source !== "manual") throw new Error("NOT_FOUND");
    if ((snapshot.data().ownerUid || null) !== (expectedOwner || null)) throw new Error("OWNER_CHANGED");
    tx.update(ref, { ownerUid: null, claimToken: token, claimedAt: null, reminderResponse: null, reminderRespondedAt: null, updatedAt: serverTimestamp() });
  });
}

const ERRORS = {
  NAME_REQUIRED: "請填寫顧客姓名。", PHONE_INVALID: "請填寫正確的手機號碼。", GENDER_REQUIRED: "請選擇生理性別。",
  SERVICE_REQUIRED: "請至少加入一個服務項目（不能只有加購）。", TIME_INVALID: "請填寫正確的日期和時間，施作不能超過午夜。",
  DEPOSIT_INVALID: "已收定金請填寫金額。", SLOT_TAKEN: "這個時間已經有其他預約，請換一個時間。",
  OWNER_CHANGED: "顧客剛剛綁定了這筆預約，請關閉後重新開啟。", NOT_FOUND: "找不到這筆預約，可能已經刪除。",
};
const errorText = (error) => { if (!ERRORS[error?.message]) console.error(error); return ERRORS[error?.message] || "沒有儲存成功，請確認網路後再按一次。"; };

function openHost(title, subtitle, body) {
  const host = modal();
  host.hidden = false;
  host.innerHTML = `<div class="booking-editor-backdrop"></div><section class="booking-editor-card manual-booking" role="dialog" aria-modal="true" aria-labelledby="manual-booking-title"><header><div><h3 id="manual-booking-title">${esc(title)}</h3><p>${esc(subtitle)}</p></div><button type="button" class="editor-x" data-editor-close aria-label="關閉">×</button></header>${body}</section>`;
  host.querySelectorAll("[data-editor-close]").forEach((button) => { button.onclick = () => { host.hidden = true; host.innerHTML = ""; }; });
  return (selector) => host.querySelector(selector);
}

function serviceOptions(catalog) {
  return `<option value="">＋ 加入項目</option>${catalog.map((category) => {
    const items = category.groups.flatMap((group) => group.items.map((item) => ({ ...item, addon: group.kind === "addon" })));
    return items.length ? `<optgroup label="${esc(category.name)}">${items.map((item) => `<option value="${esc(JSON.stringify({ category: category.name, name: item.name, minutes: Number(item.durationMinutes) || 0, addon: item.addon }))}">${item.addon ? "加購｜" : ""}${esc(item.name)}｜${esc(item.durationMinutes)} 分鐘</option>`).join("")}</optgroup>` : "";
  }).join("")}`;
}

async function openCreate() {
  const db = ensureDb();
  if (!db) return;
  const id = randomId(), token = randomId();
  const find = openHost("新增預約", "登記不是從網站來的預約，存好後會產生一條給顧客的連結。", `<form data-manual-form novalidate>
    <div class="booking-editor-grid">
      <label>顧客姓名<input name="name" maxlength="80" autocomplete="off" required></label>
      <label>手機<input name="phone" inputmode="tel" maxlength="20" autocomplete="off" required></label>
      <label>生理性別<select name="gender"><option value="">請選擇</option><option value="female">生理女</option><option value="male">生理男</option></select></label>
      <label>生日（可不填）<input name="birthday" type="date" max="${today()}"></label>
      <label>來店<select name="first"><option value="yes">第一次</option><option value="no">來過</option></select></label>
    </div>
    <div class="editor-slots"><b>服務項目</b><div class="manual-picked" data-picked></div><select data-add-service aria-label="加入服務項目" disabled><option>正在載入服務項目…</option></select></div>
    <div class="editor-slots"><b>預約時間</b><div class="booking-editor-grid manual-time">
      <label>日期<input name="date" type="date" value="${today()}" required></label>
      <label>開始時間<input name="time" type="time" required></label>
      <label>預約時長<select name="slots">${Array.from({ length: MAX_SLOTS }, (_, index) => `<option value="${index + 1}">${(index + 1) / 2} 小時</option>`).join("")}</select></label>
    </div><p class="editor-range" data-manual-range aria-live="polite"></p></div>
    <div class="booking-editor-grid manual-two">
      <label>定金<select name="deposit"><option value="no">不收定金</option><option value="paid">已收定金</option></select></label>
      <label data-deposit-amount hidden>定金金額<input name="amount" type="number" min="1" step="1" value="${DEPOSIT_AMOUNT}"></label>
      <label class="manual-wide">備註（顧客綁定後看得到）<textarea name="note" rows="3" maxlength="800"></textarea></label>
    </div>
    <p class="editor-message" data-manual-message role="alert"></p>
    <footer><button type="button" class="btn" data-editor-close>取消</button><button type="submit" class="btn dark" data-manual-save>儲存並產生連結</button></footer></form>`);
  const form = find("[data-manual-form]"), field = (name) => form.elements[name], message = find("[data-manual-message]"), save = find("[data-manual-save]"), range = find("[data-manual-range]"), add = find("[data-add-service]");
  let picked = [], service = { minutes: 0, slots: 0 }, day = null, dayRequest = 0, saving = false;

  const drawRange = () => {
    const time = field("time").value, slots = Number(field("slots").value), start = toSlot(time);
    let text = "", bad = false;
    if (isTime(time)) {
      if (!validRange(start, slots)) { text = "施作不能超過午夜，請調整時間或時長。"; bad = true; }
      else {
        const times = slotTimes(start, slots), conflict = day && [...day.taken].sort().find((taken) => times.some((own) => lockOverlaps(own, taken)));
        text = `${time}–${slotTimes(start, slots + 1).at(-1)}`;
        if (conflict) { text += ` 不能預約：${conflict} 已經有其他預約。`; bad = true; }
        else if (field("date").value < today()) text += "，這是過去的日期。";
        else if (day?.blocked.has(time)) text += "，這是店家自己關閉的時段，仍然可以儲存。";
      }
    }
    range.textContent = text;
    range.classList.toggle("error", bad);
    save.disabled = saving || bad;
  };
  const loadDay = async () => {
    const date = field("date").value, request = ++dayRequest;
    day = null;
    drawRange();
    if (!date) return;
    const loaded = await loadDaySlots(db, "", date);
    if (request === dayRequest && form.isConnected) { day = loaded; drawRange(); }
  };
  const drawPicked = () => {
    const { minutes } = describeServices(picked);
    service = { minutes, slots: slotsFor(minutes) };
    if (picked.length) field("slots").value = String(service.slots);
    find("[data-picked]").innerHTML = picked.map((item, index) => `<button type="button" data-remove="${index}" aria-label="移除 ${esc(item.name)}">${item.addon ? "加購｜" : ""}${esc(item.name)} ×</button>`).join("");
    drawRange();
  };
  add.onchange = () => {
    if (!add.value) return;
    const item = JSON.parse(add.value);
    add.value = "";
    if (!picked.some((other) => other.category === item.category && other.name === item.name && other.addon === item.addon)) picked.push(item);
    drawPicked();
  };
  find("[data-picked]").onclick = (event) => {
    const button = event.target.closest("[data-remove]");
    if (!button) return;
    picked = picked.filter((_, index) => index !== Number(button.dataset.remove));
    drawPicked();
  };
  form.oninput = () => { message.textContent = ""; };
  field("date").onchange = loadDay;
  field("time").oninput = drawRange;
  field("slots").onchange = drawRange;
  field("deposit").onchange = () => { find("[data-deposit-amount]").hidden = field("deposit").value !== "paid"; };
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (saving) return;
    saving = true;
    save.disabled = true;
    save.textContent = "儲存中…";
    message.textContent = "";
    try {
      const { serviceName, addonNote } = describeServices(picked), slots = Number(field("slots").value), date = field("date").value;
      const { known } = date ? await loadDaySlots(db, "", date, true) : { known: [] };
      await createManualBooking(db, id, token, {
        name: field("name").value.trim(), phone: field("phone").value, gender: field("gender").value, birthday: field("birthday").value, firstVisit: field("first").value === "yes",
        serviceName, date, time: field("time").value, slots, durationMinutes: durationFor(service.minutes || slots * 30, service.slots, slots),
        depositPaid: field("deposit").value === "paid", depositAmount: field("amount").value, note: [field("note").value.trim(), addonNote].filter(Boolean).join("\n"),
      }, known);
      if (form.isConnected) { find("[data-editor-close]").click(); openLink(id, "預約已經存好。"); }
    } catch (error) {
      message.textContent = errorText(error);
      if (error.message === "SLOT_TAKEN") loadDay();
    } finally {
      saving = false;
      save.textContent = "儲存並產生連結";
      drawRange();
    }
  };
  loadDay();
  field("name").focus();
  try {
    const catalog = publicCatalog(await loadCatalog());
    add.innerHTML = serviceOptions(catalog);
    add.disabled = false;
  } catch (error) {
    console.error(error);
    add.innerHTML = "<option>服務項目讀取失敗，請關閉後再開一次</option>";
  }
}

async function copy(button, text, field) {
  const label = button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = "已複製"; }
  catch { field.select(); button.textContent = "請長按上方連結複製"; }
  setTimeout(() => { button.textContent = label; }, 2200);
}

// saved：剛完成的動作。讀取連結失敗時要讓店家知道前一步已經成功。
async function openLink(id, saved = "") {
  const db = ensureDb();
  if (!db) return;
  let snapshot;
  try { snapshot = await getDoc(doc(db, "bookings", id)); }
  catch (error) { console.error(error); return alert(`${saved}連結暫時讀取不到，請確認網路後，在預約管理點這筆預約的 LINE 標籤。`); }
  if (!snapshot.exists()) return alert("找不到這筆預約。");
  const row = snapshot.data();
  const subtitle = `${row.customerName}｜${row.preferredDate} ${row.preferredTime}`;
  const renew = (label) => `<button type="button" class="btn" data-renew>${label}</button>`;
  let find;
  if (row.ownerUid) {
    const profile = (await getDoc(doc(db, "memberProfiles", row.ownerUid)).catch(() => null))?.data?.() || {};
    find = openHost("已綁定 LINE", subtitle, `<div class="editor-slots"><b>${esc(profile.fullName || "尚未填寫全名")}</b><p>LINE 名稱：${esc(profile.lineName || "—")}。這位顧客可以在「我的紀錄」看到這筆預約，也會收到 LINE 通知。</p></div><p class="editor-message" data-manual-message role="alert"></p><footer>${renew("綁錯人，解除並換新連結")}<button type="button" class="btn dark" data-editor-close>完成</button></footer>`);
  } else {
    const url = claimUrl(row.claimToken);
    const text = `${row.customerName} 您好，這是你在 77waxing 的預約。請點連結用 LINE 登入，之後就能隨時看到預約內容，也會收到提醒：\n${url}\n連結只能綁定一次，請不要轉傳給別人。`;
    find = openHost("把連結傳給顧客", subtitle, `<div class="editor-slots"><b>專屬連結</b><p>顧客打開後用 LINE 登入，就會綁定這筆預約。只能綁定一次，請只傳給這位顧客。</p><input class="manual-link" data-claim-url readonly value="${esc(url)}" aria-label="專屬連結"><div class="manual-copy"><button type="button" class="btn dark" data-copy-message>複製訊息和連結</button><button type="button" class="btn" data-copy-link>只複製連結</button></div></div><p class="editor-message" data-manual-message role="alert"></p><footer>${renew("換新連結")}<button type="button" class="btn" data-editor-close>完成</button></footer>`);
    const input = find("[data-claim-url]");
    find("[data-copy-message]").onclick = (event) => copy(event.currentTarget, text, input);
    find("[data-copy-link]").onclick = (event) => copy(event.currentTarget, url, input);
  }
  find("[data-renew]").onclick = async (event) => {
    if (!confirm(row.ownerUid ? "確定解除綁定？\n\n這位會員會看不到這筆預約，並產生一條新連結讓正確的顧客綁定。" : "確定換新連結？\n\n之前傳出去的連結會立刻失效。")) return;
    const button = event.currentTarget;
    button.disabled = true;
    try { await renewClaimLink(db, id, randomId(), row.ownerUid); }
    catch (error) { find("[data-manual-message]").textContent = errorText(error); button.disabled = false; return; }
    find("[data-editor-close]").click();
    openLink(id, "連結已經換新。");
  };
}

document.addEventListener("click", (event) => {
  if (event.target.closest?.("[data-manual-booking]")) openCreate();
  const link = event.target.closest?.("[data-claim-link]");
  if (link) openLink(link.dataset.claimLink);
});
