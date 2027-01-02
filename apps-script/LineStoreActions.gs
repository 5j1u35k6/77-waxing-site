// 店家在 LINE 卡片上直接處理預約（2026-12-22 起），不用進後台。
// 規則跟後台 assets/admin-firebase.js 的 applyBookingAction 一樣：
//   nodeposit：待確認 → 已確認（免定金）
//   deposit：  待確認 → 待付款（依 deposit-rules 算付款期限）
//   paid：     待付款 → 已確認（已收到定金）
//   cancel：   待確認／待付款／已確認 → 已取消（附原因），釋出時段
// 改完狀態會用跟後台一樣的方式通知顧客。只有店家收件人（LINE_STORE_USER_ID＋LINE 登入的管理員）能按。
const STORE_ACTION_ALLOWED = {
  nodeposit:['pending_confirmation'],
  deposit:['pending_confirmation'],
  paid:['pending_payment'],
  cancel:['pending_confirmation', 'pending_payment', 'confirmed'],
};
const STORE_CANCEL_REASONS = {
  conflict:'時段無法安排',
  reschedule:'需要顧客改約',
  safety_or_fit:'服務評估不適合',
};
const STORE_STATUS_TEXT = { pending_confirmation:'待確認', pending_payment:'待付款', confirmed:'已確認', cancelled:'已取消', completed:'已完成', no_show:'未到' };

// 新預約時傳給店家的卡片。卡片一律不放後台連結（店家 2026-12-31）。
function lineStoreBookingCard_(b, friend) {
  return {
    type:'flex',
    altText:`新預約待確認：${b.customerName || '未命名'} ${displayDate_(b.preferredDate)} ${b.preferredTime || ''}`.trim(),
    contents:{
      type:'bubble',
      body:{ type:'box', layout:'vertical', spacing:'md', contents:[
        { type:'text', text:'新預約待確認', weight:'bold', size:'xl' },
        { type:'text', text:lineStoreDetailText_(b), wrap:true, size:'sm' },
      ].concat(friend === 'not_friend' ? [{ type:'text', text:'⚠️ 顧客還沒加官方帳號好友，收不到 LINE 通知，請自行聯絡。', wrap:true, size:'sm', weight:'bold', color:'#B3261E' }] : []) },
      footer:{ type:'box', layout:'vertical', spacing:'sm', contents:[
        lineStoreButton_(b, 'nodeposit', '確認預約（免定金）', 'primary', '#06C755'),
        lineStoreButton_(b, 'deposit', '確認＋收定金', 'primary', '#8C6A4F'),
        lineStoreButton_(b, 'reject', '婉拒', 'secondary'),
      ] },
    },
  };
}

function lineStoreDetailText_(b) {
  const note = lineNoteWithoutIntake_(b);
  const intake = lineIntakeText_(b);
  const health = [b.customerPregnancy ? `懷孕：${LINE_PREGNANCY_TEXT[b.customerPregnancy] || b.customerPregnancy}` : '', b.customerPeriodOnDay ? `當天生理期：${({ no:'不會', maybe:'可能會', unsure:'不確定' })[b.customerPeriodOnDay] || b.customerPeriodOnDay}` : ''].filter(Boolean).join('｜');
  return [
    `姓名：${b.customerName || '未命名'}`,
    `手機：${b.customerPhone || '—'}`,
    b.transferLast5 ? `匯款後五碼：${b.transferLast5}` : '',
    health,
    b.customerLastPeriodDate ? `上次例假：${displayDate_(b.customerLastPeriodDate)}${linePeriodRisk_(b) ? '（⚠ 預約日在例假前後 5 天內）' : ''}` : '',
    lineBookingLines_(b),
    b.isFirstVisit === true ? '首次來店' : '',
    note ? `備註：\n${note.slice(0, 500)}` : '',
    intake ? `\n${intake}` : '',
  ].filter(Boolean).join('\n');
}

// 例假日 D-5～D+5 是高風險（預約表單也用同樣規則提醒顧客）。
function linePeriodRisk_(b) {
  const period = lineAppointmentStartMs_(b.customerLastPeriodDate, '00:00');
  const day = lineAppointmentStartMs_(b.preferredDate, '00:00');
  if (!period || !day) return false;
  return Math.abs(Math.round((day - period) / 86400000)) <= 5;
}

function lineStoreButton_(b, action, label, style, color) {
  const button = { type:'button', style, height:'sm', action:{ type:'postback', label, displayText:label, data:`a=store&do=${action}&b=${encodeURIComponent(b.id)}` } };
  if (color) button.color = color;
  return button;
}

function lineStoreReasonCard_(b) {
  return {
    type:'flex',
    altText:'請選擇婉拒／取消原因',
    contents:{
      type:'bubble',
      body:{ type:'box', layout:'vertical', spacing:'sm', contents:[
        { type:'text', text:'選擇原因', weight:'bold', size:'lg' },
        { type:'text', text:`${b.customerName || '未命名'}｜${displayDate_(b.preferredDate)} ${b.preferredTime || ''}\n顧客會收到這個原因的取消通知。\n要填其他原因，請到管理後台取消。`, wrap:true, size:'sm' },
      ] },
      footer:{ type:'box', layout:'vertical', spacing:'sm', contents:Object.keys(STORE_CANCEL_REASONS).map(code =>
        ({ type:'button', style:'secondary', height:'sm', action:{ type:'postback', label:STORE_CANCEL_REASONS[code], displayText:`取消：${STORE_CANCEL_REASONS[code]}`, data:`a=store&do=cancel&r=${code}&b=${encodeURIComponent(b.id)}` } })
      ) },
    },
  };
}

function linePaymentCard_(b, notified) {
  const title = notified ? '已通知顧客付定金' : '顧客沒有收到定金通知';
  return {
    type:'flex',
    altText:title,
    contents:{
      type:'bubble',
      body:{ type:'box', layout:'vertical', spacing:'sm', contents:[
        { type:'text', text:notified ? `${title} ✓` : `⚠️ ${title}`, weight:'bold', size:'lg', wrap:true },
        { type:'text', text:`${b.customerName || '未命名'}｜${displayDate_(b.preferredDate)} ${b.preferredTime || ''}\n定金 NT$${b.depositAmount}，期限 ${depositDueText_(b.depositDueAtMs)}\n${notified ? '' : '顧客沒加官方帳號好友或沒綁定 LINE，請自行聯絡付款，逾期會自動取消。\n'}收到款項後按下方按鈕。`, wrap:true, size:'sm' },
      ] },
      footer:{ type:'box', layout:'vertical', spacing:'sm', contents:[
        lineStoreButton_(b, 'paid', '已收到定金', 'primary', '#06C755'),
        lineStoreButton_(b, 'reject', '取消預約', 'secondary'),
      ] },
    },
  };
}

function lineStoreActionPostback_(event, userId, data, token) {
  if (lineStoreUserIds_().indexOf(userId) < 0) return lineReply_(event.replyToken, '只有店家可以操作這張卡片。', token);
  const raw = lineBookingRaw_(data.b);
  if (!raw) return lineReply_(event.replyToken, '找不到這筆預約，可能已被刪除。', token);
  const b = Object.assign({ id:data.b }, identityDecodeMap_(raw.fields || {}));
  const status = String(b.status || '');
  if (data.do === 'reject') {
    if (STORE_ACTION_ALLOWED.cancel.indexOf(status) < 0) return lineReply_(event.replyToken, lineStoreDoneText_(b), token);
    return lineReply_(event.replyToken, lineStoreReasonCard_(b), token);
  }
  if (!STORE_ACTION_ALLOWED[data.do]) return;
  if (STORE_ACTION_ALLOWED[data.do].indexOf(status) < 0) return lineReply_(event.replyToken, lineStoreDoneText_(b), token);
  if (data.do === 'cancel' && !STORE_CANCEL_REASONS[data.r]) return;
  let updated;
  try {
    updated = lineApplyStoreAction_(raw, b, data.do, data.r, userId);
  } catch (error) {
    const message = String(error && error.message || error);
    console.warn(JSON.stringify({ event:'line_store_action_failed', bookingId:b.id, action:data.do, message }));
    return lineReply_(event.replyToken, message.indexOf('lock_conflict') >= 0
      ? '這個時段已經被其他預約佔用，請到後台處理。'
      : '剛好有人同時修改了這筆預約，請再按一次或到後台確認。', token);
  }
  const settings = identityAdminGetDoc_('settings', 'general') || {};
  const key = dispatchKey_(b.id, updated.status, updated.depositAmount);
  const props = PropertiesService.getScriptProperties();
  let notified = props.getProperty(key) === '1';
  if (!notified && lineNotifyBooking_(updated, settings, key, true)) { props.setProperty(key, '1'); notified = true; }
  // 後台分頁開著時會同時送同一筆通知；那邊已經送出或正在送，就不能跟店家說顧客沒收到。
  if (!notified) notified = /^(1$|sending:)/.test(String(props.getProperty(`${key}:recipient:line-customer`) || ''));
  const who = `${updated.customerName || '顧客'}｜${displayDate_(updated.preferredDate)} ${updated.preferredTime || ''}`;
  const tail = notified ? '已用 LINE 通知顧客。' : '⚠️ 顧客沒有收到 LINE 通知（沒加官方帳號好友或沒綁定 LINE），請自行聯絡。';
  if (data.do === 'deposit') return lineReply_(event.replyToken, linePaymentCard_(updated, notified), token);
  if (data.do === 'cancel') return lineReply_(event.replyToken, `已取消（${STORE_CANCEL_REASONS[data.r]}）\n${who}\n${tail}`, token);
  return lineReply_(event.replyToken, `已確認 ✓\n${who}\n${tail}`, token);
}

function lineStoreDoneText_(b) {
  return `這筆預約已經處理過了，目前狀態：${STORE_STATUS_TEXT[b.status] || b.status || '—'}。`;
}

function lineBookingRaw_(id) {
  const response = identityAdminFetch_(`${FIRESTORE_ADMIN_BASE}/bookings/${encodeURIComponent(id)}`, { method:'get' });
  const code = response.getResponseCode();
  if (code === 404) return null;
  if (code !== 200) throw new Error(`firestore_admin_get_${code}`);
  return JSON.parse(response.getContentText() || '{}');
}

// 用文件 updateTime 當前提寫入，避免蓋掉後台同時做的修改。
function lineApplyStoreAction_(raw, b, action, reasonCode, staffUserId) {
  const now = Date.now();
  const stamp = new Date(now).toISOString();
  const updates = {};
  let confirmLocks = false;
  let releaseLocks = false;
  if (action === 'nodeposit') {
    Object.assign(updates, { status:'confirmed', depositRequired:false });
    confirmLocks = true;
  } else if (action === 'deposit') {
    const settings = identityAdminGetDoc_('settings', 'general') || {};
    const amount = storeValidDeposit_(b.depositAmount) ? Number(b.depositAmount) : storeValidDeposit_(settings.depositAmount) ? Number(settings.depositAmount) : DEPOSIT_DEFAULT_AMOUNT;
    Object.assign(updates, { status:'pending_payment', depositRequired:true, depositAmount:amount, depositRequestedAtMs:now, depositDueAtMs:storeDepositDueAtMs_(now, raw.createTime, b.preferredDate, b.preferredTime) });
    confirmLocks = true;
  } else if (action === 'paid') {
    Object.assign(updates, { status:'confirmed', paymentStatus:'paid' });
    confirmLocks = true;
  } else if (action === 'cancel') {
    Object.assign(updates, { status:'cancelled', rejectionReasonCode:reasonCode, rejectionPublicReason:rejectionText_({ rejectionReasonCode:reasonCode }), cancelledBy:'admin_line' });
    releaseLocks = true;
  }
  const lockIds = Array.from(new Set(Array.isArray(b.lockIds) ? b.lockIds : []));
  const locks = lockIds.map(id => ({ id, doc:identityAdminGetDoc_('availabilityLocks', id) }));
  locks.forEach(lock => { lock.owned = Boolean(lock.doc && lock.doc.bookingId === b.id); });
  if (confirmLocks && (!locks.length || locks.some(lock => !lock.owned))) throw new Error('lock_conflict');

  const fields = {};
  Object.keys(updates).forEach(key => { fields[key] = identityEncodeValue_(updates[key]); });
  fields.updatedAt = { timestampValue:stamp };
  if (action === 'cancel') fields.cancelledAt = { timestampValue:stamp };
  const masks = Object.keys(fields).map(key => `updateMask.fieldPaths=${encodeURIComponent(key)}`).join('&');
  const relative = String(raw.name).split('/documents/')[1];
  const url = `${FIRESTORE_ADMIN_BASE}/${relative.split('/').map(encodeURIComponent).join('/')}?${masks}&currentDocument.updateTime=${encodeURIComponent(raw.updateTime)}`;
  const response = identityAdminFetch_(url, { method:'patch', contentType:'application/json', payload:JSON.stringify({ fields }) });
  const code = response.getResponseCode();
  if (code < 200 || code >= 300) throw new Error(`booking_changed_or_patch_failed_${code}`);

  if (confirmLocks) locks.forEach(lock => identityAdminPatchDoc_('availabilityLocks', lock.id, { state:'confirmed' }));
  if (releaseLocks) locks.filter(lock => lock.owned).forEach(lock => identityAdminDeleteDoc_('availabilityLocks', lock.id));
  console.log(JSON.stringify({ event:'line_store_action', bookingId:b.id, action, status:updates.status }));
  return Object.assign({}, b, updates);
}

function storeValidDeposit_(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 100000;
}

// 與 assets/deposit-rules.js 的 depositDueAtMs 相同規則：
// 當天預約，或晚上 10 點後才預約隔天：1 小時；其他 6 小時；不超過預約開始時間。
function storeDepositDueAtMs_(requestedAtMs, createTime, preferredDate, preferredTime) {
  const HOUR = 3600000;
  const createdAtMs = createTime ? Date.parse(createTime) : NaN;
  let hours = 6;
  if (isFinite(createdAtMs)) {
    const createdDate = Utilities.formatDate(new Date(createdAtMs), 'Asia/Taipei', 'yyyy-MM-dd');
    const createdHour = Number(Utilities.formatDate(new Date(createdAtMs), 'Asia/Taipei', 'H'));
    const nextDate = Utilities.formatDate(new Date(createdAtMs + 24 * HOUR), 'Asia/Taipei', 'yyyy-MM-dd');
    if (createdDate === preferredDate || (createdHour >= 22 && nextDate === preferredDate)) hours = 1;
  }
  const due = requestedAtMs + hours * HOUR;
  const start = lineAppointmentStartMs_(preferredDate, preferredTime);
  return start && start > requestedAtMs ? Math.min(due, start) : due;
}

function lineAppointmentStartMs_(preferredDate, preferredTime) {
  const date = String(preferredDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const time = String(preferredTime || '').match(/^(\d{2}):(\d{2})/);
  if (!date || !time) return null;
  return Date.UTC(Number(date[1]), Number(date[2]) - 1, Number(date[3]), Number(time[1]), Number(time[2])) - 8 * 3600000;
}
