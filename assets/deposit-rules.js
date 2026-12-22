// 定金規則（店家 2026-12-09 指示）：
// - 定金 NT$1000，多退少補；首次來店或店家按「確認＋收定金」才需要。
// - 從店家送出付款通知起算：當天預約，或晚上 10 點（台北）以後才預約「隔天」的，1 小時內要匯款；其他 6 小時內。
// - 期限不會超過預約開始時間。逾時未付款，系統自動取消（apps-script/DepositTimeout.gs）。
// - 取消或改期都可以退定金；遲到 15 分鐘以上或未能前來不退（店家 2026-12-22）。
// apps-script/DepositTimeout.gs 用同樣的規則顯示期限；改這裡時兩邊要一起改。

export const DEPOSIT_AMOUNT = 1000;
export const LATE_BOOKING_HOUR = 22;
export const LATE_DEADLINE_HOURS = 1;
export const NORMAL_DEADLINE_HOURS = 6;

const HOUR = 3_600_000;
const TAIPEI_OFFSET = 8 * HOUR; // 台灣沒有日光節約時間

const pad = (value) => String(value).padStart(2, "0");
const taipeiParts = (ms) => {
  const date = new Date(ms + TAIPEI_OFFSET);
  return { date: `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`, hour: date.getUTCHours(), minute: date.getUTCMinutes() };
};
const nextDate = (value) => { const [y, m, d] = value.split("-").map(Number); return taipeiParts(Date.UTC(y, m - 1, d + 1) - TAIPEI_OFFSET).date; };

export function appointmentStartMs(preferredDate, preferredTime) {
  const date = String(preferredDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const time = String(preferredTime || "").match(/^(\d{2}):(\d{2})/);
  if (!date || !time) return null;
  return Date.UTC(Number(date[1]), Number(date[2]) - 1, Number(date[3]), Number(time[1]), Number(time[2])) - TAIPEI_OFFSET;
}

// 當天預約，或晚上 10 點後才送出、而且約的是隔天，就只有 1 小時。
export function depositDeadlineHours(createdAtMs, preferredDate) {
  if (!Number.isFinite(createdAtMs)) return NORMAL_DEADLINE_HOURS;
  const created = taipeiParts(createdAtMs);
  if (created.date === preferredDate) return LATE_DEADLINE_HOURS;
  return created.hour >= LATE_BOOKING_HOUR && nextDate(created.date) === preferredDate ? LATE_DEADLINE_HOURS : NORMAL_DEADLINE_HOURS;
}

export function depositDueAtMs({ requestedAtMs, createdAtMs, preferredDate, preferredTime }) {
  const due = requestedAtMs + depositDeadlineHours(createdAtMs, preferredDate) * HOUR;
  const start = appointmentStartMs(preferredDate, preferredTime);
  return start && start > requestedAtMs ? Math.min(due, start) : due;
}

export function formatTaipei(ms) {
  if (!Number.isFinite(ms)) return "";
  const parts = taipeiParts(ms);
  return `${Number(parts.date.slice(5, 7))}/${Number(parts.date.slice(8, 10))} ${pad(parts.hour)}:${pad(parts.minute)}`;
}

// 預約頁顯示的規則文字。
export const DEPOSIT_RULES = [
  `首次來店或店家通知需要定金時，請付定金 NT$${DEPOSIT_AMOUNT}，到店時多退少補。`,
  `收到 LINE 付款通知後 ${NORMAL_DEADLINE_HOURS} 小時內匯款；當天預約，或晚上 ${LATE_BOOKING_HOUR - 12} 點後才預約隔天的，請在 ${LATE_DEADLINE_HOURS} 小時內匯款。`,
  "期限內沒有收到定金，預約會自動取消、時段釋出。",
  "取消或改期，定金都可以退。",
  "遲到 15 分鐘以上或未能前來，定金將無法退還。",
];

// 定金匯款帳號（店家 2026-12-09 提供）。後台「定金匯款資訊」沒填時用這個。
export const DEPOSIT_BANK = { code: "700", name: "中華郵政", account: "0021179 0725657" };
export const DEPOSIT_BANK_TEXT = `${DEPOSIT_BANK.name}（${DEPOSIT_BANK.code}）帳號 ${DEPOSIT_BANK.account}`;

export const validDepositAmount = (value) => Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 100000;

// 台灣 Pay／TWQR 轉帳 QR Code：多數銀行 App 掃描後會自動帶入銀行代碼、帳號與金額。
// D1 金額要乘以 100；D6 帳號補零到 16 碼；D10=901 為新台幣。部分銀行不讀金額，顧客要自己輸入。
export function twqrTransferPayload(amount, bank = DEPOSIT_BANK) {
  const account = String(bank.account).replace(/\D/g, "").padStart(16, "0");
  const params = [];
  if (validDepositAmount(amount)) params.push(`D1=${Number(amount) * 100}`);
  params.push(`D5=${bank.code}`, `D6=${account}`, "D10=901");
  return `TWQRP://${bank.code}NTTransfer/158/02/V1?${params.join("&")}`;
}
