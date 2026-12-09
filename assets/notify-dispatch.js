import { getApp, getApps } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { collection, doc, getDoc, getDocs, getFirestore, onSnapshot, query, where } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { getPublicFirebase } from "./public-firebase.js?v=20261026-audit1";

const DEFAULT_APPS_SCRIPT_URL='https://script.google.com/macros/s/AKfycbx6iC26KXbHWYte5XhLGNRMmG16Yydx2vPHDxYpmp4rmWn3plk__6Qwwr7Y09hLptTW/exec';
const LEGACY_APPS_SCRIPT_URL='https://script.google.com/macros/s/AKfycby1y-oojBtmNsT8T1UPMydCTPkaZIjRss7QvxXkWi2duOs4mKI8p3tbIzvhi2xwd_Zb/exec';
const DISPATCH_VERSION='20261209-amount';
let started=false;
let adminUnsub=null;
let statusMap=new Map();
let publicObserver=null;
let currentUser=null;
let currentDb=null;
let authGeneration=0;
const inFlight=new Set();
const queuedCreated=new Set();
const pendingCreated=new Set();
const sentStatus=new Set();
// 同一個分頁裡，同一筆預約的同一個狀態只請求一次（Firestore 監聽和按鈕事件都會觸發）。
function dispatchStatusOnce(user,db,bookingId,status){
  const key=`${bookingId}:${status}`;
  if(status&&sentStatus.has(key))return;
  if(status)sentStatus.add(key);
  dispatchBooking(user,db,bookingId);
}

const isAdminContext=()=>/\/admin(?:\/|$)/.test(location.pathname);
function appReady(){
  if(isAdminContext())return getApps().some(app=>app.name==='[DEFAULT]')?getApp():null;
  try{return getPublicFirebase().app}catch{return null}
}
// 通知服務（Apps Script，送 LINE 通知）網址。
async function notifyUrl(db){
  const snap=await getDoc(doc(db,'settings','general')).catch(()=>null);
  const data=snap?.exists()?snap.data():{};
  const configured=String(data.appsScriptUrl||'').trim();
  if(!configured||configured===LEGACY_APPS_SCRIPT_URL)return DEFAULT_APPS_SCRIPT_URL;
  return configured;
}
async function dispatchBooking(user,db,bookingId){
  if(!user||!db||!bookingId||currentUser?.uid!==user.uid)return false;
  const flightKey=`${user.uid}:${bookingId}`;
  if(inFlight.has(flightKey))return false;
  inFlight.add(flightKey);
  try{
    const [url,idToken]=await Promise.all([notifyUrl(db),user.getIdToken()]);
    if(!url||currentUser?.uid!==user.uid)return false;
    console.info('[77 notify] dispatch',DISPATCH_VERSION,bookingId,url);
    await fetch(url,{method:'POST',mode:'no-cors',cache:'no-store',keepalive:true,headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({bookingId,idToken})});
    return true;
  }catch(error){
    console.error('Notify dispatch failed',error);
    return false;
  }finally{
    setTimeout(()=>inFlight.delete(flightKey),1200);
  }
}
function queueCreatedBooking(user,db,bookingId){
  const id=String(bookingId||'').trim();
  if(!id)return;
  if(!user||!db){pendingCreated.add(id);return;}
  const queueKey=`${user.uid}:${id}`;
  if(queuedCreated.has(queueKey))return;
  queuedCreated.add(queueKey);
  try{sessionStorage.setItem(`77-notify-created-queued-${id}`,'1');}catch(_error){}
  dispatchBooking(user,db,id);
  setTimeout(()=>{if(currentUser?.uid===user.uid)dispatchBooking(user,db,id);},4000);
}
async function latestOwnedBooking(user,db){
  const snap=await getDocs(query(collection(db,'bookings'),where('ownerUid','==',user.uid)));
  const rows=snap.docs.map(d=>({id:d.id,...d.data()}));
  rows.sort((a,b)=>{
    const ta=a.createdAt?.toMillis?.()||0;
    const tb=b.createdAt?.toMillis?.()||0;
    return tb-ta;
  });
  return rows[0]||null;
}
function watchPublicSuccess(user,db){
  if(publicObserver)return;
  let busy=false;
  const run=async()=>{
    const success=document.querySelector('#booking .success.on');
    if(busy||!success||currentUser?.uid!==user.uid)return;
    busy=true;
    try{
      const row=await latestOwnedBooking(user,db);
      if(!row||currentUser?.uid!==user.uid)return;
      const key=`77-notify-created-queued-${row.id}`;
      try{if(sessionStorage.getItem(key))return;}catch(_error){}
      queueCreatedBooking(user,db,row.id);
    }catch(error){console.error('Booking notify lookup failed',error);}finally{busy=false;}
  };
  publicObserver=new MutationObserver(()=>queueMicrotask(run));
  publicObserver.observe(document.querySelector('#app')||document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class','style']});
  run();
}
async function isAdmin(user,db){
  if(!user||user.isAnonymous)return false;
  const snap=await getDoc(doc(db,'admins',user.uid)).catch(()=>null);
  return Boolean(snap?.exists());
}
function watchAdmin(user,db){
  if(adminUnsub)return;
  let first=true;
  adminUnsub=onSnapshot(collection(db,'bookings'),snap=>{
    if(currentUser?.uid!==user.uid)return;
    const next=new Map();
    snap.docs.forEach(d=>{
      const data=d.data();
      const after=String(data.status||'');
      // 待付定金時金額改了，也要重送付款通知（新的 QR Code）。
      const state=after==='pending_payment'?`${after}:${data.depositAmount??''}`:after;
      next.set(d.id,state);
      if(first)return;
      const before=statusMap.get(d.id);
      if(before===state)return;
      if(['pending_payment','confirmed','cancelled'].includes(after))dispatchStatusOnce(user,db,d.id,state);
    });
    statusMap=next;
    first=false;
  });
}
async function startForUser(user,generation){
  const app=appReady();if(!app||!user)return;
  const db=getFirestore(app);
  currentUser=user;
  currentDb=db;
  if(pendingCreated.size){
    [...pendingCreated].forEach(id=>{pendingCreated.delete(id);queueCreatedBooking(user,db,id);});
  }
  const admin=await isAdmin(user,db);
  if(generation!==authGeneration||currentUser?.uid!==user.uid)return;
  if(admin)watchAdmin(user,db);else watchPublicSuccess(user,db);
}
function changeUser(user){
  const generation=++authGeneration;
  if(adminUnsub){adminUnsub();adminUnsub=null;}
  if(publicObserver){publicObserver.disconnect();publicObserver=null;}
  statusMap=new Map();
  if(currentUser&&currentUser.uid!==user?.uid)pendingCreated.clear();
  currentUser=user||null;
  currentDb=null;
  if(user)startForUser(user,generation);
}
function dispatchCreatedFromEvent(event){
  const bookingId=String(event?.detail?.bookingId||'').trim();
  if(!bookingId)return;
  queueCreatedBooking(currentUser,currentDb,bookingId);
}
function dispatchStatusFromEvent(event){
  const bookingId=String(event?.detail?.bookingId||'').trim();
  if(!bookingId||!currentUser||!currentDb)return;
  dispatchStatusOnce(currentUser,currentDb,bookingId,String(event?.detail?.status||''));
}
window.addEventListener('77waxing:booking-created',dispatchCreatedFromEvent);
window.addEventListener('77waxing:booking-status-changed',dispatchStatusFromEvent);
function start(){
  if(started)return;started=true;
  const app=appReady();if(!app){started=false;return setTimeout(start,120);}
  const auth=getAuth(app);
  onAuthStateChanged(auth,changeUser);
  if(auth.currentUser)changeUser(auth.currentUser);
}
start();

