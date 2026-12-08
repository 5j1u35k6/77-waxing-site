(() => {
  'use strict';
  const B = '/77-waxing-site';
  // Photos for the environment tour, review screenshots and the course banner.
  // Put the files in assets/home/ with these names; anything missing falls back gracefully.
  const IMG = `${B}/assets/home`;
  const TOUR = [
    ['t-door.jpg', '推開門，走進屬於你的獨立空間。'],
    ['t-sofa.jpg', '先坐下來，聊聊你最近的狀況。'],
    ['t-sink.jpg', '小小的洗手間，乾淨又明亮。'],
    ['t-shower.jpg', '開始之前，可以先沐浴，讓自己清爽自在。'],
    ['t-wax.jpg', '熱蠟房裡，使用國際熱蠟品牌，溫度細心把關。'],
    ['t-skin.jpg', '肌膚管理，搭配專業級水飛梭儀器。'],
    ['t-speaker.jpg', '放一首輕輕的音樂，慢慢放鬆。'],
  ];
  const REVIEW_SHOTS = [
    ['rv-1.jpg', '孕婦客人', 'Google 評論・1 星期前'],
    ['rv-2.jpg', '男士熱蠟', 'Google 評論・1 年前'],
    ['rv-3.jpg', '孕期 37 週', 'Google 評論・2 年前'],
    ['rv-4.jpg', '孕婦客人', 'Google 評論・1 年前'],
  ];
  const FAQ = [
    ['怎麼預約？', '全預約制，每週一公休，其他時間不固定。可預約的時段請看 Instagram，或直接 LINE 詢問。確認預約後 6 小時內匯定金 $1000 才算預約成功。'],
    ['定金怎麼付？', '定金請以線上轉帳支付，當天折抵消費；消費金額未滿 $1000，付全額即可。現場可轉帳或付現（無刷卡、LINE Pay）。'],
    ['可以改期或取消嗎？', '付定金後如需更改時間或項目，請於 48 小時前告知。48 小時內取消或臨時改期，需支付 $1000 營業損失；遲到 15 分鐘以上或未能前來，定金將無法退還。'],
    ['熱蠟除毛會很痛嗎？', '每個人的疼痛感受都不一樣。第一次因為毛髮通常比較粗、毛量也比較多，感覺會相對明顯一些；77 會依照部位、毛髮方向及肌膚狀況調整手法。'],
    ['毛髮要留多長？', '預約完成後請勿刮毛、剃毛。毛髮至少留 1 公分，大約一粒米的長度。'],
    ['生理期可以做嗎？', '私密處若無法使用棉條，請避開生理期預約。'],
    ['做完要注意什麼？', '4–6 小時內請先不要碰水，也請避免泡熱水澡；一週內請先不要游泳、泡湯，並避開日曬及酸類、美白產品。微紅或小紅點是正常的，約 1–2 天就會退。'],
    ['懷孕可以做嗎？', '懷孕中請先告知週數；懷孕未滿 12 週或胎兒不穩定，暫時不適合熱蠟。做臉的話，產品會換成孕婦適用。'],
    ['店在哪裡？', '基隆市中正區義一路 56 號 2 樓，王立文婦產科對面・小峨眉川菜館旁邊。看到「中華海員總工會 基隆分會」直立招牌，直上 2 樓。'],
    ['怎麼停車？', '機車：樓下巷子無劃線區可以停。汽車：附近停車場走路約 5–7 分鐘，例如基隆港好食神、信二立體、柯達大飯店、東岸、皇冠大樓、俥亭義一路。'],
  ];

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const preload = src => new Promise(resolve => {
    const image = new Image();
    image.onload = () => resolve(true);
    image.onerror = () => resolve(false);
    image.src = src;
  });

  /* Header: transparent over the hero, scroll spy for the four chapters. */
  function header() {
    const bar = $('[data-site-header]');
    const hero = $('.hero');
    const sticky = $('.sticky-line');
    if (!bar) return;
    if (hero && 'IntersectionObserver' in window) {
      new IntersectionObserver(([entry]) => {
        const over = entry.isIntersecting && entry.intersectionRatio > .12;
        bar.classList.toggle('is-over-hero', over);
        sticky?.classList.toggle('is-hidden', over);
        document.body.classList.toggle('at-hero', over);
      }, { threshold: [0, .12, .5] }).observe(hero);
    }
    const links = $$('[data-spy]', bar);
    const sections = links.map(link => document.getElementById(link.dataset.spy)).filter(Boolean);
    if (!sections.length || !('IntersectionObserver' in window)) return;
    const visible = new Map();
    const spy = new IntersectionObserver(entries => {
      entries.forEach(entry => visible.set(entry.target.id, entry.isIntersecting));
      const current = sections.find(section => visible.get(section.id));
      links.forEach(link => link.classList.toggle('on', link.dataset.spy === current?.id));
    }, { rootMargin: '-45% 0px -50% 0px' });
    sections.forEach(section => spy.observe(section));
  }

  /* Full-screen menu (phones and tablets). */
  function menu() {
    const panel = $('[data-menu]');
    const open = $('[data-menu-open]');
    if (!panel || !open) return;
    const setOpen = state => {
      panel.hidden = !state;
      open.setAttribute('aria-expanded', String(state));
      document.body.style.overflow = state ? 'hidden' : '';
      if (state) $('a', panel)?.focus();
      else open.focus({ preventScroll: true });
    };
    open.addEventListener('click', () => setOpen(true));
    $('[data-menu-close]', panel).addEventListener('click', () => setOpen(false));
    panel.addEventListener('click', event => { if (event.target.closest('a')) setOpen(false); });
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && !panel.hidden) setOpen(false); });
    matchMedia('(min-width: 900px)').addEventListener?.('change', event => { if (event.matches && !panel.hidden) setOpen(false); });
  }

  /* Environment tour: 7 slides in a dialog. */
  function tour() {
    const dialog = $('[data-tour]');
    const track = $('[data-tour-track]');
    if (!dialog || !track || typeof dialog.showModal !== 'function') {
      $$('[data-tour-open]').forEach(button => button.hidden = true);
      return;
    }
    let built = false;
    const count = $('[data-tour-count]', dialog);
    const index = () => Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
    const go = step => {
      const next = Math.max(0, Math.min(TOUR.length - 1, index() + step));
      track.scrollTo({ left: next * track.clientWidth, behavior: reduceMotion() ? 'auto' : 'smooth' });
    };
    const build = () => {
      if (built) return;
      built = true;
      TOUR.forEach(([file, caption], i) => {
        const slide = el('figure', 'tour-slide');
        const frame = el('div', 'tour-img');
        frame.append(el('span', '', String(i + 1).padStart(2, '0')));
        const image = el('img');
        image.alt = caption;
        image.loading = i < 2 ? 'eager' : 'lazy';
        image.decoding = 'async';
        image.addEventListener('load', () => frame.replaceChildren(image), { once: true });
        image.src = `${IMG}/${file}`;
        slide.append(frame, el('figcaption', '', caption));
        track.append(slide);
      });
    };
    track.addEventListener('scroll', () => { count.textContent = `${index() + 1} / ${TOUR.length}`; }, { passive: true });
    track.addEventListener('keydown', event => {
      if (event.key === 'ArrowRight') { event.preventDefault(); go(1); }
      if (event.key === 'ArrowLeft') { event.preventDefault(); go(-1); }
    });
    $('[data-tour-prev]', dialog).addEventListener('click', () => go(-1));
    $('[data-tour-next]', dialog).addEventListener('click', () => go(1));
    $('[data-tour-close]', dialog).addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    $$('[data-tour-open]').forEach(button => button.addEventListener('click', () => {
      build();
      dialog.showModal();
      track.scrollLeft = 0;
      count.textContent = `1 / ${TOUR.length}`;
      track.focus({ preventScroll: true });
    }));
  }

  /* Google review screenshots: shown only for the images that exist. */
  async function reviewShots() {
    const host = $('[data-review-shots]');
    if (!host) return;
    const results = await Promise.all(REVIEW_SHOTS.map(([file]) => preload(`${IMG}/${file}`)));
    const cards = REVIEW_SHOTS.filter((_, i) => results[i]).map(([file, label, meta]) => {
      const figure = el('figure', 'shot');
      const image = el('img');
      image.src = `${IMG}/${file}`;
      image.alt = `Google 評論截圖：${label}`;
      image.loading = 'lazy';
      figure.append(el('b', '', label), image, el('figcaption', '', meta));
      return figure;
    });
    if (!cards.length) return;
    host.replaceChildren(...cards);
    host.hidden = false;
  }

  async function courseBanner() {
    const course = $('[data-course]');
    const src = `${IMG}/course-hero.jpg`;
    if (course && await preload(src)) course.style.backgroundImage = `url("${src}")`;
  }

  /* 77 helper: common questions answered from the booking notes. */
  function helper() {
    const root = $('[data-helper]');
    if (!root) return;
    const toggle = $('[data-helper-toggle]', root);
    const panel = $('.helper-panel', root);
    const log = $('[data-helper-log]', root);
    const chips = $('[data-helper-chips]', root);
    const setOpen = state => {
      panel.hidden = !state;
      root.classList.toggle('is-open', state);
      toggle.setAttribute('aria-expanded', String(state));
      if (state) {
        if (!log.childElementCount) log.append(el('p', 'a', '你好，我是 77 小幫手。想知道什麼，點下面的問題就可以。'));
        chips.querySelector('button')?.focus();
      } else toggle.focus({ preventScroll: true });
    };
    FAQ.forEach(([question, answer]) => {
      const chip = el('button', '', question);
      chip.type = 'button';
      chip.addEventListener('click', () => {
        log.append(el('p', 'q', question), el('p', 'a', answer));
        log.scrollTo({ top: log.scrollHeight, behavior: reduceMotion() ? 'auto' : 'smooth' });
      });
      chips.append(chip);
    });
    toggle.addEventListener('click', () => setOpen(true));
    $('[data-helper-close]', root).addEventListener('click', () => setOpen(false));
    $$('[data-helper-open]').forEach(button => button.addEventListener('click', () => setOpen(true)));
    document.addEventListener('keydown', event => { if (event.key === 'Escape' && !panel.hidden) setOpen(false); });
  }

  function start() {
    header();
    menu();
    tour();
    helper();
    reviewShots();
    courseBanner();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
