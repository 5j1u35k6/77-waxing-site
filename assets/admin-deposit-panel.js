// 編輯預約視窗裡的「定金通知與期限」（arno 2027-01-02）：每筆待付款的預約都能補發定金通知、延長付款期限。
// 按下去立刻生效，和「儲存修改」分開。延長期限直接寫 Firestore；補發由 Apps Script（DepositTimeout.gs）用 LINE 傳送。
import { getApp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { doc, getDoc, runTransaction, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { DEPOSIT_AMOUNT, appointmentStartMs, formatTaipei } from "./deposit-rules.js?v=20261209-3";
import { transferReported } from "./booking-extras.js?v=20270102-report";
import { DEFAULT_RECORD_ENDPOINT, validRecordEndpoint } from "./customer-record-upload-api.js?v=20261026-audit1";

const LEGACY_ENDPOINT = "https://script.google.com/macros/s/AKfycby1y-oojBtmNsT8T1UPMydCTPkaZIjRss7QvxXkWi2duOs4mKI8p3tbIzvhi2xwd_Zb/exec";
const HOUR = 3_600_000;
const EXTEND_HOURS = [1, 3, 6, 12, 24, 48];

const currentDue = (row) => (Number(row.depositDueAtMs) > 0 ? Number(row.depositDueAtMs) : 0);

// 從目前期限往後加（期限已過就從現在算），最晚到預約開始時間。
export function extendOptions(row, now = Date.now()) {
  const from = Math.max(now, currentDue(row)), start = appointmentStartMs(row.preferredDate, row.preferredTime);
  const options = EXTEND_HOURS.map((hours) => ({ dueAtMs: from + hours * HOUR, label: `延長 ${hours} 小時` })).filter((option) => !start || option.dueAtMs < start);
  if (start > from) options.push({ dueAtMs: start, label: "延到預約開始前" });
  return options.map((option) => ({ ...option, label: `${option.label}（${formatTaipei(option.dueAtMs)}）` }));
}

export async function extendDepositDue(firestore, id, expectedDue, dueAtMs) {
  const ref = doc(firestore, "bookings", id);
  await runTransaction(firestore, async (tx) => {
    const snapshot = await tx.get(ref);
    const fresh = snapshot.exists() ? snapshot.data() : {};
    // 剛好被自動取消、標記已付款，或另一個人先延長了，就不覆蓋。
    if (fresh.status !== "pending_payment" || fresh.paymentStatus === "paid" || currentDue(fresh) !== expectedDue) throw new Error("BOOKING_STATUS_CHANGED");
    const start = appointmentStartMs(fresh.preferredDate, fresh.preferredTime);
    if (!(dueAtMs > Date.now() && dueAtMs > expectedDue) || (start && dueAtMs > start)) throw new Error("DEPOSIT_DUE_INVALID");
    tx.update(ref, { depositDueAtMs: dueAtMs, updatedAt: serverTimestamp() });
  });
}

// 回傳要顯示給店家的文字與是否成功。
async function resendNotice(firestore, id, extended) {
  try {
    const settings = await getDoc(doc(firestore, "settings", "general")).catch(() => null);
    const configured = String((settings?.exists() && settings.data().appsScriptUrl) || "").trim();
    const endpoint = !configured || configured === LEGACY_ENDPOINT || !validRecordEndpoint(configured) ? DEFAULT_RECORD_ENDPOINT : configured;
    const idToken = await getAuth(getApp()).currentUser.getIdToken();
    const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(45000), body: JSON.stringify({ action: "deposit_notice_resend", bookingId: id, idToken, extended }) });
    const result = await response.json();
    if (result.service !== "deposit-notice-v1") throw new Error("service unavailable");
    return { ok: Boolean(result.ok), text: result.message };
  } catch (error) {
    console.error(error);
    return { ok: false, text: "無法確定定金通知有沒有送出，請先到官方帳號聊天室確認，再決定要不要重送。" };
  }
}

export function depositPanelMarkup(row) {
  if (row.status === "pending_confirmation") return '<div class="editor-slots editor-deposit"><b>定金通知與期限</b><p>這筆還沒通知顧客付定金。先在預約列表按「收定金」，之後就能在這裡補發通知或延長期限。</p></div>';
  return row.status === "pending_payment" && row.paymentStatus !== "paid" ? '<div class="editor-slots editor-deposit" data-deposit-panel></div>' : "";
}

export function mountDepositPanel(host, firestore, row) {
  const panel = host.querySelector("[data-deposit-panel]");
  if (!panel) return;
  const amount = Number(row.depositAmount) || DEPOSIT_AMOUNT;
  let due = currentDue(row);
  const draw = (note = "", failed = false) => {
    const options = extendOptions({ ...row, depositDueAtMs: due });
    const overdue = due && due <= Date.now() && !transferReported(row);
    panel.innerHTML = `<b>定金通知與期限</b><p>定金 NT$${amount}，${transferReported(row) ? "顧客已填匯款後五碼，核對前系統不會自動取消。收到款項後把上面的「定金」改成「已收定金」" : due ? `付款期限 ${formatTaipei(due)}${overdue ? "（已過，系統隨時會自動取消）" : "，逾期會自動取消預約"}` : "目前沒有設定付款期限"}。</p>
      <div class="editor-deposit-row"><select data-deposit-until aria-label="延長到什麼時候"${options.length ? "" : " disabled"}>${options.map((option) => `<option value="${option.dueAtMs}">${option.label}</option>`).join("") || "<option>已到預約開始時間，不能再延長</option>"}</select><button type="button" data-deposit-extend${options.length ? "" : " disabled"}>延長期限</button></div>
      <label class="editor-deposit-check"><input type="checkbox" data-deposit-tell checked> 延長後用 LINE 告訴顧客新的期限</label>
      <div class="editor-deposit-row"><span>用目前的金額和期限再傳一次付款通知</span><button type="button" data-deposit-resend${overdue ? " disabled" : ""}>補發定金通知</button></div>
      <p class="editor-range${failed ? " error" : ""}" role="status" data-deposit-note></p>`;
    panel.querySelector("[data-deposit-note]").textContent = note;
    panel.querySelector("[data-deposit-extend]").onclick = extend;
    panel.querySelector("[data-deposit-resend]").onclick = async () => {
      busy("正在傳送定金通知…");
      const sent = await resendNotice(firestore, row.id, false);
      draw(sent.text, !sent.ok);
    };
  };
  const busy = (text) => {
    panel.querySelectorAll("button,select,input").forEach((control) => { control.disabled = true; });
    const note = panel.querySelector("[data-deposit-note]");
    note.classList.remove("error");
    note.textContent = text;
  };
  const extend = async () => {
    const until = Number(panel.querySelector("[data-deposit-until]").value), tell = panel.querySelector("[data-deposit-tell]").checked;
    busy("正在延長期限…");
    try {
      await extendDepositDue(firestore, row.id, due, until);
    } catch (error) {
      console.error(error);
      const known = { BOOKING_STATUS_CHANGED: "這筆預約剛剛有變更，請關閉後重新開啟。", DEPOSIT_DUE_INVALID: "這個期限已經不能用了，請重新選擇。" };
      return draw(known[error.message] || "延長失敗，請稍後再試。", true);
    }
    due = until;
    const done = `已延長到 ${formatTaipei(until)}。`;
    if (!tell) return draw(`${done}沒有通知顧客。`);
    busy(`${done}正在通知顧客…`);
    const sent = await resendNotice(firestore, row.id, true);
    draw(`${done}${sent.text}`, !sent.ok);
  };
  draw();
}
