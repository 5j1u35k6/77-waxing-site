// 女性私密處的例假提醒：選項目時的動畫說明，以及預約日落在高風險期時的提醒。
import { PERIOD_RISK_DAYS, shiftDate } from "./booking-extras.js?v=20261222-1";

const style = document.createElement("link");
style.rel = "stylesheet";
style.href = new URL("./period-care.css?v=20261222-1", import.meta.url).href;
document.head.append(style);

const DROP = '<svg class="period-drop" viewBox="0 0 24 30" aria-hidden="true"><path d="M12 1C12 1 2 12.2 2 19a10 10 0 0 0 20 0C22 12.2 12 1 12 1Z"/><path class="period-drop-shine" d="M7 19.5a5 5 0 0 0 4 4.6"/></svg>';
const CELLS = 14;
const monthDay = (date) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;

let modal;
let onClosed = null;

// 血滴先落在例假日，接著往前 5 天逐日填滿，再往後 5 天逐日填滿。
function fillOrder(offset) {
  if (Math.abs(offset) > PERIOD_RISK_DAYS) return -1;
  return offset < 0 ? -offset : offset + (offset > 0 ? PERIOD_RISK_DAYS : 0);
}

function calendarMarkup(labels, { description, bookingIndex = -1 }) {
  const cells = labels.map((label, index) => {
    const offset = index - PERIOD_RISK_DAYS;
    const order = fillOrder(offset);
    const classes = ["period-day", order >= 0 ? "risk" : "", offset === 0 ? "start" : "", index === bookingIndex ? "booked" : ""].filter(Boolean).join(" ");
    return `<div class="${classes}"${order >= 0 ? ` style="--order:${order}"` : ""}><span>${label}</span>${offset === 0 ? DROP : ""}${index === bookingIndex ? "<small>預約日</small>" : ""}</div>`;
  }).join("");
  return `<div class="period-calendar" role="img" aria-label="${description}">${cells}</div>`;
}

function open(markup, closed = null) {
  if (!modal) {
    modal = document.createElement("dialog");
    modal.className = "period-dialog";
    modal.setAttribute("aria-labelledby", "period-title");
    modal.addEventListener("close", () => { const next = onClosed; onClosed = null; next?.(); });
    modal.addEventListener("click", (event) => { if (event.target === modal) modal.close(); });
    document.body.append(modal);
  }
  modal.innerHTML = markup;
  onClosed = closed;
  modal.querySelectorAll("[data-period-close]").forEach((button) => { button.onclick = () => modal.close(); });
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
}

const headMarkup = (title, text) => `<button type="button" class="period-close" data-period-close aria-label="關閉例假提醒">×</button><h2 id="period-title">${title}</h2><p class="period-lead">${text}</p>`;

export function showPeriodGuide() {
  const labels = Array.from({ length: CELLS }, (_, index) => String(index + 1));
  open(`${headMarkup("私密處施作，請避開例假前後 5 天", "以 6 號來例假為例，1 號到 11 號都請先避開。")}
    ${calendarMarkup(labels, { description: "6 號來例假，1 號到 11 號標示為紅色，請避開施作" })}
    <button type="button" class="period-replay" data-period-replay>再看一次</button>
    <p class="period-tampon"><b>當天有使用棉條，就不用擔心</b>可以照常預約施作。</p>
    <div class="period-actions"><button type="button" class="btn dark" data-period-close>知道了，繼續預約</button></div>`);
  modal.querySelector("[data-period-replay]").onclick = () => {
    const calendar = modal.querySelector(".period-calendar");
    calendar.replaceWith(calendar.cloneNode(true));
  };
  modal.querySelector(".period-actions [data-period-close]").focus({ preventScroll: true });
}

export function showPeriodWarning({ lastPeriod, bookingDate, onChangeDate, onKeep }) {
  const dates = Array.from({ length: CELLS }, (_, index) => shiftDate(lastPeriod, index - PERIOD_RISK_DAYS));
  const range = `${monthDay(dates[0])} 到 ${monthDay(dates[PERIOD_RISK_DAYS * 2])}`;
  open(`${headMarkup(`你預約的 ${monthDay(bookingDate)} 在例假高風險期`, `上次例假是 ${monthDay(lastPeriod)}，${range} 建議避開私密處施作。`)}
    ${calendarMarkup(dates.map(monthDay), { description: `${range} 為例假高風險期，預約日 ${monthDay(bookingDate)} 在範圍內`, bookingIndex: dates.indexOf(bookingDate) })}
    <p class="period-tampon"><b>當天會使用棉條，就不用擔心</b>可以維持原本的日期。</p>
    <div class="period-actions"><button type="button" class="btn" data-period-keep>我會使用棉條，維持這天</button><button type="button" class="btn dark" data-period-change>改選其他日期</button></div>`);
  const choose = (action) => () => { onClosed = action; modal.close(); };
  modal.querySelector("[data-period-keep]").onclick = choose(onKeep);
  modal.querySelector("[data-period-change]").onclick = choose(onChangeDate);
  modal.querySelector("[data-period-change]").focus({ preventScroll: true });
}
