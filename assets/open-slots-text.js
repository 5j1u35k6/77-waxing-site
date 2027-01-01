// 「一鍵生成空白時段」：把還能預約的開始時間整理成可以貼給顧客的文字（格式依店家 2027-01-01 的圖片）。
import { extraTimesOf, lockOverlaps, minutesOf, onHalfHour, timeOf } from "./slot-overlap.js?v=20261231-start";

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const SERVICES = "基隆男女仕熱蠟|肌膚管理|腹部緊實|臉部鬆筋";
const CLOSING = `💡私密熱蠟部分，如未能夠接受使用棉條的大家，
記得要幫我避開月經週期唷💁🏻‍♀️
確認時間後填寫好資料、付定金才為「預約成功」唷
期待和大家見面！🥰🤍`;
// 顧客預約頁的一般時段範圍，和 booking-core.js 相同。
const FIRST_MINUTES = 8 * 60, LAST_MINUTES = 20 * 60, SAME_DAY_LEAD_MINUTES = 30;

const utc = (date) => new Date(`${date}T00:00:00Z`);
export const shortDay = (date) => `${Number(date.slice(5, 7))}/${Number(date.slice(8))}`;
export function datesBetween(from, to) {
  const list = [];
  for (const day = utc(from); day <= utc(to); day.setUTCDate(day.getUTCDate() + 1)) list.push(day.toISOString().slice(0, 10));
  return list;
}

// 這一天客人真的能選的開始時間。nowMinutes 只在今天傳入，已經過了的時間不列。
export function openTimes({ general = {}, day = {}, lockTimes = [], nowMinutes = null }) {
  const start = general.bookingStartTime || "08:00", end = general.bookingEndTime || "20:00";
  const usual = [];
  for (let minutes = FIRST_MINUTES; minutes <= LAST_MINUTES; minutes += 30) {
    const time = timeOf(minutes);
    if (time >= start && time <= end) usual.push(time);
  }
  const closed = new Set(Array.isArray(day.blockedTimes) ? day.blockedTimes.map(String) : []);
  return [...new Set([...usual, ...extraTimesOf(day)])].sort().filter((time) => !closed.has(time)
    && !lockTimes.some((lockTime) => lockOverlaps(lockTime, time))
    && (nowMinutes === null || minutesOf(time) >= nowMinutes + SAME_DAY_LEAD_MINUTES));
}

// 店家關閉時段時填的備註（例如「進修」）。
export function dayNote(day = {}) {
  const meta = day.blockMeta && typeof day.blockMeta === "object" ? day.blockMeta : {};
  for (const time of Array.isArray(day.blockedTimes) ? day.blockedTimes : []) {
    const note = String(meta[String(time).replace(":", "")]?.note || "").replace(/\s+/g, " ").trim();
    if (note) return note;
  }
  return "";
}
// 整天一格都沒關，多半是還沒設定，要提醒店家確認。
export const looksUnset = (day = {}) => !(Array.isArray(day.blockedTimes) && day.blockedTimes.some((time) => onHalfHour(time)));

// days：[{ date, times, note }]；沒有時段也沒有要列出的備註就不列。週日起算，每週之間空一行。
export function openSlotsText(days) {
  const lines = [];
  let week = null, firstDate = "";
  for (const { date, times, note } of days) {
    if (!times.length && !note) continue;
    firstDate ||= date;
    const sunday = utc(date);
    sunday.setUTCDate(sunday.getUTCDate() - sunday.getUTCDay());
    if (week !== null && week !== sunday.getTime()) lines.push("");
    week = sunday.getTime();
    lines.push(`${shortDay(date)}｜${times.length ? times.join(" ") : note}`);
  }
  if (!lines.length) return "";
  const [year, month] = firstDate.split("-").map(Number);
  return [`${year} ${month}月 ${MONTHS[month - 1]}`, "", SERVICES, "", ...lines, "", CLOSING].join("\n");
}
