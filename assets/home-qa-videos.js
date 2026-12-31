(() => {
  'use strict';
  // 服務 Q&A: the store's 16 @77waxing Reels, served from this site so they look like part of the page.
  // Each entry needs assets/home/qa/<code>.jpg (3:4 cover) and <code>.mp4.
  const REELS = [
    ['DUuGt-Rk3pz', '毛髮太長很尷尬？我處理！'],
    ['DUGhMGBE8sE', '男士熱蠟，試一次就會愛上！'],
    ['DTlAcQUE61G', '腋毛怎麼來？為甚麼會長'],
    ['DR95-4vE6o-', '3 個男士除毛不尷尬小技巧'],
    ['DRKZWu4E-Hw', '擺脫孕期悶熱感'],
    ['DQfzi4mCuJq', '男生除毛很娘？'],
    ['DQIhm6Wk_yM', '熱蠟除毛的生理反應，正常還是不正常'],
    ['DPOe_Akk4NT', '男生熱蠟超可以'],
    ['DLQ0lbzS-rv', '5 個你不能不知的熱蠟後保養'],
    ['DKfIfq6yHbU', '孕期黑色素倍增'],
    ['DKEnFFgSYsV', '熱蠟怕痛、怕尷尬、怕第一次，我都懂'],
    ['DH0JFjtzA4P', '熱蠟流血很可怕？流血怎麼辦'],
    ['DHlXkunTxvL', '流汗有異味，先搞懂汗腺'],
    ['DGmOSY_TaJ1', '剛除毛就泡湯，可能正在傷害你的皮膚'],
    ['DGNabU8zg-R', '陰道、尿道，你分清楚了嗎'],
    ['DDTsBunzhMW', '男生為甚麼要除毛'],
  ];
  const asset = file => `/assets/home/qa/${file}`;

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
    track.innerHTML = REELS.map(([code, title]) => `<div class="qa-card" role="listitem" data-reel="${code}">
      <img src="${asset(`${code}.jpg`)}" alt="" width="720" height="960" loading="lazy" decoding="async">
      <button type="button" class="qa-play" aria-label="播放影片：${title}"><span aria-hidden="true"></span></button>
      <input class="qa-seek" type="range" min="0" max="1000" value="0" aria-label="播放進度：${title}" hidden>
    </div>`).join('');
    host.replaceChildren(nav, track);

    const cards = [...track.children];
    const titleOf = card => REELS[cards.indexOf(card)][1];

    const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

    // Pause a video once it is swiped or scrolled out of sight. A half-hidden card that was just
    // tapped starts out of sight, so only pause videos that have been in view.
    const seen = new WeakSet();
    const watcher = 'IntersectionObserver' in window
      ? new IntersectionObserver(entries => entries.forEach(({ isIntersecting, target }) => {
        if (isIntersecting) seen.add(target);
        else if (seen.delete(target)) target.pause();
      }), { threshold: 0.25 })
      : null;

    function videoFor(card) {
      const existing = card.querySelector('video');
      if (existing) return existing;
      const video = document.createElement('video');
      const play = card.querySelector('.qa-play');
      const seek = card.querySelector('.qa-seek');
      video.playsInline = true;
      video.preload = 'none';
      video.src = asset(`${card.dataset.reel}.mp4`);
      const paint = () => {
        const done = video.duration ? video.currentTime / video.duration : 0;
        seek.value = String(Math.round(done * 1000));
        seek.style.setProperty('--done', `${done * 100}%`);
      };
      video.addEventListener('play', () => {
        cards.forEach(other => { if (other !== card) other.querySelector('video')?.pause(); });
        card.classList.add('is-playing');
        play.setAttribute('aria-label', `暫停影片：${titleOf(card)}`);
      });
      // The cover stays until the first frame is ready, so nothing flashes black.
      video.addEventListener('playing', () => { card.classList.add('is-open'); seek.hidden = false; });
      video.addEventListener('pause', () => {
        card.classList.remove('is-playing');
        play.setAttribute('aria-label', `播放影片：${titleOf(card)}`);
      });
      video.addEventListener('ended', () => { card.classList.remove('is-open'); seek.hidden = true; });
      video.addEventListener('timeupdate', paint);
      video.addEventListener('error', () => {
        card.classList.remove('is-playing', 'is-open');
        seek.hidden = true;
        video.remove();
        watcher?.unobserve(video);
        play.setAttribute('aria-label', `播放影片：${titleOf(card)}`);
      });
      seek.addEventListener('input', () => {
        if (!video.isConnected || !video.duration) return;
        video.currentTime = Number(seek.value) / 1000 * video.duration;
        paint();
      });
      card.querySelector('img').after(video);
      watcher?.observe(video);
      return video;
    }

    track.addEventListener('click', event => {
      const play = event.target.closest('.qa-play');
      if (!play) return;
      const card = play.closest('.qa-card');
      const video = videoFor(card);
      if (!video.paused) return video.pause();
      video.play().catch(() => {});
      // Bring a card peeking in from the edge fully into the strip, without moving the page.
      const box = card.getBoundingClientRect(), strip = track.getBoundingClientRect();
      if (box.left < strip.left || box.right > strip.right) track.scrollBy({ left: box.left - strip.left, behavior: smooth() });
    });

    const prev = nav.querySelector('[data-qa-prev]');
    const next = nav.querySelector('[data-qa-next]');
    const page = dir => track.scrollBy({ left: dir * track.clientWidth, behavior: smooth() });
    const sync = () => {
      prev.disabled = track.scrollLeft <= 2;
      next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 2;
    };
    prev.addEventListener('click', () => page(-1));
    next.addEventListener('click', () => page(1));
    track.addEventListener('scroll', () => requestAnimationFrame(sync), { passive: true });
    track.addEventListener('keydown', event => {
      if (event.target.matches('.qa-seek')) return;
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
