// 熱蠟施作後的 LINE 去角質提醒（arno 2026-12-24）。
// 每天固定時間檢查「昨天」與「前天」（台北時間）施作、且後台已標為「完成」的熱蠟預約，各送一張卡片給顧客。
//   施作當天不算：隔天一張、後天一張。未到、取消、還沒按「完成」的預約都不送。
//   同一位顧客同一天有多筆熱蠟預約，也只會收到一張。
// 卡片內容要跟網站的施作後說明一致（ServiceCare.gs 熱蠟 after），改日期時兩邊一起改。
// 第一次使用（或更新後）：在 Apps Script 編輯器手動執行一次 setupLineAftercareTrigger()。
const LINE_AFTERCARE_HOUR = 11;              // 台北時間每天 11 點（跟 10 點的預約提醒錯開）
const LINE_AFTERCARE_DAYS = [1, 2];          // 施作後第幾天送
const LINE_EXFOLIATION_START_DAY = 3;        // 施作後第幾天起可以溫和去角質

function sendLineAftercare() {
  return lineAftercareRun_(false);
}

// 只列出今天會送給哪些顧客，不會真的送出。
function testLineAftercare() {
  return lineAftercareRun_(true);
}

function setupLineAftercareTrigger() {
  ScriptApp.getProjectTriggers()
    .filter(trigger => trigger.getHandlerFunction() === 'sendLineAftercare')
    .forEach(trigger => ScriptApp.deleteTrigger(trigger));
  ScriptApp.newTrigger('sendLineAftercare')
    .timeBased()
    .everyDays(1)
    .atHour(LINE_AFTERCARE_HOUR)
    .inTimezone('Asia/Taipei')
    .create();
  console.log(`已設定：每天台北時間 ${LINE_AFTERCARE_HOUR} 點送出熱蠟施作後的去角質提醒`);
}

function lineAftercareRun_(dryRun) {
  const token = String(PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN') || '').trim();
  if (!token && !dryRun) {
    console.warn(JSON.stringify({ event:'line_aftercare_skipped', reason:'no_token' }));
    return { sent:0, skipped:0 };
  }
  let sent = 0;
  let skipped = 0;
  LINE_AFTERCARE_DAYS.forEach(day => {
    const date = lineTaipeiDate_(Date.now() - day * 86400000);
    const handled = {};
    identityAdminQuery_('bookings', 'preferredDate', date)
      .filter(b => String(b.status || '') === 'completed' && lineIsWaxBooking_(b))
      .forEach(b => {
        const to = lineCustomerUserId_(b);
        if (!to) { skipped++; console.log(JSON.stringify({ event:'line_aftercare_no_line', bookingId:b.id, date })); return; }
        if (handled[to]) return;
        handled[to] = true;
        if (dryRun) { console.log(`[測試] ${b.customerName || '未命名'}（${date} 施作，第 ${day} 天）\n${lineAftercareText_(b, day)}`); return; }
        // 用顧客＋施作日去重，不用預約編號，重跑或同一天多筆預約都不會重複送。
        if (lineNotice_(`sent:aftercare:${to}:${date}:day${day}`, 'line-customer', to, lineAftercareMessage_(b, day), token)) sent++;
      });
  });
  console.log(JSON.stringify({ event:'line_aftercare_result', sent, skipped, dryRun:Boolean(dryRun) }));
  return { sent, skipped };
}

function lineIsWaxBooking_(b) {
  return globalThis.WaxingServiceCare.forBooking(b).some(guide => guide.id === 'wax');
}

function lineTaipeiDate_(ms) {
  return Utilities.formatDate(new Date(ms), 'Asia/Taipei', 'yyyy-MM-dd');
}

function lineAftercareMessage_(b, day) {
  return {
    type:'flex',
    altText:'熱蠟後的去角質提醒',
    contents:{
      type:'bubble',
      body:{ type:'box', layout:'vertical', spacing:'md', contents:[
        { type:'text', text:'熱蠟後的去角質提醒', weight:'bold', size:'xl', wrap:true },
        { type:'text', text:lineAftercareText_(b, day), wrap:true, size:'md' },
      ] },
      footer:{ type:'box', layout:'vertical', spacing:'sm', contents:[
        { type:'button', style:'primary', height:'md', color:'#8C6A4F', action:{ type:'uri', label:'看完整照護說明', uri:`${WEBSITE_URL}services/${/男[士仕性]?熱蠟/.test(String(b.serviceName || '')) ? 'men-waxing' : 'women-waxing'}/` } },
      ] },
    },
  };
}

function lineAftercareText_(b, day) {
  const name = String(b.customerName || '').trim() || '你';
  const treatedAt = lineAppointmentStartMs_(b.preferredDate, '00:00');
  const start = Utilities.formatDate(new Date(treatedAt + LINE_EXFOLIATION_START_DAY * 86400000), 'Asia/Taipei', 'M/d');
  const when = LINE_EXFOLIATION_START_DAY - day === 1 ? `明天（${start}）` : `${start} `;
  const today = day === 1
    ? '今天先不用去角質，洗完澡擦不含美白、酸類成分的保濕乳液就好。'
    : '今天再休息一天，記得繼續保濕。';
  return `${name} 您好，${today}\n\n如果皮膚沒有不舒服，${when}起可以開始溫和去角質，每週 1–2 次，減少毛髮長不出來、悶在皮膚裡的情形。\n\n有傷口、紅腫或刺痛就先暫停，直接在這裡留言告訴我們。`;
}
