// 開放預約的範圍（店家 2026-12-31）：每月 25 號（台灣時間 00:00）開放下個月整個月；
// 25 號以前只能預約到當月月底。預約頁的月曆、時段與送出前的核對共用這一份規則。
export const BOOKING_OPEN_DAY = 25;

const pad = (value) => String(value).padStart(2, "0");

// today 為台灣日期 "YYYY-MM-DD"。
export function bookingWindow(today) {
  const [year, month, day] = today.split("-").map(Number);
  const opened = day >= BOOKING_OPEN_DAY;
  // Date.UTC 的日期填 0 會得到前一個月的最後一天。
  const last = new Date(Date.UTC(year, month + (opened ? 1 : 0), 0));
  const nextOpen = new Date(Date.UTC(year, month - 1 + (opened ? 1 : 0), BOOKING_OPEN_DAY));
  const format = (date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  return { lastDate: format(last), nextOpenDate: format(nextOpen) };
}

export const lastBookableDate = (today) => bookingWindow(today).lastDate;

export function bookingWindowText(today) {
  const { lastDate, nextOpenDate } = bookingWindow(today);
  const [, lastMonth, lastDay] = lastDate.split("-").map(Number);
  const [, openMonth, openDay] = nextOpenDate.split("-").map(Number);
  return `目前可預約到 ${lastMonth}/${lastDay}，${lastMonth % 12 + 1} 月的時段 ${openMonth}/${openDay} 開放。`;
}
