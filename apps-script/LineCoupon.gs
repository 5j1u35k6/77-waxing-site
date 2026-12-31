// 後台「顧客資料 → 生日篩選」派發壽星優惠券（arno 2026-12-31）。
// coupon_check：查每位顧客目前能不能收到官方帳號訊息。
// coupon_send： 把店家選好的優惠券用 LINE 卡片傳給勾選的顧客，並記在 customers/coupon_<requestId>。
// 只有後台管理員能呼叫；收件人由伺服器依會員 uid 查 LINE userId，不接受網頁直接指定。
// 對沒加好友或已封鎖的人推播，LINE 一樣回 200，所以送出前一定先用「取得個人資料」確認。
// 每位收件人帶固定的 X-Line-Retry-Key：連線中斷後用同一個 requestId 再送，LINE 不會重複傳。
const LINE_PROFILE_URL = 'https://api.line.me/v2/bot/profile/';
const COUPON_KIND = 'customer_coupon';
const COUPON_MAX_ROWS = 10;
const COUPON_MAX_RECIPIENTS = 20;
const COUPON_MAX_CHECK = 100;
const COUPON_UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/;

function routeCouponPost_(payload) {
  const action = String(payload.action || '');
  if (action !== 'coupon_check' && action !== 'coupon_send') return null;
  const messages = {
    admin_required:'請以管理員帳號重新登入。',
    line_not_ready:'LINE 官方帳號尚未設定完成，請聯絡網站管理人員。',
    invalid_coupon:'優惠券內容有誤，請檢查項目、金額與使用期限。',
    invalid_recipient:'收件顧客資料有誤，請重新整理後再試。',
  };
  try {
    const uid = recordAdmin_(payload);
    const token = String(PropertiesService.getScriptProperties().getProperty('LINE_CHANNEL_ACCESS_TOKEN') || '').trim();
    if (!token) throw new Error('line_not_ready');
    const result = action === 'coupon_check' ? couponCheck_(payload, token) : couponSend_(payload, uid, token);
    return json_(Object.assign({ ok:true, service:'coupon-v1' }, result));
  } catch (error) {
    const code = String(error && error.message || error);
    console.error(JSON.stringify({ event:'coupon_failed', action, message:code }));
    const known = /^firebase_/.test(code) ? 'admin_required' : messages[code] ? code : 'coupon_failed';
    return json_({ ok:false, service:'coupon-v1', code:known, message:messages[known] || '目前無法處理，請稍後再試。' });
  }
}

function couponCheck_(payload, token) {
  const uids = (Array.isArray(payload.uids) ? payload.uids : []).map(String);
  if (!uids.length || uids.length > COUPON_MAX_CHECK) throw new Error('invalid_recipient');
  const states = couponStates_(uids, token);
  const out = {};
  uids.forEach((uid, index) => { out[uid] = states[index].state; });
  return { states:out };
}

// ready：可以收到；not_friend：沒加好友或已封鎖；no_line：沒有綁定 LINE；unknown：LINE 暫時沒有回應。
function couponStates_(uids, token) {
  const rows = uids.map(couponRecipient_);
  const linked = rows.filter(row => row.to);
  if (!linked.length) return rows;
  const responses = UrlFetchApp.fetchAll(linked.map(row => ({
    url:LINE_PROFILE_URL + row.to, method:'get', headers:{ Authorization:'Bearer ' + token }, muteHttpExceptions:true,
  })));
  responses.forEach((response, index) => {
    const code = response.getResponseCode();
    linked[index].state = code === 200 ? 'ready' : code === 404 ? 'not_friend' : 'unknown';
  });
  return rows;
}

// 會員資料讀取失敗跟「沒有綁定」要分開，不能把暫時的錯誤顯示成沒有綁定。
function couponRecipient_(uid) {
  const own = uid.indexOf('line_') === 0 ? uid.slice(5) : '';
  if (LINE_USER_ID_PATTERN.test(own)) return { to:own, state:'no_line' };
  try {
    const profile = identityAdminGetDoc_('memberProfiles', uid) || {};
    const id = String(profile.lineUserId || profile.lineId || '').trim();
    return { to:LINE_USER_ID_PATTERN.test(id) ? id : '', state:'no_line' };
  } catch (error) {
    console.warn(JSON.stringify({ event:'coupon_profile_unavailable', message:String(error && error.message || error) }));
    return { to:'', state:'unknown' };
  }
}

// 整批推播只要有一筆連線失敗就會整批拋錯，這時其他人可能已經收到；
// 用同一組 Retry-Key 逐筆再送一次確認結果（已收到的會回 409）。還是連不上的回傳 null。
function couponPush_(requests) {
  try {
    return UrlFetchApp.fetchAll(requests);
  } catch (error) {
    console.warn(JSON.stringify({ event:'coupon_batch_interrupted', message:String(error && error.message || error) }));
    return requests.map(request => {
      try { return UrlFetchApp.fetch(request.url, request); } catch (_error) { return null; }
    });
  }
}

function couponSend_(payload, adminUid, token) {
  const coupons = couponRows_(payload.coupons);
  const month = Number(payload.month);
  const expires = String(payload.expires || '');
  if (!(Number.isInteger(month) && month >= 1 && month <= 12) || !couponValidDate_(expires)) throw new Error('invalid_coupon');
  const recipients = Array.isArray(payload.recipients) ? payload.recipients : [];
  if (!recipients.length || recipients.length > COUPON_MAX_RECIPIENTS) throw new Error('invalid_recipient');
  const ids = {};
  recipients.forEach(r => {
    if (!r || !r.uid || !COUPON_UUID.test(String(r.requestId || '')) || ids[r.requestId]) throw new Error('invalid_recipient');
    ids[r.requestId] = true;
  });
  const states = couponStates_(recipients.map(r => String(r.uid)), token);
  const results = recipients.map((r, index) => ({ requestId:r.requestId, state:states[index].state }));
  const ready = results.map((_, index) => index).filter(index => states[index].state === 'ready');
  if (ready.length) {
    const responses = couponPush_(ready.map(index => ({
      url:LINE_PUSH_URL, method:'post', contentType:'application/json',
      headers:{ Authorization:'Bearer ' + token, 'X-Line-Retry-Key':recipients[index].requestId },
      payload:JSON.stringify({ to:states[index].to, messages:[couponMessage_(recipients[index].name, coupons, expires)] }),
      muteHttpExceptions:true,
    })));
    responses.forEach((response, position) => {
      const index = ready[position], r = recipients[index];
      if (!response) { results[index].state = 'uncertain'; return; }
      const code = response.getResponseCode();
      // 409：同一個 requestId 之前已經送成功。
      if (code !== 200 && code !== 409) {
        const body = response.getContentText().slice(0, 300);
        console.warn(JSON.stringify({ event:'coupon_push_failed', code, body }));
        results[index].state = code === 429 && /monthly limit/i.test(body) ? 'quota' : 'failed';
        return;
      }
      results[index].state = 'sent';
      try {
        identityAdminPatchDoc_('customers', `coupon_${r.requestId}`, {
          kind:COUPON_KIND, customerKey:String(r.customerKey || '').slice(0, 200), ownerUid:String(r.uid),
          name:couponText_(r.name, 80), phone:couponText_(r.phone, 30),
          birthdayMonth:month, coupons, expires, sentAt:new Date().toISOString(), sentBy:adminUid,
        });
      } catch (error) {
        results[index].recorded = false;
        console.error(JSON.stringify({ event:'coupon_record_failed', message:String(error && error.message || error) }));
      }
    });
  }
  console.log(JSON.stringify({ event:'coupon_result', month, total:results.length, sent:results.filter(r => r.state === 'sent').length }));
  return { results };
}

function couponText_(value, max) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function couponValidDate_(value) {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const day = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return day.toISOString().slice(0, 10) === value && value >= Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd');
}

function couponRows_(input) {
  if (!Array.isArray(input) || !input.length || input.length > COUPON_MAX_ROWS) throw new Error('invalid_coupon');
  return input.map(row => {
    const item = couponText_(row && row.item, 120), type = String(row && row.type || ''), amount = Number(row && row.amount);
    if (!item || ['discount', 'price'].indexOf(type) < 0 || !Number.isInteger(amount) || amount < 1 || amount > 100000) throw new Error('invalid_coupon');
    return { item, type, amount };
  });
}

function couponMessage_(name, coupons, expires) {
  return {
    type:'flex',
    altText:'生日快樂！77waxing 送你壽星優惠券',
    contents:{
      type:'bubble',
      body:{ type:'box', layout:'vertical', spacing:'md', contents:[
        { type:'text', text:'生日快樂 ♡', weight:'bold', size:'xl' },
        { type:'text', text:`${couponText_(name, 80) || '你'} 您好，77waxing 送你壽星優惠券：`, wrap:true, size:'md' },
      ].concat(coupons.map(row => ({
        type:'box', layout:'vertical', spacing:'xs', paddingAll:'12px', cornerRadius:'10px', backgroundColor:'#F6EFE4', contents:[
          { type:'text', text:row.item, wrap:true, size:'sm', color:'#5F4E41' },
          { type:'text', text:`${row.type === 'price' ? '優惠價' : '折抵'} NT$${shopNumber_(row.amount)}`, weight:'bold', size:'lg', color:'#8C6A4F' },
        ],
      })), [
        { type:'text', text:`使用期限：${displayDate_(expires)}`, wrap:true, size:'sm' },
        { type:'text', text:'到店時出示這則訊息就可以使用。', wrap:true, size:'sm', color:'#5F4E41' },
      ]) },
      footer:{ type:'box', layout:'vertical', contents:[
        { type:'button', style:'primary', height:'md', color:'#8C6A4F', action:{ type:'uri', label:'預約時段', uri:`${WEBSITE_URL}booking/` } },
      ] },
    },
  };
}
