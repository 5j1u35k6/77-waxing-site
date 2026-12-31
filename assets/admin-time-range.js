import { getApp, getApps } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import { collection, getFirestore, onSnapshot } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { bookingRange as range } from "./booking-range.js?v=20261231-fit";

const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let rows=[];
let scheduled=false;
function matchRow(tr){const id=tr.dataset.bookingId||tr.querySelector('[data-id]')?.dataset.id;if(id)return rows.find(r=>r.id===id);const cells=tr.querySelectorAll('td');if(cells.length<5)return null;const date=cells[0].textContent.trim();const time=(cells[1].dataset.originalStart||cells[1].textContent.trim()).slice(0,5);const name=cells[2].textContent.trim();return rows.find(r=>r.preferredDate===date&&r.preferredTime===time&&String(r.customerName||'').trim()===name);}
function enhanceTable(){document.querySelectorAll('.admin-table-scroll tbody tr').forEach(tr=>{const row=matchRow(tr);if(!row)return;const td=tr.querySelectorAll('td')[1];if(!td)return;const {start,end,reservedUntil}=range(row);if(!start||!end)return;const signature=`${start}|${end}|${reservedUntil}`;if(td.dataset.timeRangeSignature===signature)return;td.dataset.originalStart=start;td.dataset.timeRangeSignature=signature;td.innerHTML=`<div class="admin-time-range"><b>${escapeHtml(start)}–${escapeHtml(end)}</b>${reservedUntil&&reservedUntil!==end?`<small>保留至 ${escapeHtml(reservedUntil)}</small>`:''}</div>`;});}
function enhanceEditor(){
  document.querySelectorAll('.booking-editor-card header p').forEach(p=>{
    const raw=p.dataset.originalHeader||p.textContent.trim();
    const m=raw.match(/^(.*?)\s*·\s*(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})(?:–\d{2}:\d{2})?$/);
    if(!m)return;
    const [,name,date,start]=m;
    const row=rows.find(r=>r.preferredDate===date&&String(r.preferredTime||'').slice(0,5)===start&&String(r.customerName||'').trim()===name.trim());
    if(!row)return;
    const {end}=range(row);if(!end)return;
    p.dataset.originalHeader=`${name.trim()} · ${date} ${start}`;
    p.textContent=`${name.trim()} · ${date} ${start}–${end}`;
  });
}
function apply(){scheduled=false;enhanceTable();enhanceEditor();}
function schedule(){if(scheduled)return;scheduled=true;requestAnimationFrame(apply);}
function start(){if(!getApps().length)return setTimeout(start,80);const db=getFirestore(getApp());onSnapshot(collection(db,'bookings'),snap=>{rows=snap.docs.map(d=>({id:d.id,...d.data()}));schedule();});new MutationObserver(schedule).observe(document.querySelector('#app')||document.body,{childList:true,subtree:true});schedule();}
start();
