import { getApp, getApps } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import { doc, getDoc, getFirestore, serverTimestamp, setDoc } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { DEPOSIT_AMOUNT, DEPOSIT_BANK_TEXT, validDepositAmount } from "./deposit-rules.js?v=20261209-3";
const DEFAULT_APPS_SCRIPT_URL='https://script.google.com/macros/s/AKfycbx6iC26KXbHWYte5XhLGNRMmG16Yydx2vPHDxYpmp4rmWn3plk__6Qwwr7Y09hLptTW/exec';
const LEGACY_APPS_SCRIPT_URL='https://script.google.com/macros/s/AKfycby1y-oojBtmNsT8T1UPMydCTPkaZIjRss7QvxXkWi2duOs4mKI8p3tbIzvhi2xwd_Zb/exec';
let db=null;
let scheduled=false;
function ensureDb(){if(db)return db;if(!getApps().length)return null;db=getFirestore(getApp());return db;}
async function enhance(){
  scheduled=false;
  const w=document.querySelector('.admin-v2-workspace');
  if(!w||w.hidden)return;
  const title=w.querySelector('h3')?.textContent.trim();
  if(title!=='網站設定'||w.querySelector('[data-notify-settings]'))return;
  const firestore=ensureDb();if(!firestore)return;
  const snap=await getDoc(doc(firestore,'settings','general')).catch(()=>null);
  const s=snap?.exists()?snap.data():{};
  const saved=String(s.appsScriptUrl||'').trim();
  const shown=!saved||saved===LEGACY_APPS_SCRIPT_URL?DEFAULT_APPS_SCRIPT_URL:saved;
  const safe=v=>String(v||'').replaceAll('"','&quot;');
  const box=document.createElement('section');
  box.className='notify-settings-box';box.dataset.notifySettings='1';
  box.innerHTML=`<div class="admin-view-head"><div><span class="tag">LINE</span><h4>LINE 通知與定金</h4></div></div><div class="settings-grid"><label class="full">通知服務網址（Apps Script）<input type="url" data-apps-script-url value="${safe(shown)}" placeholder="https://script.google.com/macros/s/.../exec"></label><label>預設定金金額（元）<input type="number" min="1" max="100000" step="1" data-deposit-amount value="${safe(validDepositAmount(s.depositAmount)?s.depositAmount:DEPOSIT_AMOUNT)}"><small class="muted">單筆預約可以在「編輯」改金額；按「確認＋收定金」時，付款 QR Code 會用那筆的金額。</small></label><label class="full">定金匯款資訊（會放進 LINE 付款通知）<textarea rows="3" maxlength="300" data-deposit-bank placeholder="${safe(DEPOSIT_BANK_TEXT)}">${safe(s.depositBankInfo||DEPOSIT_BANK_TEXT).replace(/</g,'&lt;')}</textarea><small class="muted">付款 QR Code 固定使用 ${safe(DEPOSIT_BANK_TEXT)}；換帳號時請通知工程端一起更新。</small></label></div><div class="actions"><button class="btn dark" type="button" data-notify-settings-save>儲存通知設定</button><span class="muted" data-notify-settings-message></span></div><p class="muted">預約與訂單通知全部透過 LINE 官方帳號發送。</p>`;
  w.appendChild(box);
  box.querySelector('[data-notify-settings-save]').onclick=async()=>{
    const btn=box.querySelector('[data-notify-settings-save]');
    const msg=box.querySelector('[data-notify-settings-message]');
    const appsScriptUrl=box.querySelector('[data-apps-script-url]').value.trim();
    const depositBankInfo=box.querySelector('[data-deposit-bank]').value.trim().slice(0,300);
    const depositAmount=Number(box.querySelector('[data-deposit-amount]').value);
    if(!validDepositAmount(depositAmount)){msg.textContent='預設定金金額請填 1 到 100000 的整數。';return;}
    if(appsScriptUrl&&!/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(appsScriptUrl)){msg.textContent='通知服務網址格式不正確，請確認後再儲存。';return;}
    btn.disabled=true;msg.textContent='儲存中…';
    try{await setDoc(doc(firestore,'settings','general'),{appsScriptUrl:appsScriptUrl||DEFAULT_APPS_SCRIPT_URL,depositBankInfo:depositBankInfo||null,depositAmount,updatedAt:serverTimestamp()},{merge:true});msg.textContent='已儲存。';}
    catch(e){console.error(e);msg.textContent='儲存失敗。';}
    finally{btn.disabled=false;}
  };
}
function schedule(){if(scheduled)return;scheduled=true;requestAnimationFrame(enhance);}
new MutationObserver(schedule).observe(document.querySelector('#app')||document.body,{childList:true,subtree:true});
setTimeout(enhance,300);
