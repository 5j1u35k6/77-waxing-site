/* 官網上線蓋板。77waxing assets/ 與 77select store/ 各一份，內容相同，改一邊要同步。
   用法：<body> 後面放 <script src="…/launch-cover.js" data-site="studio|select" data-other="另一站網址" data-girl="插畫">。
   每台裝置每天、每站顯示一次；網址加 ?cover=1 一定會顯示。要下架時移除這個 script 與 css 即可。 */
(() => {
  const script = document.currentScript;
  const { site, other, girl } = script.dataset;
  const NAMES = { studio: '77Studio', select: '77select' };
  const otherName = NAMES[site === 'studio' ? 'select' : 'studio'];
  const SOCKET = 'wss://77-launch-cheer.max19450.workers.dev/';
  const ROUND = 150; // 幾根木棒疊滿整個蓋板，滿了就清空重疊
  const KEY = '77-launch-cover';

  /* 要不要顯示 */
  const params = new URLSearchParams(location.search);
  const today = new Date().toLocaleDateString('en-CA');
  const remember = () => { try { localStorage.setItem(KEY, today); } catch { /* 無痕模式 */ } };
  const seen = () => { try { return localStorage.getItem(KEY) === today; } catch { return false; } };
  if (params.get('from') === 'cover') { // 剛從另一站的蓋板過來，不再擋一次
    remember();
    params.delete('from');
    history.replaceState(null, '', location.pathname + (params.size ? `?${params}` : '') + location.hash);
    return;
  }
  const forced = params.has('cover');
  const deepLink = location.hash || ['p', 'product', 'collection', 'edit'].some((k) => params.has(k)); // 直接打開某個區塊或商品
  if (!forced && (deepLink || seen() || /bot|crawl|spider|lighthouse/i.test(navigator.userAgent))) return;
  if (!window.HTMLDialogElement) return;

  /* 畫面 */
  const box = document.createElement('dialog');
  box.className = 'lc';
  box.dataset.site = site;
  box.setAttribute('aria-labelledby', 'lc-title');
  box.innerHTML = `
    <div class="lc-sun"></div>
    <canvas aria-hidden="true"></canvas>
    <img class="lc-girl" src="${girl}" alt="77 比著勝利手勢的插畫" width="970" height="1250">
    <canvas aria-hidden="true"></canvas>
    <div class="lc-head"><h2 class="lc-title" id="lc-title"><span>${NAMES[site]}</span> <span>官網上線囉！</span></h2></div>
    <div class="lc-foot">
      <p class="lc-count" hidden></p>
      <div class="lc-row"><button type="button" class="lc-stay">繼續看官網</button><a class="lc-go" href="${other}?from=cover">去 ${otherName}</a></div>
      <button type="button" class="lc-cheer">恭喜77！（粵語）</button>
    </div>`;
  document.body.prepend(box);
  document.documentElement.classList.add('lc-lock');
  box.showModal();
  const $ = (s) => box.querySelector(s);
  const [back, front] = box.querySelectorAll('canvas');
  const girlImg = $('.lc-girl');
  const count = $('.lc-count');
  $('.lc-cheer').focus({ preventScroll: true });
  $('.lc-cheer').blur();

  /* 木棒：同一輪第 n 根的位置固定，所以重新整理或轉向後疊法一樣 */
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const WAX = ['#e58f6b', '#b79bd0', '#d9a441', '#d97c86'];
  const random = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let W = 0, H = 0, chest = 0, places = [];

  function stack(len) {
    const thick = len * 0.14, step = 4, cols = Math.ceil(W / step), ground = new Float32Array(cols), list = [];
    let top = 0;
    for (let n = 0; n < ROUND; n += 1) {
      const rnd = random(n * 7919 + 77);
      let best = null;
      for (let k = 0; k < 14; k += 1) { // 試幾個落點，選最低的
        const x = rnd() * W, a = (rnd() - 0.5) * 0.9, half = (Math.cos(a) * len) / 2, slope = Math.tan(a), up = thick / 2 / Math.cos(a);
        const from = Math.max(0, Math.ceil((x - half) / step)), to = Math.min(cols - 1, Math.floor((x + half) / step));
        let y = 0;
        for (let c = from; c <= to; c += 1) y = Math.max(y, ground[c] + up - (c * step - x) * slope);
        if (!best || y < best.y) best = { x, y, a, slope, up, from, to };
      }
      for (let c = best.from; c <= best.to; c += 1) ground[c] = Math.max(ground[c], best.y + (c * step - best.x) * best.slope + best.up);
      top = Math.max(top, best.y);
      list.push({ x: best.x, y: best.y, a: -best.a, len, thick, wax: rnd() < 0.45 ? WAX[Math.floor(rnd() * WAX.length)] : '', flip: rnd() < 0.5, spin: (rnd() - 0.5) * 5 });
    }
    return { list, top };
  }

  function measure() {
    W = box.clientWidth; H = box.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const c of [back, front]) { c.width = W * dpr; c.height = H * dpr; c.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0); }
    chest = girlImg.offsetHeight * 0.36; // 這個高度以下的木棒疊在 77 前面，以上的在背後，臉不會被蓋住
    let low = 20, high = Math.max(W, H);
    for (let i = 0; i < 12; i += 1) { const mid = (low + high) / 2; if (stack(mid).top < H) low = mid; else high = mid; }
    places = stack(high).list;
  }

  function draw(ctx, s, x, y, a) {
    const { len: l, thick: t } = s;
    ctx.save(); ctx.translate(x, y); ctx.rotate(a); if (s.flip) ctx.scale(-1, 1);
    const wood = new Path2D(); wood.arc(l / 2 - t / 2, 0, t / 2, -Math.PI / 2, Math.PI / 2); wood.arc(t / 2 - l / 2, 0, t / 2, Math.PI / 2, -Math.PI / 2); wood.closePath();
    ctx.fillStyle = '#ecc993'; ctx.fill(wood);
    ctx.save(); ctx.clip(wood);
    ctx.strokeStyle = '#d9ae72'; ctx.lineWidth = Math.max(1, t * 0.07);
    ctx.beginPath(); ctx.moveTo(-l * 0.42, -t * 0.15); ctx.lineTo(l * 0.2, -t * 0.12); ctx.moveTo(-l * 0.2, t * 0.2); ctx.lineTo(l * 0.4, t * 0.17); ctx.stroke();
    if (s.wax) { ctx.fillStyle = s.wax; ctx.beginPath(); ctx.moveTo(l / 2, -t); ctx.lineTo(l * 0.24, -t); ctx.quadraticCurveTo(l * 0.14, -t * 0.1, l * 0.25, t * 0.1); ctx.quadraticCurveTo(l * 0.31, t * 0.4, l * 0.2, t); ctx.lineTo(l / 2, t); ctx.fill(); }
    ctx.restore();
    ctx.strokeStyle = '#7a5530'; ctx.lineWidth = Math.max(1.2, t * 0.09); ctx.stroke(wood);
    ctx.restore();
  }

  /* 動畫：shown 是已經放下（含正在掉）的總數 */
  let shown = null, falling = [], sweep = 0, frame = 0;
  const inRound = () => shown % ROUND;
  const layer = (s) => (s.y < chest ? front : back).getContext('2d');
  const settled = () => (sweep || full ? ROUND : inRound()) - falling.length;

  function render(now) {
    frame = 0;
    for (const c of [back, front]) c.getContext('2d').clearRect(0, 0, W, H);
    let drop = 0;
    if (sweep) {
      const t = (now - sweep - 900) / 700; // 疊滿後停一下再整堆掉下去
      if (t >= 1) { sweep = 0; catchUp(); }
      else if (t > 0) drop = t * t * H * 1.15;
    }
    const still = settled();
    for (let i = 0; i < still; i += 1) draw(layer(places[i]), places[i], places[i].x, H - places[i].y + drop, places[i].a);
    falling = falling.filter((f) => {
      const s = f.s, t = Math.min(1, Math.max(0, (now - f.at) / f.ms)), e = t * t;
      draw(layer(s), s, s.x, -s.len + (H - s.y + s.len) * e, s.a + s.spin * (1 - t));
      return t < 1;
    });
    if (!falling.length && full && !sweep) { full = false; sweep = now; }
    if (falling.length || sweep || full) tick();
  }
  const tick = () => { if (!frame) frame = requestAnimationFrame(render); };

  let target = 0, full = false;
  function dropOne() {
    const s = places[inRound()];
    const now = performance.now(), last = falling[falling.length - 1];
    const ms = calm ? 1 : 420 + 260 * ((H - s.y) / H);
    // 落地時間不早於前一根，堆疊順序才不會亂
    falling.push({ s, ms, at: Math.max(now, last ? last.at + last.ms - ms + 30 : 0) });
    shown += 1;
    if (inRound() === 0) full = true;
    tick();
  }
  function catchUp() {
    if (shown === null) return;
    if (target - shown > ROUND) shown = target; // 離開很久才回來，直接跳到現在的樣子
    while (shown < target && !full && !sweep) dropOne();
    tick();
    const n = target % ROUND;
    count.hidden = !target;
    count.textContent = full || sweep ? '木棒疊滿蓋板，重新開始！' : `大家已經恭喜 ${target.toLocaleString('zh-TW')} 次，再 ${ROUND - n} 根疊滿`;
  }

  /* 共用計數：total 是伺服器上的總數，mine 是還沒被確認的 */
  let total = 0, mine = 0, unsent = 0, joined = false, socket = null, tries = 0, timer = 0, closed = false;
  const update = () => { target = Math.max(target, total + mine); catchUp(); };
  function send() {
    if (timer || !unsent || !socket || socket.readyState !== 1) return;
    const n = Math.min(unsent, 10);
    socket.send(String(n)); unsent -= n;
    timer = setTimeout(() => { timer = 0; send(); }, Math.max(120, n * 100)); // 每秒最多 10 根，不超過伺服器上限
  }
  function connect() {
    if (closed) return;
    try { socket = new WebSocket(SOCKET); } catch { return; }
    socket.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      tries = 0;
      total = m.t; mine = Math.max(0, mine - (m.a || 0));
      if (!joined) { // 第一次拿到總數：先前累積的直接擺好，只有自己剛按的會掉下來
        joined = true; falling = []; full = false; sweep = 0;
        shown = total; target = total;
      }
      update(); send();
    };
    socket.onclose = () => { unsent = mine; if (!closed && (tries += 1) <= 5) setTimeout(connect, 1000 * 2 ** tries); };
  }

  function layout() { falling = []; if (full) { full = false; sweep = 0; } measure(); catchUp(); }
  layout();
  let resizing = 0;
  window.addEventListener('resize', () => { clearTimeout(resizing); resizing = setTimeout(() => { if (!closed && (box.clientWidth !== W || box.clientHeight !== H)) layout(); }, 150); });
  girlImg.addEventListener('load', () => { chest = girlImg.offsetHeight * 0.36; tick(); });

  $('.lc-cheer').addEventListener('click', () => {
    mine += 1; unsent += 1;
    if (shown === null) shown = 0; // 還沒連上共用計數時先自己疊
    update();
    send();
  });
  $('.lc-stay').addEventListener('click', () => box.close());
  $('.lc-go').addEventListener('click', () => { remember(); send(); });
  box.addEventListener('close', () => {
    closed = true; send(); clearTimeout(timer); remember();
    document.documentElement.classList.remove('lc-lock');
    if (socket) socket.close();
    cancelAnimationFrame(frame); box.remove();
  });
  connect();
})();
