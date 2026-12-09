// 預約前一天的 LINE 提醒（2026-12-09 起）。
// 每天固定時間檢查「明天」（台北時間）的預約，只提醒狀態為「已確認」的顧客。
// 只傳給顧客，不傳給店家；同一筆預約、同一天只會送一次。
// 第一次使用：在 Apps Script 編輯器手動執行一次 setupLineReminderTrigger()。
const LINE_REMINDER_HOUR = 10; // 台北時間每天 10 點送出隔天的提醒
const STUDIO_ADDRESS = '基隆市中正區義一路 56 號 2 樓';

function sendTomorrowLineReminders() {
  return lineReminderRun_(false);
}

// 只列出明天會提醒哪些預約，不會真的送出。
function testTomorrowLineReminders() {
  return lineReminderRun_(true);
}

function setupLineReminderTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(trigger => trigger.getHandlerFunction() === 'sendTomorrowLineReminders')
    .forEach(trigger => ScriptApp.deleteTrigger(trigger));
  ScriptApp.newTrigger('sendTomorrowLineReminders')
    .timeBased()
    .everyDays(1)
    .atHour(LINE_REMINDER_HOUR)
    .inTimezone('Asia/Taipei')
    .create();
  console.log(`已設定：每天台北時間 ${LINE_REMINDER_HOUR} 點送出隔天預約的 LINE 提醒`);
}

function lineReminderRun_(dryRun) {
  const token = String(PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN') || '').trim();
  if (!token && !dryRun) {
    console.warn(JSON.stringify({ event:'line_reminder_skipped', reason:'no_token' }));
    return { sent:0, skipped:0 };
  }
  const date = Utilities.formatDate(new Date(Date.now() + 24 * 60 * 60 * 1000), 'Asia/Taipei', 'yyyy-MM-dd');
  const bookings = identityAdminQuery_('bookings', 'preferredDate', date)
    .filter(b => String(b.status || '') === 'confirmed');
  let sent = 0;
  let skipped = 0;
  bookings.forEach(b => {
    const to = lineCustomerUserId_(b);
    if (!to) { skipped++; console.log(JSON.stringify({ event:'line_reminder_no_line', bookingId:b.id, date })); return; }
    const text = lineReminderText_(b);
    if (dryRun) { console.log(`[測試] ${b.customerName || '未命名'} ${b.preferredTime || ''}\n${text}`); return; }
    if (lineNotice_(`sent:${b.id}:reminder:${date}`, 'line-customer', to, text, token)) sent++;
  });
  console.log(JSON.stringify({ event:'line_reminder_result', date, confirmed:bookings.length, sent, skipped, dryRun:Boolean(dryRun) }));
  return { sent, skipped };
}

function lineReminderText_(b) {
  const name = String(b.customerName || '').trim() || '你';
  return `${name} 您好，提醒你明天的預約 ♡\n\n${lineBookingLines_(b)}\n地點：${STUDIO_ADDRESS}\n\n施作前注意事項：${WEBSITE_URL}services/\n\n如果臨時有狀況，直接在這裡回覆訊息就可以了。明天見！`;
}
