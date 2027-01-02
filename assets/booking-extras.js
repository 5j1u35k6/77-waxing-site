// 預約的額外資料：女生的懷孕與例假狀況（舊預約另有匯款帳號後五碼、當天生理期）。
// 前台送出、後台顯示共用同一份文字，避免兩邊用詞不同。

import { formatTaipei } from "./deposit-rules.js?v=20261209-3";

export const PREGNANCY_TEXT = { no: "沒有懷孕", yes: "懷孕中", unsure: "不確定" };
export const PERIOD_TEXT = { no: "不會", maybe: "可能會", unsure: "不確定" };

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const validTransferLast5 = (value) => /^\d{5}$/.test(String(value || ""));

// 顧客按定金通知的「我已匯款，填後五碼」填過了（apps-script/DepositTimeout.gs 寫入），系統不會自動取消。
export const transferReported = (row) => Number(row?.transferReportedAtMs) > 0;

// 例假高風險期：上次例假日（D）的前 5 天到後 5 天，共 11 天（店家 2026-12-22）。
export const PERIOD_RISK_DAYS = 5;
export const PREGNANCY_MAX_WEEKS = 42;

const dayNumber = (value) => {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? Math.round(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / 86_400_000) : NaN;
};
export const shiftDate = (value, days) => new Date((dayNumber(value) + days) * 86_400_000).toISOString().slice(0, 10);
export const inPeriodRisk = (lastPeriod, date) => Math.abs(dayNumber(date) - dayNumber(lastPeriod)) <= PERIOD_RISK_DAYS;

// 女性私密處的主項目：要填上次例假日期，並顯示例假提醒。
export function isFemalePrivateItem(category, item) {
  const female = category?.key === "women" || /女/.test(String(category?.name || ""));
  return female && /私密|比基尼|巴西式|VIO|Hollywood|Brazilian|Bikini/i.test(`${item?.name || ""} ${item?.description || ""}`);
}

export const validPregnancyWeeks = (value) => /^\d{1,2}$/.test(String(value || "")) && Number(value) >= 1 && Number(value) <= PREGNANCY_MAX_WEEKS;

// 寫進 bookings 的欄位（男生沒有）。
export function bookingExtraFields({ gender, pregnancy, lastPeriod }) {
  if (gender !== "female") return {};
  return { customerPregnancy: pregnancy, customerLastPeriodDate: lastPeriod || null };
}

// 沒有獨立欄位的資料固定寫進備註，不用更新 Firestore rules。
export function bookingHealthNote({ pregnancyWeeks, noPeriod, tamponConfirmed }) {
  const lines = [];
  if (pregnancyWeeks) lines.push(`[懷孕週數] ${pregnancyWeeks} 週`);
  if (noPeriod) lines.push("[例假] 目前沒有例假");
  if (tamponConfirmed) lines.push("[例假提醒] 預約日在例假前後 5 天內，顧客表示會使用棉條");
  return lines.join("\n");
}

// 線上 Firestore rules 還沒更新時，改把同樣的資料寫進備註，後台一樣讀得到。
export function bookingExtrasNote(fields) {
  const lines = [];
  if (fields.transferLast5) lines.push(`[匯款後五碼] ${fields.transferLast5}`);
  if (fields.customerPregnancy) lines.push(`[懷孕] ${PREGNANCY_TEXT[fields.customerPregnancy] || fields.customerPregnancy}`);
  if (fields.customerPeriodOnDay) lines.push(`[預約當天生理期] ${PERIOD_TEXT[fields.customerPeriodOnDay] || fields.customerPeriodOnDay}`);
  if (fields.customerLastPeriodDate) lines.push(`[最近一次生理期] ${fields.customerLastPeriodDate}`);
  return lines.join("\n");
}

const noteValue = (note, label) => String(note || "").match(new RegExp(`\\[${label}\\]\\s*([^\\n]+)`))?.[1]?.trim() || "";

// 後台讀取：優先用欄位，沒有欄位時從備註找。
export function readBookingExtras(row = {}) {
  const note = row.note || "";
  return {
    transferLast5: row.transferLast5 || noteValue(note, "匯款後五碼"),
    pregnancy: PREGNANCY_TEXT[row.customerPregnancy] || noteValue(note, "懷孕"),
    pregnancyWeeks: noteValue(note, "懷孕週數"),
    noPeriod: noteValue(note, "例假") !== "",
    tamponConfirmed: noteValue(note, "例假提醒") !== "",
    periodOnDay: PERIOD_TEXT[row.customerPeriodOnDay] || noteValue(note, "預約當天生理期"),
    lastPeriod: row.customerLastPeriodDate || noteValue(note, "最近一次生理期"),
  };
}

// 後台預約列表「服務」欄下方的小字。
export function bookingExtrasMarkup(row) {
  const extras = readBookingExtras(row);
  const chips = [];
  if (extras.transferLast5) chips.push(`<span class="booking-extra-chip transfer">後五碼 ${esc(extras.transferLast5)}</span>`);
  if (extras.pregnancy) chips.push(`<span class="booking-extra-chip ${extras.pregnancy === PREGNANCY_TEXT.no ? "" : "warn"}">懷孕：${esc(extras.pregnancy)}${extras.pregnancyWeeks ? `（預約時 ${esc(extras.pregnancyWeeks)}）` : ""}</span>`);
  if (extras.periodOnDay) chips.push(`<span class="booking-extra-chip ${extras.periodOnDay === PERIOD_TEXT.no ? "" : "warn"}">當天生理期：${esc(extras.periodOnDay)}</span>`);
  if (extras.lastPeriod) chips.push(`<span class="booking-extra-chip">上次例假 ${esc(extras.lastPeriod)}</span>`);
  if (extras.noPeriod) chips.push(`<span class="booking-extra-chip">目前沒有例假</span>`);
  // 依目前的預約日計算，店家改期後會跟著更新。
  if (inPeriodRisk(extras.lastPeriod, row.preferredDate)) chips.push(`<span class="booking-extra-chip warn">例假高風險期${extras.tamponConfirmed ? "（會用棉條）" : ""}</span>`);
  if (row.status === "pending_payment" && transferReported(row)) chips.push(`<span class="booking-extra-chip warn">顧客已匯款，待核對</span>`);
  else if (row.status === "pending_payment" && Number.isFinite(row.depositDueAtMs)) chips.push(`<span class="booking-extra-chip warn">定金期限 ${esc(formatTaipei(row.depositDueAtMs))}</span>`);
  return chips.length ? `<div class="booking-extras">${chips.join("")}</div>` : "";
}
