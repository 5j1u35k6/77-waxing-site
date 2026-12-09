(()=>{
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const booking=()=>document.querySelector('#booking');
  const currentCategoryKey=()=>booking()?.querySelector('[data-booking-category].on')?.dataset.bookingCategory||'';
  let lastBookingView='';

  function currentBookingView(){
    const root=booking();
    if(!root)return '';
    const activeStep=root.querySelector('.step.on[data-step]');
    if(activeStep)return `step-${activeStep.dataset.step}`;
    if(root.querySelector('.success.on'))return 'success';
    return '';
  }

  function syncStepScroll(){
    const view=currentBookingView();
    if(!view)return;
    if(lastBookingView&&view!==lastBookingView)requestAnimationFrame(()=>window.scrollTo({top:0,left:0,behavior:'auto'}));
    lastBookingView=view;
  }

  function stripStepOneAddons(){
    booking()?.querySelectorAll('[data-step="1"] .booking-item-group').forEach(group=>{
      const title=group.querySelector('h3')?.textContent?.trim()||'';
      if(/加購/.test(title)||group.dataset.bookingKind==='addon')group.remove();
    });
  }

  // 加購項目在第一步由 booking-core.js 顯示（時間要算進總時長），這裡只負責確認頁摘要與備註。
  function selectedAddons(){
    const root=booking();
    return [...(root?.querySelectorAll('[data-booking-addon-option]:checked')||[])].map(input=>input.value);
  }

  function syncSummary(){
    const root=booking();
    const summary=root?.querySelector('.summary');
    if(!summary)return;
    summary.querySelector('[data-addon-summary]')?.remove();
    const addons=selectedAddons();
    if(!addons.length)return;
    const row=document.createElement('div');
    row.dataset.addonSummary='1';
    row.innerHTML=`<small>加購項目</small><b>${esc(addons.join('、'))}</b>`;
    const serviceRow=[...summary.children].find(node=>node.querySelector('small')?.textContent.trim()==='服務項目');
    if(serviceRow)serviceRow.after(row);else summary.prepend(row);
  }

  function syncNoteBeforeSubmit(){
    const root=booking();
    const note=root?.querySelector('[name="note"]');
    if(!note)return;
    const clean=(note.value||'').split('\n').filter(line=>!line.trim().startsWith('[加購項目]')).join('\n').trim();
    const addons=selectedAddons();
    note.value=addons.length?`${clean}${clean?'\n':''}[加購項目] ${addons.join('、')}`:clean;
  }

  function syncAll(){
    stripStepOneAddons();
    if(booking()?.querySelector('[data-step="4"].on'))syncSummary();
    syncStepScroll();
  }

  document.addEventListener('click',event=>{if(event.target.closest('#booking [data-submit]'))syncNoteBeforeSubmit()},true);
  document.addEventListener('click',event=>{
    if(!event.target.closest('#booking [data-next],#booking [data-prev],#booking [data-submit],#booking [data-booking-category]'))return;
    setTimeout(syncAll,0);
  });
  document.addEventListener('change',event=>{if(event.target.matches?.('#booking [data-booking-addon-option]'))setTimeout(syncSummary,0)});
  addEventListener('77waxing:catalog-ready',()=>setTimeout(syncAll,0));
  addEventListener('77waxing:booking-category',()=>setTimeout(syncAll,0));

  const root=booking()||document.querySelector('#app')||document.body;
  let scheduled=false;
  const schedule=()=>{
    if(scheduled)return;
    scheduled=true;
    requestAnimationFrame(()=>{scheduled=false;syncAll()});
  };
  new MutationObserver(schedule).observe(root,{childList:true,subtree:true});
  syncAll();
})();
