import { normalizeRecordPhone } from './customer-record-data.js?v=20261208-1';
export const customerRecordKey=row=>normalizeRecordPhone(row.customerPhone||row.phone||'')||`${row.customerName||row.name||''}|${row.customerLineId||''}`;
let cachedRecords=[];
export function mergeStoredCustomerRecords(map,records){
  cachedRecords=records;
  const sorted=[...records].sort((a,b)=>(Number(a.createdAt?.seconds)||0)-(Number(b.createdAt?.seconds)||0));
  for(const record of sorted){
    const key=customerRecordKey(record);if(!key)continue;
    const current=map.get(key)||{key,name:record.name||'未命名',phone:record.phone||'',birthday:record.birthday||'',lineId:'',lineName:'',count:0,last:'',services:new Set()};
    if(!current.name||current.name==='未命名')current.name=record.name;
    for(const field of ['phone','birthday'])if(!current[field]&&record[field])current[field]=record[field];
    // A paper LINE entry is not a verified account binding.
    if(!current.lineId&&!current.lineName&&record.line){current.lineId=`紙本：${record.line}`;current.lineName=current.lineId;}
    map.set(key,current);
  }
  return map;
}
// 顧客視窗最後一區「資料表」：列出這位顧客已儲存的紙本／手動顧客資料表。
export function renderStoredRecordHistory(host,row){
  if(!host)return null;
  const phone=normalizeRecordPhone(row?.phone||'');
  const related=phone?cachedRecords.filter(r=>normalizeRecordPhone(r.phoneNormalized||r.phone)===phone):[];
  host.querySelector('[data-stored-record-history]')?.remove();
  const section=document.createElement('section');section.className='admin-customer-history';section.dataset.storedRecordHistory='1';
  const title=document.createElement('h4');title.textContent='資料表';section.appendChild(title);
  const list=related.filter(record=>/^paper_[\da-f-]{36}$/.test(record.id)).sort((a,b)=>(Number(b.createdAt?.seconds)||0)-(Number(a.createdAt?.seconds)||0));
  if(!list.length){const empty=document.createElement('p');empty.className='admin-history-empty';empty.textContent='目前沒有已儲存的顧客資料表。';section.appendChild(empty);}
  for(const record of list){
    const item=document.createElement('p'),link=document.createElement('a');link.href='./customer-record.html?record='+encodeURIComponent(record.id);link.textContent=`${record.consultationDate||'未填諮詢日期'} · 檢視顧客資料表`;const state=document.createElement('small');state.textContent=record.confirmationStatus==='customer_confirmed'?'（本人確認欄位齊全）':'（未完成本人確認）';item.append(link,state);section.appendChild(item);
  }
  const slot=host.querySelector('[data-records-slot]');
  if(slot)slot.replaceWith(section);else host.appendChild(section);
  return section;
}
