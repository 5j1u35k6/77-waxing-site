// /deposit/paid/?b=預約&k=簽章：LINE 定金通知的「我已匯款，填後五碼」按鈕打開的頁面（後端 apps-script/DepositTimeout.gs）。
// 不用登入；連結的簽章由後端核對。頁面只顯示日期、項目與金額，不顯示姓名和電話。
const ENDPOINT = "https://script.google.com/macros/s/AKfycbx6iC26KXbHWYte5XhLGNRMmG16Yydx2vPHDxYpmp4rmWn3plk__6Qwwr7Y09hLptTW/exec";
const LINE_URL = "https://line.me/R/ti/p/@517qsogs";
const params = new URLSearchParams(location.search), bookingId = params.get("b") || "", key = params.get("k") || "";
const $ = (id) => document.getElementById(id);
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const contact = `<div class="acts"><a class="btn" href="${LINE_URL}">LINE 聯絡</a></div>`;

function show(title, lead, body = "") {
  $("title").textContent = title;
  $("lead").textContent = lead;
  $("report").innerHTML = body;
}

function card(booking) {
  const [year, month, day] = String(booking.date).split("-").map(Number);
  const weekday = "日一二三四五六"[new Date(Date.UTC(year, month - 1, day)).getUTCDay()] || "";
  return `<div class="card bk"><span>${month} 月 ${day} 日（${weekday}）${esc(booking.time)}</span><span>${esc(booking.service)}</span><b>定金 NT$${Number(booking.amount).toLocaleString("en-US")}</b></div>`;
}

async function call(action, extra = {}) {
  const response = await fetch(ENDPOINT, {
    method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ action, bookingId, key, ...extra }),
    cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(45000),
  });
  const result = await response.json();
  if (result?.service !== "deposit-report-v1") throw new Error("failed");
  if (!result.ok) throw new Error(result.code);
  return result;
}

function render({ state, booking }, editing = false) {
  if (state === "paid") return show("定金已確認", "我們已經確認這筆預約，不用再填後五碼。", card(booking));
  if (state === "cancelled") return show("這筆預約已取消", "如果你已經匯款，請直接在 LINE 告訴我們，我們會協助你。", card(booking) + contact);
  if (state !== "open") return show("目前不用填後五碼", "這筆預約現在不是待付款。有問題請在 LINE 告訴我們。", card(booking) + contact);
  if (booking.last5 && !editing) {
    show("收到，謝謝你", "我們核對後會再傳 LINE 通知你預約確認。", `${card(booking)}<p class="hint" style="margin-top:20px">你填的後五碼：<b>${esc(booking.last5)}</b></p><div class="acts"><button class="btn ghost" type="button" data-edit>填錯了，重新填寫</button></div>`);
    $("report").querySelector("[data-edit]").onclick = () => { render({ state, booking }, true); $("last5").focus(); };
    return;
  }
  show("填匯款後五碼", "匯款完成後，填你匯款帳號的最後 5 個數字。", `${card(booking)}<form novalidate><label for="last5">匯款帳號後五碼</label><input id="last5" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="12345" aria-describedby="msg"><p class="msg" id="msg" role="alert"></p><div class="acts"><button class="btn" type="submit">送出</button></div></form>`);
  const form = $("report").querySelector("form"), input = $("last5"), message = $("msg"), button = form.querySelector("button");
  input.oninput = () => { message.textContent = ""; };
  form.onsubmit = async (event) => {
    event.preventDefault();
    // 有些手機輸入法會打出全形數字。
    const last5 = input.value.normalize("NFKC").trim();
    if (!/^[0-9]{5}$/.test(last5)) { message.textContent = "請填 5 個數字。"; input.focus(); return; }
    button.disabled = input.disabled = true;
    button.textContent = "送出中…";
    message.textContent = "";
    try {
      render(await call("deposit_report", { last5 }));
      scrollTo(0, 0);
    } catch (error) {
      console.error("deposit report failed", error);
      button.disabled = input.disabled = false;
      button.textContent = "送出";
      message.textContent = error.message === "too_many" ? "填寫次數太多了，請直接在 LINE 告訴我們後五碼。" : "沒有送出成功，請再試一次，或直接在 LINE 告訴我們後五碼。";
    }
  };
}

async function start() {
  show("填匯款後五碼", "正在讀取預約…");
  try {
    if (!bookingId || !key) throw new Error("link_invalid");
    render(await call("deposit_report_preview"));
  } catch (error) {
    if (error.message === "link_invalid") return show("這個連結不能使用", "請從 LINE 定金通知的按鈕重新打開，或直接在 LINE 告訴我們後五碼。", contact);
    console.error("deposit report unavailable", error);
    show("目前無法開啟", "請確認網路後再試一次。", '<div class="acts"><button class="btn" type="button" data-again>再試一次</button></div>');
    $("report").querySelector("[data-again]").onclick = start;
  }
}
start();
