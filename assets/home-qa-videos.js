(() => {
  'use strict';
  // 服務 Q&A: the 16 @77waxing Instagram Reels, in the order the store supplied them.
  const REELS = [
    'DUuGt-Rk3pz', 'DUGhMGBE8sE', 'DTlAcQUE61G', 'DR95-4vE6o-',
    'DRKZWu4E-Hw', 'DQfzi4mCuJq', 'DQIhm6Wk_yM', 'DPOe_Akk4NT',
    'DLQ0lbzS-rv', 'DKfIfq6yHbU', 'DKEnFFgSYsV', 'DH0JFjtzA4P',
    'DHlXkunTxvL', 'DGmOSY_TaJ1', 'DGNabU8zg-R', 'DDTsBunzhMW',
  ];
  const pad = n => String(n).padStart(2, '0');
  const reelUrl = code => `https://www.instagram.com/reel/${code}/`;

  function mount(host) {
    if (!host || host.dataset.ready === '1') return;
    host.dataset.ready = '1';

    const nav = document.createElement('div');
    nav.className = 'qa-nav';
    nav.innerHTML = '<button type="button" data-qa-prev aria-label="上一組影片">‹</button><button type="button" data-qa-next aria-label="下一組影片">›</button>';

    const track = document.createElement('div');
    track.className = 'qa-track';
    track.tabIndex = 0;
    track.setAttribute('role', 'list');
    track.setAttribute('aria-label', '服務 Q&A 影片，可左右滑動');
    track.innerHTML = REELS.map((code, i) => `<figure class="qa-card" role="listitem" data-reel="${code}">
      <div class="qa-frame">
        <iframe data-src="${reelUrl(code)}embed/" loading="lazy" scrolling="no" tabindex="-1" title="IG 影片 ${i + 1}" allow="autoplay; encrypted-media; picture-in-picture"></iframe>
        <button type="button" class="qa-play" aria-label="播放 IG 影片 ${i + 1}"><span aria-hidden="true">▶</span></button>
      </div>
      <figcaption><span>IG 影片 ${pad(i + 1)}</span><a href="${reelUrl(code)}" target="_blank" rel="noopener noreferrer">在 Instagram 開啟 ↗</a></figcaption>
    </figure>`).join('');
    host.replaceChildren(nav, track);

    const load = card => {
      const frame = card.querySelector('iframe');
      if (frame && !frame.src) frame.src = frame.dataset.src;
    };
    const cards = [...track.children];
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(entries => entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        load(entry.target);
        io.unobserve(entry.target);
      }), { root: track, rootMargin: '0px 60% 0px 60%' });
      // Wait until the section is near the viewport before touching Instagram.
      const outer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        outer.disconnect();
        cards.forEach(card => io.observe(card));
      }, { rootMargin: '400px 0px' });
      outer.observe(host);
    } else cards.slice(0, 3).forEach(load);

    // Tap to interact with a video; the overlay keeps swipes on the strip otherwise.
    track.addEventListener('click', event => {
      const play = event.target.closest('.qa-play');
      if (!play) return;
      const card = play.closest('.qa-card');
      load(card);
      cards.forEach(other => other.classList.toggle('is-playing', other === card));
    });

    const prev = nav.querySelector('[data-qa-prev]');
    const next = nav.querySelector('[data-qa-next]');
    const page = dir => track.scrollBy({ left: dir * track.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const sync = () => {
      prev.disabled = track.scrollLeft <= 2;
      next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 2;
    };
    prev.addEventListener('click', () => page(-1));
    next.addEventListener('click', () => page(1));
    track.addEventListener('scroll', () => requestAnimationFrame(sync), { passive: true });
    track.addEventListener('keydown', event => {
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        page(event.key === 'ArrowRight' ? 1 : -1);
      }
    });
    window.addEventListener('resize', sync, { passive: true });
    sync();
  }

  const start = () => document.querySelectorAll('[data-qa-videos]').forEach(mount);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
