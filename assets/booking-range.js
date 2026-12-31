// 預約的開始、結束與保留到幾點。後台預約列表與行事曆共用。
const pad=n=>String(n).padStart(2,'0');
const addMinutes=(time,amount)=>{
  const [h,m]=String(time||'').split(':').map(Number);
  if(!Number.isFinite(h)||!Number.isFinite(m))return '';
  const total=h*60+m+Number(amount||0);
  return `${pad(Math.floor(total/60)%24)}:${pad((total%60+60)%60)}`;
};
const hhmm=value=>{
  if(!value)return '';
  if(typeof value==='string'&&/^\d{2}:\d{2}/.test(value))return value.slice(0,5);
  let date=null;
  try{
    if(value&&typeof value.toDate==='function')date=value.toDate();
    else date=new Date(value);
  }catch{}
  if(!date||Number.isNaN(date.getTime()))return '';
  return new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',hour12:false}).format(date);
};
export function bookingRange(row){
  const start=String(row.preferredTime||'').slice(0,5);
  const buffer=Math.max(0,Number(row.bufferMinutes??30)||0);
  let duration=Number(row.actualDurationMinutes??row.durationMinutes??0)||0;
  const lockTimes=Array.isArray(row.lockTimes)?row.lockTimes:[];
  if(!duration&&lockTimes.length){
    duration=Math.max(30,lockTimes.length*30-buffer);
  }
  if(!duration&&row.slotStart&&row.slotEnd){
    const a=new Date(row.slotStart),b=new Date(row.slotEnd);
    if(!Number.isNaN(a.getTime())&&!Number.isNaN(b.getTime()))duration=Math.max(30,Math.round((b-a)/60000)-buffer);
  }
  const end=start&&duration?addMinutes(start,duration):'';
  let reservedUntil='';
  if(lockTimes.length)reservedUntil=addMinutes(String(lockTimes[lockTimes.length-1]).slice(0,5),30);
  if(!reservedUntil)reservedUntil=hhmm(row.slotEnd);
  if(!reservedUntil&&end)reservedUntil=addMinutes(end,buffer);
  return {start,end:end||reservedUntil,reservedUntil:reservedUntil||end};
}
