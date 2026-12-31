// 後台左側選單：沒在用時收合（樣式在 admin-sidebar.css）。
// 側欄會在登入後才出現、也可能重畫，所以事件都掛在 document 上。
(()=>{
  const phone=matchMedia('(max-width:850px)');
  const canHover=matchMedia('(hover:hover)');
  const sidebar=()=>document.querySelector('body.admin-page .sidebar');
  const inside=target=>target?.closest?.('body.admin-page .sidebar');

  function setOpen(open){
    const bar=sidebar();
    if(!bar||bar.classList.contains('is-open')===open)return;
    bar.classList.toggle('is-open',open);
    const toggle=bar.querySelector('[data-admin-menu-toggle]');
    toggle?.setAttribute('aria-expanded',String(open));
    toggle?.setAttribute('aria-label',open?'收合選單':'展開選單');
    if(!open)dispatchEvent(new Event('admin-menu-closed'));
  }
  const isOpen=()=>Boolean(sidebar()?.classList.contains('is-open'));

  // 滑鼠：移上去展開，離開就收合。觸控裝置改用選單鈕。
  const hovering=event=>event.pointerType==='mouse'&&canHover.matches&&!phone.matches;
  document.addEventListener('pointerover',event=>{
    if(hovering(event))setOpen(Boolean(inside(event.target)));
  });
  document.documentElement.addEventListener('pointerleave',event=>{
    if(hovering(event))setOpen(false);
  });

  // 鍵盤：Tab 移進選單時展開，移出或按 Esc 收合。
  document.addEventListener('focusin',event=>{
    if(!inside(event.target))setOpen(false);
    else if(!phone.matches&&event.target.matches(':focus-visible'))setOpen(true);
  });
  document.addEventListener('keydown',event=>{if(event.key==='Escape')setOpen(false);});

  // 平板點到內容就收合。iPad 點空白處不會有 click，所以用 pointerdown；
  // 手機的選單會推開內容，要等 click 才收，免得版面先移動、點到別的東西。
  document.addEventListener('pointerdown',event=>{if(!phone.matches&&!inside(event.target))setOpen(false);});

  // 點選：選單鈕開合；手機收合時點目前頁面也會展開；選好頁面或點到外面就收合。
  document.addEventListener('click',event=>{
    if(!event.isTrusted)return;
    const bar=inside(event.target);
    if(!bar){setOpen(false);return;}
    if(event.target.closest('[data-admin-menu-toggle]')){setOpen(!isOpen());return;}
    const link=event.target.closest('a');
    if(!link)return;
    if(phone.matches&&!isOpen()){event.preventDefault();event.stopPropagation();setOpen(true);return;}
    if(phone.matches||event.pointerType==='touch')setOpen(false);
  },true);

  phone.addEventListener('change',()=>setOpen(false));
})();
