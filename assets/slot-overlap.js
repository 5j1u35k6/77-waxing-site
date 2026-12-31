// 時段鎖以開始時間記錄，每個鎖佔 30 分鐘。特殊時段可以是任意時間（例如 19:45），
// 不一定落在整點／半點，所以判斷重疊要看時間區間，不能只比對時間是否相同。
export const LOCK_MINUTES = 30;
export const minutesOf = (time) => { const [hours, minutes] = String(time).split(":").map(Number); return hours * 60 + minutes; };
export const timeOf = (minutes) => [Math.floor(minutes / 60), minutes % 60].map((part) => String(part).padStart(2, "0")).join(":");
export const isTime = (time) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(time));
export const onHalfHour = (time) => minutesOf(time) % LOCK_MINUTES === 0;
export const lockOverlaps = (a, b) => Math.abs(minutesOf(a) - minutesOf(b)) < LOCK_MINUTES;
export const extraTimesOf = (value) => Array.isArray(value?.extraTimes) ? value.extraTimes.map(String).filter(isTime) : [];

// 店家關閉的時段是否擋到這筆預約。非整點／半點的關閉只代表那個特殊時段不開放；
// 特殊時段是店家特地開的，所以它的前 30 分鐘不受關閉時段影響，再後面的關閉時段仍然有效。
export function closedFor(blocked, startTime, lockTimes) {
  return [...blocked].some((time) => {
    if (time === startTime) return true;
    if (!isTime(time) || !onHalfHour(time)) return false;
    if (!onHalfHour(startTime) && lockOverlaps(time, startTime)) return false;
    return lockTimes.some((lockTime) => lockOverlaps(time, lockTime));
  });
}

// 交易只能逐一讀取文件：列出可能和這些鎖重疊、但開始時間不同的鎖。
// knownTimes 是當天已知的特殊時段與時段鎖，用來得知有哪些非整點／半點的時間。
export function nearbyLockTimes(lockTimes, knownTimes) {
  const offsets = new Set([0, ...[...knownTimes, ...lockTimes].filter(isTime).map((time) => minutesOf(time) % LOCK_MINUTES)]);
  const found = new Set();
  lockTimes.forEach((lockTime) => {
    const base = Math.floor(minutesOf(lockTime) / LOCK_MINUTES) * LOCK_MINUTES;
    offsets.forEach((offset) => [-LOCK_MINUTES, 0, LOCK_MINUTES].forEach((shift) => {
      const point = base + shift + offset;
      if (point >= 0 && point < 1440 && lockOverlaps(timeOf(point), lockTime)) found.add(timeOf(point));
    }));
  });
  lockTimes.forEach((time) => found.delete(time));
  return [...found].sort();
}
