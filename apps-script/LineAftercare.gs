// 施作後的 LINE 提醒（arno 2026-12-24）。只送後台已標為「完成」的預約，每天固定時間檢查：
// 【熱蠟】隔天：問皮膚狀況（附「皮膚沒問題／有紅腫不舒服」按鈕），並寫明推算出的去角質日期。
// 【熱蠟】推算出的週三或週日當天：提醒可以去角質。顧客回報不舒服就不送這張。
// 【熱蠟、臉部保養】滿 4 週：提醒可以回除（4–6 週）／回來保養。之後已經有同類預約的顧客不送。
//   臉部保養＝肌膚管理（臉部保養）分類，不含臉部鬆筋與背、臀等身體項目。
// 去角質固定在週三、週日，每週一到兩次。第一次是施作後至少隔 2 天的第一個週三或週日：
//   週六、日、一施作 → 週三；週二、三、四、五施作 → 週日。
// 顧客按按鈕後會記在預約上（aftercareResponse）；回報不舒服時通知員工。
// 第一次使用（或更新後）：在 Apps Script 編輯器手動執行一次 setupLineAftercareTrigger()。
const LINE_AFTERCARE_HOUR = 11;              // 台北時間每天 11 點（跟 10 點的預約提醒錯開）
const LINE_EXFOLIATION_WEEKDAYS = [3, 0];    // 週三、週日
const LINE_EXFOLIATION_MIN_DAYS = 2;         // 施作後至少隔幾天
const LINE_EXFOLIATION_MAX_DAYS = 5;         // 依上面規則，最晚是施作後第 5 天（週二施作 → 週日）
const LINE_RETURN_DAYS = 28;                 // 滿 4 週提醒回訪
const LINE_REWAX_LAST_DAYS = 42;             // 熱蠟 6 週內回除
const LINE_DAY_MS = 86400000;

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
  console.log(`已設定：每天台北時間 ${LINE_AFTERCARE_HOUR} 點送出施作後的關心、去角質與回訪提醒`);
}

function lineAftercareRun_(dryRun) {
  const token = String(PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN') || '').trim();
  if (!token && !dryRun) {
    console.warn(JSON.stringify({ event:'line_aftercare_skipped', reason:'no_token' }));
    return { sent:0 };
  }
  const now = Date.now();
  const today = lineTaipeiDate_(now);
  let sent = lineAftercareSend_(lineTaipeiDate_(now - LINE_DAY_MS), 'check', lineAftercareCheckMessage_, token, dryRun);
  for (let day = LINE_EXFOLIATION_MIN_DAYS; day <= LINE_EXFOLIATION_MAX_DAYS; day++) {
    const treated = lineTaipeiDate_(now - day * LINE_DAY_MS);
    if (lineTaipeiDate_(lineExfoliationMs_(treated)) !== today) continue;
    sent += lineAftercareSend_(treated, 'exfoliate', lineExfoliationMessage_, token, dryRun);
  }
  sent += lineReturnSend_(lineTaipeiDate_(now - LINE_RETURN_DAYS * LINE_DAY_MS), token, dryRun);
  console.log(JSON.stringify({ event:'line_aftercare_result', today, sent, dryRun:Boolean(dryRun) }));
  return { sent };
}

// 把某一天已完成的預約依顧客分組，只留有指定類別（wax／face）的預約。
function lineCompletedByCustomer_(treated, kinds) {
  const byCustomer = {};
  identityAdminQuery_('bookings', 'preferredDate', treated)
    .filter(b => String(b.status || '') === 'completed' && lineServiceKinds_(b).some(kind => kinds.indexOf(kind) >= 0))
    .forEach(b => {
      const to = lineCustomerUserId_(b);
      if (!to) { console.log(JSON.stringify({ event:'line_aftercare_no_line', bookingId:b.id, treated })); return; }
      (byCustomer[to] = byCustomer[to] || []).push(b);
    });
  return byCustomer;
}

// 用顧客＋施作日去重：重跑、或同一天有多筆預約，同一種提醒都只送一張。
function lineAftercarePush_(to, b, kind, message, token, dryRun) {
  if (dryRun) { console.log(`[測試] ${b.customerName || '未命名'}（${b.preferredDate} 施作）\n${message.contents.body.contents[1].text}`); return 0; }
  return lineNotice_(`sent:aftercare:${to}:${b.preferredDate}:${kind}`, 'line-customer', to, message, token) ? 1 : 0;
}

function lineAftercareSend_(treated, kind, buildMessage, token, dryRun) {
  const byCustomer = lineCompletedByCustomer_(treated, ['wax']);
  let sent = 0;
  Object.keys(byCustomer).forEach(to => {
    const rows = byCustomer[to];
    if (kind === 'exfoliate' && rows.some(b => b.aftercareResponse === 'issue')) return;
    sent += lineAftercarePush_(to, rows[0], kind, buildMessage(rows[0]), token, dryRun);
  });
  return sent;
}

// 滿 4 週的回訪提醒；同一天做了熱蠟和臉部保養，合併成一張。
function lineReturnSend_(treated, token, dryRun) {
  const byCustomer = lineCompletedByCustomer_(treated, ['wax', 'face']);
  let sent = 0;
  Object.keys(byCustomer).forEach(to => {
    const rows = byCustomer[to];
    const booked = {};
    const owners = rows.map(b => String(b.ownerUid)).filter((uid, index, all) => all.indexOf(uid) === index);
    owners.forEach(uid => identityAdminQuery_('bookings', 'ownerUid', uid)
      .filter(b => String(b.preferredDate || '') > treated && ['pending_confirmation', 'pending_payment', 'confirmed', 'completed'].indexOf(String(b.status || '')) >= 0)
      .forEach(b => lineServiceKinds_(b).forEach(kind => { booked[kind] = true; })));
    const kinds = ['wax', 'face'].filter(kind => !booked[kind] && rows.some(b => lineServiceKinds_(b).indexOf(kind) >= 0));
    if (!kinds.length) return;
    sent += lineAftercarePush_(to, rows[0], 'return', lineReturnMessage_(rows[0], kinds), token, dryRun);
  });
  return sent;
}

// 這筆預約包含哪些類別。serviceName 例：「女士熱蠟｜全腿 + 腋下、肌膚管理｜原液保養」，加購寫在備註。
function lineServiceKinds_(b) {
  const care = globalThis.WaxingServiceCare;
  const kinds = {};
  const mark = (category, item, guides) => {
    const ids = guides.map(guide => guide.id);
    if (ids.indexOf('wax') >= 0) kinds.wax = true;
    else if (/肌膚|臉部保養/.test(category) && ids.indexOf('massage') < 0 && !/背|臀|屁|胸|肩頸/.test(item)) kinds.face = true;
  };
  String(b.serviceName || '').split(/、(?=[^｜|、]+[｜|])/).forEach(part => {
    const index = part.search(/[｜|]/);
    const category = index < 0 ? '' : part.slice(0, index).trim();
    part.slice(index + 1).split(' + ').forEach(item => mark(category, item, care.forBooking({ serviceName:category ? `${category}｜${item}` : item })));
  });
  mark('', '', care.forBooking({ note:b.note }));
  return Object.keys(kinds);
}

function lineTaipeiDate_(ms) {
  return Utilities.formatDate(new Date(ms), 'Asia/Taipei', 'yyyy-MM-dd');
}

// 施作後至少隔 2 天的第一個週三或週日（台北時間 0 點）。
function lineExfoliationMs_(treated) {
  let ms = lineAppointmentStartMs_(treated, '00:00') + LINE_EXFOLIATION_MIN_DAYS * LINE_DAY_MS;
  while (LINE_EXFOLIATION_WEEKDAYS.indexOf(lineTaipeiWeekday_(ms)) < 0) ms += LINE_DAY_MS;
  return ms;
}

function lineTaipeiWeekday_(ms) {
  return new Date(ms + 8 * 3600000).getUTCDay();
}

// 例如「週三（12/30）」
function lineExfoliationLabel_(b) {
  const ms = lineExfoliationMs_(b.preferredDate);
  return `週${'日一二三四五六'[lineTaipeiWeekday_(ms)]}（${Utilities.formatDate(new Date(ms), 'Asia/Taipei', 'M/d')}）`;
}

function lineAftercareName_(b) {
  return String(b.customerName || '').trim() || '你';
}

function lineAftercareCheckMessage_(b) {
  return lineAftercareCard_('熱蠟後的皮膚還好嗎？',
    `${lineAftercareName_(b)} 您好，昨天除毛後，皮膚狀況還好嗎？\n\n如果皮膚沒有問題，${lineExfoliationLabel_(b)}可以開始去角質。在那之前先不用去角質，做好保濕就好。\n\n之後每週去角質一到兩次，固定在週三和週日，這樣就不用記什麼時候要做 ♡\n\n請按下方按鈕告訴我們皮膚狀況。`,
    [
      lineAftercareButton_(b, 'ok', '皮膚沒問題', 'primary', '#06C755'),
      lineAftercareButton_(b, 'issue', '有紅腫或不舒服', 'secondary', '#E5E5EA'),
    ]);
}

function lineExfoliationMessage_(b) {
  return lineAftercareCard_('今天可以去角質了',
    `${lineAftercareName_(b)} 您好，今天是${lineExfoliationLabel_(b)}，皮膚沒有問題的話，可以溫和去角質了。做完記得擦保濕乳液。\n\n之後每週一到兩次，固定在週三和週日就可以。\n\n如果有傷口、紅腫或刺痛，先不要去角質，直接在這裡留言告訴我們。`);
}

function lineReturnMessage_(b, kinds) {
  const day = days => Utilities.formatDate(new Date(lineAppointmentStartMs_(b.preferredDate, '00:00') + days * LINE_DAY_MS), 'Asia/Taipei', 'M/d');
  const wax = `距離上次除毛滿 4 週了。除毛後 4–6 週就可以回除，建議安排在 ${day(LINE_RETURN_DAYS)}–${day(LINE_REWAX_LAST_DAYS)} 之間。`;
  const face = '距離上次臉部保養滿 4 週了，可以安排下一次保養。';
  const title = kinds.length > 1 ? '可以回除和保養了' : kinds[0] === 'wax' ? '可以回除了' : '該回來保養了';
  const lines = kinds.length > 1 ? `${wax}\n\n臉部保養也滿 4 週了，可以一起安排。` : kinds[0] === 'wax' ? wax : face;
  return lineAftercareCard_(title,
    `${lineAftercareName_(b)} 您好，${lines}\n\n按下方按鈕就能選時段，有問題也可以直接在這裡留言 ♡`,
    [{ type:'button', style:'primary', height:'md', color:'#8C6A4F', action:{ type:'uri', label:'預約時段', uri:`${WEBSITE_URL}booking/` } }]);
}

function lineAftercareCard_(title, text, buttons) {
  const contents = {
    type:'bubble',
    body:{ type:'box', layout:'vertical', spacing:'md', contents:[
      { type:'text', text:title, weight:'bold', size:'xl', wrap:true },
      { type:'text', text, wrap:true, size:'md' },
    ] },
  };
  if (buttons) contents.footer = { type:'box', layout:'vertical', spacing:'sm', contents:buttons };
  return { type:'flex', altText:title, contents };
}

function lineAftercareButton_(b, answer, label, style, color) {
  return {
    type:'button', style, height:'md', color,
    action:{ type:'postback', label, displayText:label, data:`a=aftercare&r=${answer}&b=${encodeURIComponent(b.id)}` },
  };
}

// 顧客按下皮膚狀況按鈕（由 LineWebhook.gs 呼叫）。
function lineAftercarePostback_(event, userId, data, token) {
  if (!data.b || ['ok', 'issue'].indexOf(data.r) < 0) return;
  const booking = identityAdminGetDoc_('bookings', data.b);
  if (!booking || lineCustomerUserId_(booking) !== userId) {
    return lineReply_(event.replyToken, '找不到這筆預約，請直接在這裡留言，我們會協助你。', token);
  }
  booking.id = data.b;
  const changed = booking.aftercareResponse !== data.r;
  if (changed) identityAdminPatchDoc_('bookings', data.b, { aftercareResponse:data.r, aftercareRespondedAt:new Date().toISOString() });
  lineReply_(event.replyToken, data.r === 'ok'
    ? `太好了 ♡ ${lineExfoliationLabel_(booking)}可以開始去角質，之後每週一到兩次，固定在週三和週日。`
    : '收到，先不要去角質，也避免摩擦和刺激性的保養品。請在這裡留言說明狀況，方便的話附上照片，我們會再回覆你。\n\n如果紅腫、疼痛持續或變嚴重，請先看醫師。', token);
  if (!changed || data.r !== 'issue') return;
  const text = `⚠ 顧客回報除毛後皮膚不舒服\n\n姓名：${booking.customerName || '未命名'}\n手機：${booking.customerPhone || '—'}\n${lineBookingLines_(booking)}\n\n${LINE_RELAY_HINT}`;
  lineNotifyStore_('', text, token, [lineRelayFor_(booking, userId)]);
}
