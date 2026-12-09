// 預約的額外資料：女生的懷孕／生理期狀況與匯款帳號後五碼。
// 前台送出、後台顯示共用同一份文字，避免兩邊用詞不同。

import { formatTaipei } from "./deposit-rules.js?v=20261209-3";

export const PREGNANCY_TEXT = { no: "沒有懷孕", yes: "懷孕中", unsure: "不確定" };
export const PERIOD_TEXT = { no: "不會", maybe: "可能會", unsure: "不確定" };

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const validTransferLast5 = (value) => /^\d{5}$/.test(String(value || ""));

// 寫進 bookings 的欄位（男生只有後五碼）。
export function bookingExtraFields({ gender, pregnancy, periodOnDay, lastPeriod, transferLast5 }) {
  const fields = { transferLast5: transferLast5 || null };
  if (gender === "female") {
    fields.customerPregnancy = pregnancy;
    fields.customerPeriodOnDay = periodOnDay;
    fields.customerLastPeriodDate = lastPeriod || null;
  }
  return fields;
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
    periodOnDay: PERIOD_TEXT[row.customerPeriodOnDay] || noteValue(note, "預約當天生理期"),
    lastPeriod: row.customerLastPeriodDate || noteValue(note, "最近一次生理期"),
  };
}

// 後台預約列表「服務」欄下方的小字。
export function bookingExtrasMarkup(row) {
  const extras = readBookingExtras(row);
  const chips = [`<span class="booking-extra-chip transfer">後五碼 ${esc(extras.transferLast5 || "未填")}</span>`];
  if (extras.pregnancy) chips.push(`<span class="booking-extra-chip ${extras.pregnancy === PREGNANCY_TEXT.no ? "" : "warn"}">懷孕：${esc(extras.pregnancy)}</span>`);
  if (extras.periodOnDay) chips.push(`<span class="booking-extra-chip ${extras.periodOnDay === PERIOD_TEXT.no ? "" : "warn"}">當天生理期：${esc(extras.periodOnDay)}</span>`);
  if (extras.lastPeriod) chips.push(`<span class="booking-extra-chip">上次生理期 ${esc(extras.lastPeriod)}</span>`);
  if (row.status === "pending_payment" && Number.isFinite(row.depositDueAtMs)) chips.push(`<span class="booking-extra-chip warn">定金期限 ${esc(formatTaipei(row.depositDueAtMs))}</span>`);
  return `<div class="booking-extras">${chips.join("")}</div>`;
}
