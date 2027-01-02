// 預約前一天的 LINE 提醒（2026-12-09 起；2026-12-21 加上按鈕與員工提醒）。
// 每天固定時間檢查「明天」（台北時間）的「已確認」預約：
//   顧客：收到附「確認會前往／無法前往」按鈕的提醒，按下後會記在預約上，並通知員工（LineWebhook.gs）。
//   員工（店家收件人）：收到明天每一筆預約的提醒。
// 前一天 10 點以後才確認的預約（例如當天預約）：開始前 1 小時送同樣的按鈕卡片（arno 2026-12-22）。
// 同一筆預約只會送一次提醒卡片。
// 第一次使用（或更新後）：在 Apps Script 編輯器手動執行一次 setupLineReminderTrigger()。
const LINE_REMINDER_HOUR = 10; // 台北時間每天 10 點送出隔天的提醒
const STUDIO_ADDRESS = '基隆市中正區義一路 56 號 2 樓';
const LINE_SOON_REMINDER_MINUTES = 60;   // 開始前多久送
const LINE_SOON_CHECK_MINUTES = 10;      // 多久檢查一次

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
  ScriptApp.getProjectTriggers()
    .filter(trigger => trigger.getHandlerFunction() === 'sendSoonLineReminders')
    .forEach(trigger => ScriptApp.deleteTrigger(trigger));
  ScriptApp.newTrigger('sendSoonLineReminders').timeBased().everyMinutes(LINE_SOON_CHECK_MINUTES).create();
  console.log(`已設定：每天台北時間 ${LINE_REMINDER_HOUR} 點送出隔天預約的 LINE 提醒；沒收到前一天提醒的預約，開始前 ${LINE_SOON_REMINDER_MINUTES} 分鐘提醒`);
}

// 前一天沒提醒到的已確認預約（例如當天才預約），開始前 1 小時送卡片。
function sendSoonLineReminders() {
  const token = String(PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN') || '').trim();
  if (!token) return { sent:0 };
  const now = Date.now();
  const date = Utilities.formatDate(new Date(now), 'Asia/Taipei', 'yyyy-MM-dd');
  let sent = 0;
  identityAdminQuery_('bookings', 'preferredDate', date)
    .filter(b => String(b.status || '') === 'confirmed')
    .forEach(b => {
      const start = lineAppointmentStartMs_(b.preferredDate, b.preferredTime);
      if (!start || start <= now || start - now > (LINE_SOON_REMINDER_MINUTES + 5) * 60000) return;
      const to = lineCustomerUserId_(b);
      if (!to) return;
      // 跟前一天提醒用同一個去重 key：前一天送過就不會再送。
      if (lineCustomerNotice_(lineReminderKey_(b, b.preferredDate), to, lineReminderMessage_(b, true), token)) sent++;
    });
  if (sent) console.log(JSON.stringify({ event:'line_soon_reminder_result', date, sent }));
  return { sent };
}

// 手動新增的預約可能綁錯人後改綁，key 帶會員，正確的顧客才收得到提醒。
function lineReminderKey_(b, date) {
  return `sent:${b.id}:reminder:${date}${b.source === 'manual' ? `:${b.ownerUid}` : ''}`;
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
  const props = PropertiesService.getScriptProperties();
  let sent = 0;
  let skipped = 0;
  bookings.forEach(b => {
    const to = lineCustomerUserId_(b);
    if (!to) { skipped++; console.log(JSON.stringify({ event:'line_reminder_no_line', bookingId:b.id, date })); return; }
    const text = lineReminderText_(b);
    if (dryRun) { console.log(`[測試] ${b.customerName || '未命名'} ${b.preferredTime || ''}\n${text}`); return; }
    if (lineCustomerNotice_(lineReminderKey_(b, date), to, lineReminderMessage_(b), token)) sent++;
  });
  const staffSent = lineStaffReminderRun_(bookings, date, token, dryRun, b => props.getProperty(`${lineReminderKey_(b, date)}:recipient:line-customer`) === '1');
  console.log(JSON.stringify({ event:'line_reminder_result', date, confirmed:bookings.length, sent, skipped, staffSent, dryRun:Boolean(dryRun) }));
  return { sent, skipped, staffSent };
}

// 員工提醒：每筆預約一則文字訊息，一次推播最多 5 則（LINE 以「一次推播」計算則數）。
function lineStaffReminderRun_(bookings, date, token, dryRun, reached) {
  const rows = bookings.slice().sort((a, b) => String(a.preferredTime || '').localeCompare(String(b.preferredTime || '')));
  if (!rows.length) return 0;
  if (dryRun) { rows.forEach(b => console.log(`[測試・員工] ${lineStaffReminderText_(b, true)}`)); return 0; }
  let sent = 0;
  for (let i = 0; i < rows.length; i += 5) {
    const chunk = rows.slice(i, i + 5);
    const key = `sent:staff-reminder:${date}:${chunk.map(b => b.id).join(',')}`;
    if (lineNotifyStore_(key, chunk.map(b => ({ type:'text', text:lineStaffReminderText_(b, reached(b)) })), token)) sent++;
  }
  return sent;
}

function lineStaffReminderText_(b, reached) {
  const hasLine = Boolean(lineCustomerUserId_(b));
  return `明天的預約\n\n姓名：${b.customerName || '未命名'}\n手機：${b.customerPhone || '—'}\n${lineBookingLines_(b)}\n\n${hasLine ? (reached ? '顧客已收到提醒，按下按鈕後會再通知你。' : '⚠️ 顧客沒有收到提醒（可能沒加官方帳號好友），請直接聯絡。') : '這位顧客沒有綁定 LINE，收不到提醒，請直接聯絡。'}`;
}

function lineReminderMessage_(b, today) {
  const text = lineReminderText_(b, today);
  return {
    type:'flex',
    altText:`提醒你${today ? '今天' : '明天'} ${b.preferredTime || ''} 的預約`.trim(),
    contents:{
      type:'bubble',
      body:{ type:'box', layout:'vertical', spacing:'md', contents:[
        { type:'text', text:'77waxing', weight:'bold', size:'xl' },
        { type:'text', text, wrap:true, size:'md' },
      ] },
      footer:{ type:'box', layout:'vertical', spacing:'sm', contents:[
        lineReminderButton_(b, 'yes', '確認會前往', 'primary'),
        lineReminderButton_(b, 'no', '無法前往', 'secondary'),
      ] },
    },
  };
}

function lineReminderButton_(b, answer, label, style) {
  return {
    type:'button', style, height:'md', color:style === 'primary' ? '#06C755' : '#E5E5EA',
    action:{ type:'postback', label, displayText:label, data:`a=reminder&r=${answer}&b=${encodeURIComponent(b.id)}` },
  };
}

function lineReminderText_(b, today) {
  const name = String(b.customerName || '').trim() || '你';
  return `${name} 您好，提醒你${today ? '今天' : '明天'}的預約 ♡\n\n${lineBookingLines_(b)}\n地點：${STUDIO_ADDRESS}\n\n施作前注意事項：${WEBSITE_URL}services/\n\n請按下方按鈕告訴我們${today ? '會不會準時到' : '明天會不會到'}，臨時有狀況也可以直接在這裡留言。`;
}
