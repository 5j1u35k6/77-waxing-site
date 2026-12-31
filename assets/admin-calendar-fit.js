// 預約行事曆「週」「月」：剛好填滿一個畫面，不用捲動就看得到全部預約。
// 從最大的字開始試，放不下就縮小一級；都放不下時用最省高度的一級並讓頁面變長，不藏預約。
const STEPS={
  week:[[14],[13],[12],[11],[12,'is-compact'],[11,'is-compact'],[10,'is-compact'],[10,'is-dense']],
  month:[[13],[12],[11],[11,'is-compact'],[10,'is-compact'],[10,'is-dense']],
};

export function fitCalendar(workspace){
  const box=workspace.querySelector('.calendar-fit');
  const grid=box?.querySelector('.admin-week-calendar,.admin-month-calendar');
  if(!grid)return;
  const set=([size,level])=>{grid.style.setProperty('--cal-font',`${size}px`);grid.classList.remove('is-compact','is-dense');if(level)grid.classList.add(level);};
  const steps=STEPS[box.dataset.mode];
  grid.style.height='';grid.classList.remove('is-overflow');
  set(steps[0]);
  const dash=workspace.closest('.dash');
  const top=grid.getBoundingClientRect().top+scrollY;
  const below=workspace.getBoundingClientRect().bottom-grid.getBoundingClientRect().bottom+(dash?parseFloat(getComputedStyle(dash).paddingBottom)||0:0);
  const height=Math.floor(innerHeight-top-below);
  grid.style.height=`${Math.max(0,height)}px`;
  let best=steps[0],least=Infinity;
  for(const step of steps){
    set(step);
    if(grid.scrollHeight<=grid.clientHeight&&grid.scrollWidth<=grid.clientWidth)return;
    if(grid.scrollHeight<least){least=grid.scrollHeight;best=step;}
  }
  grid.style.height='';
  grid.classList.add('is-overflow');
  set(best);
}
