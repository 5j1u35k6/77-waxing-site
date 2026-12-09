// 用 LINE 帳號（預約的 ownerUid）分辨新客／舊客。
// 舊預約如果沒有 LINE 帳號，就用手機號碼比對。
// 「到店過」＝同一位顧客有別筆已完成的預約，或日期比這筆早、已確認的預約。
const normalizePhone = (value) => {
  let digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("886")) digits = "0" + digits.slice(3);
  return digits.length >= 9 ? digits.slice(-9) : "";
};

const visitKeys = (row) => {
  const keys = [];
  if (row.ownerUid) keys.push(`uid:${row.ownerUid}`);
  const phone = normalizePhone(row.customerPhone);
  if (phone) keys.push(`phone:${phone}`);
  return keys;
};

const countsAsVisitFor = (other, row) =>
  other.status === "completed" ||
  (other.status === "confirmed" && String(other.preferredDate || "") < String(row.preferredDate || ""));

// visitType：returning（有到店紀錄）、claimed（顧客勾舊客但沒有紀錄）、new（新客）。
export function annotateVisitTypes(rows) {
  const byKey = new Map();
  rows.forEach((row) => visitKeys(row).forEach((key) => {
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(row);
  }));
  rows.forEach((row) => {
    const seen = new Set();
    visitKeys(row).forEach((key) => (byKey.get(key) || []).forEach((other) => {
      if (other !== row && countsAsVisitFor(other, row)) seen.add(other.id);
    }));
    if (!("selfReportedFirstVisit" in row)) row.selfReportedFirstVisit = row.isFirstVisit;
    row.priorVisits = seen.size;
    row.visitType = seen.size ? "returning" : row.selfReportedFirstVisit === false ? "claimed" : "new";
    row.isFirstVisit = row.visitType === "new";
  });
  return rows;
}

export const visitTypeLabel = (row) =>
  row.visitType === "returning" ? `舊客（到店 ${row.priorVisits} 次）` : row.visitType === "claimed" ? "自填舊客，查無到店紀錄" : "新客";

export function visitBadge(row) {
  const short = row.visitType === "returning" ? "舊" : row.visitType === "claimed" ? "舊?" : "新";
  const cls = row.visitType === "returning" ? "returning" : row.visitType === "claimed" ? "claimed" : "new";
  return `<span class="admin-customer-type ${cls}" title="${visitTypeLabel(row)}">${short}</span>`;
}
