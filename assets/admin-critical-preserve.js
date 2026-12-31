import { getApp, getApps } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import { collection, doc, getDoc, getFirestore, onSnapshot } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { deleteBookingWithOwnedLocks } from "./admin-booking-locks.js?v=20261026-audit1";
import { bookingRange as range } from "./booking-range.js?v=20261231-fit";

let db=null;
let bookings=[];
let scheduled=false;

const normalizePhone=value=>String(value||'').replace(/[^0-9+]/g,'').trim();
const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function ensureDb(){
  if(db)return db;
  if(!getApps().length)return null;
  db=getFirestore(getApp());
  return db;
}
function matchBooking(tr){
  const directId=tr.dataset.bookingId||tr.querySelector('[data-id]')?.dataset.id||tr.querySelector('[data-admin-delete-booking]')?.dataset.adminDeleteBooking||'';
  if(directId){const found=bookings.find(row=>row.id===directId);if(found)return found;}
  const cells=tr.querySelectorAll('td');
  if(cells.length<5)return null;
  const date=cells[0]?.textContent.trim()||'';
  const start=(cells[1]?.dataset.originalStart||cells[1]?.textContent.match(/\d{2}:\d{2}/)?.[0]||'').slice(0,5);
  const name=cells[2]?.textContent.trim()||'';
  const phone=normalizePhone(cells[3]?.textContent||'');
  return bookings.find(row=>String(row.preferredDate||'')===date&&String(row.preferredTime||'').slice(0,5)===start&&String(row.customerName||'').trim()===name&&(!phone||normalizePhone(row.customerPhone)===phone))||
    bookings.find(row=>String(row.preferredDate||'')===date&&String(row.preferredTime||'').slice(0,5)===start&&String(row.customerName||'').trim()===name)||null;
}
function preserveTimeRanges(){
  document.querySelectorAll('.admin-table-scroll tbody tr').forEach(tr=>{
    const row=matchBooking(tr);if(!row)return;
    const td=tr.querySelectorAll('td')[1];if(!td)return;
    const {start,end,reservedUntil}=range(row);if(!start||!end)return;
    const signature=`critical:${start}|${end}|${reservedUntil}`;
    if(td.dataset.criticalTimeRange===signature)return;
    td.dataset.originalStart=start;
    td.dataset.criticalTimeRange=signature;
    td.innerHTML=`<div class="admin-time-range"><b>${escapeHtml(start)}–${escapeHtml(end)}</b>${reservedUntil&&reservedUntil!==end?`<small>保留至 ${escapeHtml(reservedUntil)}</small>`:''}</div>`;
  });
}
async function deleteBooking(id){
  const firestore=ensureDb();if(!firestore)return alert('後台資料尚未準備完成。');
  const ref=doc(firestore,'bookings',id);
  const snap=await getDoc(ref);
  if(!snap.exists())return alert('這筆預約已不存在。');
  const row=snap.data()||{};
  const {start,end}=range(row);
  const label=`${row.customerName||'未命名'}｜${row.preferredDate||''} ${start}${end?`–${end}`:''}`;
  if(!confirm(`確定永久刪除這筆預約？\n${label}\n\n對應保留時段也會一起釋放。此操作無法復原。`))return;
  await deleteBookingWithOwnedLocks(firestore,id);
}
function preserveDeleteButtons(){
  document.querySelectorAll('.admin-table-scroll tbody tr').forEach(tr=>{
    const cell=tr.querySelector('.adminacts');if(!cell)return;
    if(cell.querySelector('[data-admin-delete-booking],[data-admin-critical-delete]'))return;
    const row=matchBooking(tr);if(!row)return;
    if(cell.textContent.trim()==='—')cell.textContent='';
    const button=document.createElement('button');
    button.type='button';button.className='admin-delete-record';button.dataset.adminCriticalDelete=row.id;button.textContent='刪除';
    button.addEventListener('click',async()=>{
      button.disabled=true;
      try{await deleteBooking(button.dataset.adminCriticalDelete||'');}
      catch(error){console.error(error);alert('刪除預約失敗，請稍後再試。');}
      finally{button.disabled=false;}
    });
    cell.appendChild(button);
  });
}
function apply(){scheduled=false;preserveTimeRanges();preserveDeleteButtons();}
function schedule(){if(scheduled)return;scheduled=true;requestAnimationFrame(apply);}
function start(){
  const firestore=ensureDb();if(!firestore)return setTimeout(start,100);
  onSnapshot(collection(firestore,'bookings'),snapshot=>{bookings=snapshot.docs.map(d=>({id:d.id,...d.data()}));schedule();},error=>console.error('critical-preserve bookings',error));
  new MutationObserver(schedule).observe(document.querySelector('#app')||document.body,{childList:true,subtree:true});
  addEventListener('hashchange',()=>setTimeout(schedule,0));
  schedule();
}
start();
