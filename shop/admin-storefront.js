// 77select 後台「前台內容」：管理新版前台的明星商品、贈品點數、常見問題、客人好評、
// 每個商品的前台文字／圖片／搭配，以及建立設計稿裡的組合商品。
import { getApps } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { collection, doc, getDoc, getFirestore, onSnapshot, runTransaction, serverTimestamp, setDoc } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { FAQ, GIFTS, PAIRS, PRODUCTS, REVIEWS, REVIEW_PHOTOS, SETTINGS, STARS } from "./store/catalog.js?v=20261202-points1";
import { DETAILS } from "./store/details.js?v=20261201-store1";
import { bundleParts, normalizeVariants, partsStock, variantGiftPoints } from "./store/pricing.js?v=20261202-points1";

const APP = "77waxing-shop-admin";
const SITE = "https://5j1u35k6.github.io/77-waxing-site/shop/";
let auth, db, products = [], shop = {}, active = false, editing = "", unsubs = [], authVersion = 0, dirty = false;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const num = (v) => Math.max(0, Math.round(Number(v) || 0));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const absImg = (src) => /^https?:|^data:/.test(src || "") ? src : src ? SITE + src : "";

async function waitApp() {
  for (let i = 0; i < 160; i += 1) { const app = getApps().find((a) => a.name === APP); if (app) return app; await sleep(50); }
  throw new Error("admin app timeout");
}
function flash(text, error = false) {
  if (error) { alert(text); return; }
  const m = $("#admin-message"); if (m) { m.textContent = text; setTimeout(() => { if (m.textContent === text) m.textContent = ""; }, 3000); }
}
const sf = () => (shop.storefront && typeof shop.storefront === "object" ? shop.storefront : {});
const fidToSlug = new Map(Object.entries(PRODUCTS).filter(([, d]) => d.fid).map(([s, d]) => [d.fid, s]));
const slugOf = (p) => String(p.store?.slug || fidToSlug.get(p.id) || p.id);
function slugOptions(selected = "", blank = true) {
  const seen = new Map();
  products.forEach((p) => seen.set(slugOf(p), (p.store?.name || PRODUCTS[slugOf(p)]?.name || p.name) + (p.active === false ? "（下架）" : "")));
  Object.entries(PRODUCTS).forEach(([s, d]) => { if (!seen.has(s)) seen.set(s, d.name + "（尚未建立）"); });
  return (blank ? '<option value="">—</option>' : "") + [...seen].map(([s, n]) => `<option value="${esc(s)}" ${s === selected ? "selected" : ""}>${esc(n)}</option>`).join("");
}
function variantOptions(selected = "") {
  return '<option value="">（不扣庫存，只記錄名稱）</option>' + products.flatMap((p) => normalizeVariants(p).map((v) => {
    const key = `${p.id}::${v.id}`;
    return `<option value="${esc(key)}" ${key === selected ? "selected" : ""}>${esc(p.name)}｜${esc([v.name, v.capacity].filter(Boolean).join(" "))}</option>`;
  })).join("");
}

/* ---------- 組合內容（扣單品庫存） ---------- */
const isBundle = (p) => Boolean(p.store?.bundle ?? PRODUCTS[slugOf(p)]?.bundle);
function stockOf(productId, variantId) {
  const p = products.find((x) => x.id === productId);
  return p ? normalizeVariants(p).find((v) => v.id === variantId)?.stock ?? 0 : 0;
}
// 組合某個規格目前還能賣幾組；沒有設定組合內容時回傳 null（沿用組合自己的庫存）。
const bundleStock = (p, vid) => (isBundle(p) ? partsStock(bundleParts(p, vid), stockOf) : null);
// 組合可以選的單品：所有不是組合的商品規格（含試用瓶、小瓶）。
function partOptions(selected = "") {
  const rows = products.filter((p) => !isBundle(p)).sort((a, b) => num(a.store?.sort ?? PRODUCTS[slugOf(a)]?.sort ?? 999) - num(b.store?.sort ?? PRODUCTS[slugOf(b)]?.sort ?? 999));
  return '<option value="">— 選擇單品 —</option>' + rows.flatMap((p) => normalizeVariants(p).map((v) => {
    const key = `${p.id}::${v.id}`;
    const label = `${nameOf(p)}｜${p.store?.specs?.[v.id] || [v.name, v.capacity].filter(Boolean).join(" ")}（庫存 ${v.stock}）`;
    return `<option value="${esc(key)}" ${key === selected ? "selected" : ""}>${esc(label)}</option>`;
  })).join("");
}
function partRow(part = {}) {
  const key = part.productId ? `${part.productId}::${part.variantId || "default"}` : "";
  return `<div class="sfv-part"><select data-part aria-label="組合裡的單品">${partOptions(key)}</select>
    <label class="sfv-part-qty">×<input data-part-qty type="number" min="1" step="1" value="${Math.max(1, num(part.qty || 1))}" aria-label="每組用幾件"></label>
    <button type="button" class="sfv-part-rm" data-rm-part aria-label="移除這個單品">✕</button></div>`;
}
function partsHtml(parts, show) {
  return `<div class="sfv-parts" data-parts ${show ? "" : "hidden"}>
    <b>組合內容<small>賣出 1 組就扣下面每個單品的庫存（贈品也要列進來）</small></b>
    ${parts.map(partRow).join("")}
    <button type="button" class="sfv-part-add" data-add-part>＋ 加一個單品</button>
  </div>`;
}
function readParts(tile) {
  const out = [];
  $$(".sfv-part", tile).forEach((row) => {
    const [productId = "", variantId = ""] = ($("[data-part]", row).value || "").split("::");
    if (!productId) return;
    const qty = Math.max(1, num($("[data-part-qty]", row).value));
    const same = out.find((x) => x.productId === productId && x.variantId === variantId);
    if (same) same.qty += qty; else out.push({ productId, variantId, qty });
  });
  return out;
}
// 編輯中：依目前選的單品即時算「可賣幾組」。
function paintPartsStock(tile) {
  if (!tile) return;
  const box = $("[data-derived]", tile), stockIn = $("[data-stock], [data-new-stock]", tile);
  const on = $("#sfp-bundle")?.checked, parts = on ? readParts(tile) : [];
  const n = parts.length ? partsStock(parts, stockOf) : null;
  if (box) { box.hidden = n === null; box.textContent = n === null ? "" : `可賣 ${n} 組`; box.title = "依組合內容裡每個單品的庫存算出來"; }
  if (stockIn) stockIn.closest("label").hidden = n !== null;
}

/* ---------- repeatable rows ---------- */
// cols: [{ f, label, type: text|number|textarea|select, options(fn), wide }]
function rowsHtml(key, cols, rows) {
  return `<div class="sf-rows" data-rows="${key}">${rows.map((row, i) => `<div class="sf-row">
    <div class="sf-row-fields">${cols.map((c) => {
      const v = row[c.f] ?? "";
      const input = c.type === "textarea" ? `<textarea data-f="${c.f}" rows="${c.rows || 3}">${esc(v)}</textarea>`
        : c.type === "select" ? `<select data-f="${c.f}">${c.options(String(v))}</select>`
        : `<input data-f="${c.f}" type="${c.type || "text"}" value="${esc(v)}" ${c.type === "number" ? 'min="0"' : ""}>`;
      return `<div class="field ${c.wide ? "sf-wide" : ""}"><label>${esc(c.label)}</label>${input}</div>`;
    }).join("")}</div>
    <div class="sf-row-tools"><button type="button" class="mini-btn" data-move="-1" data-i="${i}" title="上移">↑</button><button type="button" class="mini-btn" data-move="1" data-i="${i}" title="下移">↓</button><button type="button" class="mini-btn danger-text" data-del="${i}">刪除</button></div>
  </div>`).join("")}<button type="button" class="secondary-btn sf-add" data-add="${key}">＋ 新增一列</button></div>`;
}
function readRows(key) {
  return $$(`[data-rows="${key}"] > .sf-row`).map((r) => Object.fromEntries($$("[data-f]", r).map((i) => [i.dataset.f, i.value.trim()])));
}

/* ---------- sections ---------- */
const COLS = {
  stars: [{ f: "slug", label: "商品", type: "select", options: (v) => slugOptions(v) }, { f: "rank", label: "小標（例如：明星組合・早上趕時間）" }, { f: "why", label: "一句話說明", wide: true }, { f: "save", label: "優惠說明（留白會自動顯示原價／省多少）", wide: true }],
  gifts: [{ f: "name", label: "贈品名稱" }, { f: "size", label: "容量" }, { f: "points", label: "需要點數", type: "number" }, { f: "variant", label: "對應庫存規格（接單時扣庫存）", type: "select", options: (v) => variantOptions(v), wide: true }, { f: "img", label: "圖片網址（可留白）", wide: true }],
  faq: [{ f: "group", label: "分類（例如：訂購、出貨與贈品）" }, { f: "q", label: "問題", wide: true }, { f: "a", label: "回答（可用 <b>粗體</b>、<a href=\"#c-powder\">連結</a>）", type: "textarea", wide: true }],
  reviews: [{ f: "name", label: "來源（例如：LINE 客人）" }, { f: "prod", label: "相關商品", type: "select", options: (v) => slugOptions(v) }, { f: "text", label: "客人的話", type: "textarea", rows: 2, wide: true }],
  upsell: [{ f: "slug", label: "商品", type: "select", options: (v) => slugOptions(v) }, { f: "v", label: "規格順序（0 = 第一個）", type: "number" }, { f: "why", label: "推薦理由", wide: true }],
  pairs: [{ f: "slug", label: "搭配商品", type: "select", options: (v) => slugOptions(v) }, { f: "v", label: "規格順序（0 = 第一個）", type: "number" }, { f: "why", label: "為什麼一起用", wide: true }],
};
function defaultGifts() {
  return GIFTS.map((g) => {
    const def = g.slug ? PRODUCTS[g.slug] : null;
    const fv = def?.variants?.[g.v]?.fv;
    return { name: g.name, size: g.size, points: g.points, variant: def?.fid && fv ? `${def.fid}::${fv}` : "", img: absImg(g.img) };
  });
}
function currentRows() {
  const s = sf();
  return {
    stars: Array.isArray(s.stars) && s.stars.length ? s.stars : STARS.map((x) => ({ ...x, save: "" })),
    gifts: Array.isArray(s.gifts) && s.gifts.length ? s.gifts.map((g) => ({ ...g, variant: g.productId ? `${g.productId}::${g.variantId}` : "" })) : defaultGifts(),
    faq: Array.isArray(s.faq) && s.faq.length ? s.faq : FAQ,
    reviews: Array.isArray(s.reviews) && s.reviews.length ? s.reviews : REVIEWS,
    upsell: Array.isArray(s.upsell) && s.upsell.length ? s.upsell : [["sunscreen", 0, "每天出門最後一步，怕油膩的人最愛"], ["toner", 0, "熱銷 No.1，所有膚質的第一步"], ["gel", 0, "77 最推薦，0–99 歲都能用"]].map(([slug, v, why]) => ({ slug, v, why })),
  };
}

function seedPanel() {
  const missing = Object.entries(PRODUCTS).filter(([slug, d]) => !d.fid && !products.some((p) => slugOf(p) === slug));
  const rows = Object.entries(PRODUCTS).map(([slug, d]) => {
    const p = products.find((x) => slugOf(x) === slug);
    return `<tr><td>${esc(d.name)}</td><td>${p ? (p.active === false ? "已建立・下架中" : "已上架") : "<b>尚未建立</b>（前台顯示「即將開賣」）"}</td></tr>`;
  }).join("");
  return `<details class="panel sf-panel" ${missing.length ? "open" : ""}><summary><b>新版商品對照</b><span>${missing.length ? `還有 ${missing.length} 個商品要建立` : "全部已建立"}</span></summary>
    <p class="sf-help">新版前台有 5 個明星組合和水光防曬，後台原本沒有這些商品。按下建立後，會用設計稿的價格與圖片建立商品（之後可以在「商品」頁籤調整價格與庫存）。組合不累積贈品點數，組合附贈的小樣只寫在訂單上、不扣庫存。</p>
    <div class="table-wrap"><table class="admin-table" style="min-width:0"><thead><tr><th>前台商品</th><th>狀態</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${missing.length ? `<div class="sf-inline"><div class="field"><label>每個規格的初始庫存</label><input id="sf-seed-stock" type="number" min="0" value="20"></div><button type="button" class="primary-btn" id="sf-seed">建立 ${missing.length} 個商品</button></div>` : ""}
  </details>`;
}
function basicPanel() {
  const s = { ...SETTINGS, ...sf() };
  const chk = (id, on, label) => `<label class="check-line"><input id="${id}" type="checkbox" ${on ? "checked" : ""}><span>${label}</span></label>`;
  return `<details class="panel sf-panel" open><summary><b>基本設定</b><span>免運門檻、宅配、贈品點數</span></summary>
    <div class="settings-grid">
      <div class="field wide"><label>最上方標語</label><input id="sf-motto" value="${esc(s.motto || "找到適合自己的保養，比買很多更重要")}"></div>
      <div class="field"><label>店到店免運門檻（NT$）</label><input id="sf-free711" type="number" min="0" value="${num(s.free711)}"></div>
      <div class="field"><label>LINE 官方帳號 ID</label><input id="sf-line" value="${esc(s.lineId)}"></div>
      ${chk("sf-home", s.enableHome, "開放宅配（需先部署新版 Firestore 規則，否則顧客會送單失敗）")}
      <div class="field"><label>宅配免運門檻（NT$）</label><input id="sf-freehome" type="number" min="0" value="${num(s.freeHome)}"></div>
      <div class="field"><label>宅配運費（0 = 由 77 在 LINE 確認）</label><input id="sf-homefee" type="number" min="0" value="${num(s.homeFee)}"></div>
      <div></div>
      ${chk("sf-gifts", s.giftsEnabled !== false, "開放購物車自選贈品（每瓶正裝 1 點）")}
      <div class="field"><label>多少錢算 1 點（預設 1380，大瓶會自動算多點）</label><input id="sf-pointprice" type="number" min="1" value="${num(s.pointPrice) || 1380}"></div>
    </div>
    <p class="sf-help">7-11／全家運費、自取、付款方式在「商店設定」頁籤。</p>
  </details>`;
}
function listPanel(key, title, sub, help, open = false) {
  return `<details class="panel sf-panel" ${open ? "open" : ""}><summary><b>${title}</b><span>${sub}</span></summary><p class="sf-help">${help}</p>${rowsHtml(key, COLS[key], currentRows()[key])}</details>`;
}

/* ---------- 前台樣子的商品編輯 ---------- */
const SEED_PREFIX = "select-";
const OIL = { id: "AHZlpxLifX5PLZ4xXogl", variant: "cd2b8a0f-dd22-489d-bc68-6c1df35beb63", capacity: "30ml" };
let tab = "products", slide = 0, loaded = {}, autoRan = false, gotProducts = false, gotShop = false;
const money = (n) => "NT$" + num(n).toLocaleString("en-US");
const nameOf = (p) => p.store?.name || PRODUCTS[slugOf(p)]?.name || p.name || "未命名商品";
function slidesOf(p) {
  const s = p.store || {}, def = PRODUCTS[slugOf(p)] || {};
  if (Array.isArray(s.slides) && s.slides.length) return s.slides;
  if (def.slides?.length) return def.slides.map((x) => absImg(x.src));
  const media = (Array.isArray(p.media) ? p.media : []).map((m) => m?.url).filter(Boolean);
  return media.length ? media : p.imageUrl ? [p.imageUrl] : [];
}
function groupOf(p) {
  const s = p.store || {}, def = PRODUCTS[slugOf(p)] || {};
  if (p.active === false) return "off";
  if (s.hidden) return "hidden";
  if (s.bundle ?? def.bundle) return "bundle";
  const cats = Array.isArray(s.cats) && s.cats.length ? s.cats : def.cats || [];
  return cats.includes("face") ? "face" : cats.includes("body") ? "body" : "face";
}
function cardHtml(p) {
  const vs = normalizeVariants(p).map((v) => ({ ...v, stock: bundleStock(p, v.id) ?? v.stock })), img = slidesOf(p)[0];
  const stock = vs.reduce((sum, v) => sum + v.stock, 0);
  const low = vs.some((v) => v.stock <= 3);
  const state = p.active === false ? "下架中" : p.store?.hidden ? "前台隱藏" : stock ? "上架中" : "已售完";
  return `<button type="button" class="sfv-card" data-edit="${esc(p.id)}">
    <span class="sfv-pimg">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : `<i>${esc(nameOf(p).slice(0, 2))}</i>`}</span>
    <span class="sfv-pinfo"><small>${esc(p.store?.catLabel || PRODUCTS[slugOf(p)]?.catLabel || p.category || "")}</small><b>${esc(nameOf(p))}</b>
    <span class="sfv-price">${money(Math.min(...vs.map((v) => v.priceTWD)))}${vs.length > 1 ? " 起" : ""}</span>
    <em class="${p.active === false || !stock ? "off" : low ? "low" : ""}">${state}・庫存 ${stock}${low && stock ? "（有規格快沒了）" : ""}</em></span>
  </button>`;
}
function missingSeeds() { return Object.entries(PRODUCTS).filter(([slug, d]) => !d.fid && !products.some((p) => slugOf(p) === slug)); }
function gridView() {
  const groups = [["bundle", "明星組合"], ["face", "臉部保養"], ["body", "身體保養"], ["hidden", "前台隱藏"], ["off", "下架中"]];
  const sorted = [...products].sort((a, b) => num(a.store?.sort ?? PRODUCTS[slugOf(a)]?.sort ?? 999) - num(b.store?.sort ?? PRODUCTS[slugOf(b)]?.sort ?? 999));
  const missing = missingSeeds();
  return `<p class="sfv-lead">跟前台一樣的商品卡片，點一下就能改名稱、價格、庫存、圖片和介紹。</p>
    ${missing.length ? `<div class="sfv-note">還有 ${missing.length} 個新版商品沒建立（${missing.map(([, d]) => esc(d.name)).join("、")}），正在自動建立…若一直停在這裡，請到「基本設定」按建立。</div>` : ""}
    ${groups.map(([key, label]) => {
      const list = sorted.filter((p) => groupOf(p) === key);
      return list.length ? `<section class="sfv-group"><h3>${label}<small>${list.length} 個</small></h3><div class="sfv-grid">${list.map(cardHtml).join("")}</div></section>` : "";
    }).join("")}`;
}
function editorView(p) {
  const s = p.store || {}, slug = slugOf(p), def = PRODUCTS[slug] || {};
  const cats = Array.isArray(s.cats) && s.cats.length ? s.cats : def.cats || [];
  const bundle = Boolean(s.bundle ?? def.bundle);
  const pairs = Array.isArray(s.pairs) ? s.pairs : (PAIRS[slug] || []).map(([ps, v, why]) => ({ slug: ps, v, why }));
  const variants = normalizeVariants(p), imgs = slidesOf(p);
  const legacy = !Array.isArray(p.variants) || !p.variants.length;
  loaded = Object.fromEntries(variants.map((v) => [v.id, v.stock]));
  slide = Math.min(slide, Math.max(0, imgs.length - 1));
  const tags = Array.isArray(s.tags) && s.tags.length ? s.tags : def.tags || [];
  return `<div class="sfv-edit" data-id="${esc(p.id)}">
    <div class="sfv-crumb"><button type="button" class="sfv-back" data-back>← 全部商品</button><span>${esc(nameOf(p))}</span><a href="https://5j1u35k6.github.io/77select/#${esc(s.slug || slug)}" target="_blank" rel="noopener">在前台看 ↗</a></div>
    <div class="sfv-wrap">
      <div class="sfv-left">
        <div class="sfv-stage">${imgs.length ? `<img src="${esc(imgs[slide])}" alt="">` : `<i>還沒有圖片</i>`}
          ${imgs.length > 1 ? `<button type="button" class="sfv-arrow prev" data-slide="-1" aria-label="上一張">‹</button><button type="button" class="sfv-arrow next" data-slide="1" aria-label="下一張">›</button><span class="sfv-dots">${imgs.map((_, i) => `<i class="${i === slide ? "on" : ""}"></i>`).join("")}</span>` : ""}
        </div>
        <details class="sfv-more"><summary>換商品圖片</summary><p class="sf-help">一行一張圖片網址，第一張是封面。留白會用新版設計的圖片；要上傳新圖，可以在「商品」頁籤上傳後把網址貼過來。</p><textarea id="sfp-slides" rows="4" placeholder="${esc(imgs.join("\n"))}">${esc((Array.isArray(s.slides) ? s.slides : []).join("\n"))}</textarea></details>
      </div>
      <div class="sfv-card2">
        <input id="sfp-catlabel" class="sfv-cat" value="${esc(s.catLabel || def.catLabel || "")}" placeholder="分類（例如：臉部保養）" aria-label="分類文字">
        <input id="sfp-name" class="sfv-h1" value="${esc(s.name || def.name || p.name)}" aria-label="商品名稱">
        <input id="sfp-tags" class="sfv-tags" value="${esc(tags.join("｜"))}" placeholder="特色，用｜分開" aria-label="特色標籤">
        <div class="sfv-vars ${bundle ? "is-bundle" : ""}">${variants.map((v) => {
          const dv = (def.variants || []).find((x) => x.fv === v.id || (x.key && s.variantKeys?.[v.id] === x.key));
          const auto = variantGiftPoints({ ...p, store: { ...(p.store || {}), bundle, giftPoints: {} } }, v, num(sf().pointPrice) || 1380, (id) => products.find((x) => x.id === id));
          const raw = [v.name, v.capacity].filter(Boolean).join("｜");
          const parts = bundleParts(p, v.id), derived = bundle && parts.length ? partsStock(parts, stockOf) : null;
          return `<div class="sfv-var" data-vid="${esc(v.id)}">
            <input class="sfv-spec" data-spec="${esc(v.id)}" value="${esc(s.specs?.[v.id] || dv?.spec || "")}" placeholder="${esc(raw || "規格名稱")}" aria-label="前台顯示的規格">
            <label class="sfv-price-in">NT$<input data-price="${esc(v.id)}" type="number" min="0" value="${v.priceTWD}" aria-label="價格"></label>
            <div class="sfv-mini">
              <label ${derived !== null ? "hidden" : ""}>庫存<input data-stock="${esc(v.id)}" type="number" min="0" value="${v.stock}"></label>
              <span class="sfv-derived" data-derived ${derived === null ? "hidden" : ""}>${derived === null ? "" : `可賣 ${derived} 組`}</span>
              <label>點數<input data-points="${esc(v.id)}" type="number" min="0" value="${esc(s.giftPoints?.[v.id] ?? "")}" placeholder="${auto}"></label>
              <label title="2 件以上的單價，0 = 不打折">2 件起單價<input data-bulk="${esc(v.id)}" type="number" min="0" value="${v.bulkMinQty >= 2 ? v.bulkPriceTWD : 0}"></label>
            </div>
            ${raw && raw !== (s.specs?.[v.id] || dv?.spec) ? `<small class="sfv-raw">後台規格：${esc(raw)}</small>` : ""}
            ${legacy ? "" : partsHtml(parts, bundle)}
          </div>`;
        }).join("")}${legacy ? "" : `<button type="button" class="sfv-var sfv-add-var" data-add-var>＋ 新增${bundle ? "組合" : "規格"}<small>例如另一種搭配或容量</small></button>`}</div>
        ${legacy ? `<p class="sf-help">這個商品還是舊格式（沒有規格），價格和庫存請在「商品」頁籤修改。</p>` : ""}
        <div class="sfv-bundle">
          <label>附贈（可留白）<input id="sfp-gift" value="${esc(s.bundleGift ?? def.gift ?? "")}" placeholder="例如：C粉 試用瓶"></label>
          <label>原價（顯示省多少，可留白）<input id="sfp-original" type="number" min="0" value="${esc(s.original ?? def.original ?? "")}"></label>
        </div>
        <div class="sfv-toggles">
          <label class="sfv-switch"><input type="checkbox" id="sfp-active" ${p.active !== false ? "checked" : ""}><span>上架販售</span></label>
          <label class="sfv-switch"><input type="checkbox" data-cat="face" ${cats.includes("face") ? "checked" : ""}><span>臉部保養</span></label>
          <label class="sfv-switch"><input type="checkbox" data-cat="body" ${cats.includes("body") ? "checked" : ""}><span>身體保養</span></label>
          <label class="sfv-switch"><input type="checkbox" id="sfp-bundle" ${bundle ? "checked" : ""}><span>組合（不累積點數）</span></label>
          <label class="sfv-switch"><input type="checkbox" id="sfp-hidden" ${s.hidden ? "checked" : ""}><span>先不在前台顯示</span></label>
        </div>
        <details class="sfv-more"><summary>卡片短語、角標、排序、網址</summary><div class="sfv-fields">
          <label>卡片短語<input id="sfp-badge" value="${esc(s.badge ?? def.badge ?? "")}"></label>
          <label>角標（例如：🔥 熱銷 No.1）<input id="sfp-hot" value="${esc(s.hot ?? def.hot ?? "")}"></label>
          <label>排列順序（小的在前）<input id="sfp-sort" type="number" value="${esc(s.sort ?? def.sort ?? "")}"></label>
          <label>網址代號（英文小寫和 -）<input id="sfp-slug" value="${esc(s.slug || slug)}"></label>
        </div></details>
        <button type="button" class="sfv-save" id="sfp-save">儲存這個商品</button>
        <p class="sfv-hint">價格、庫存、上下架、規格和介紹會一起儲存。庫存若在你編輯時剛好有訂單扣掉，會用「你改的差額」加減，不會蓋掉。${bundle ? "組合設定了內容後，接單時扣的是裡面每個單品的庫存，組合能賣幾組也依單品庫存自動計算。" : ""}</p>
      </div>
    </div>
    <section class="sfv-detail">
      <div class="sfv-detail-head"><h2>商品介紹</h2><span class="sf-help">直接點文字就能改，跟前台看到的一樣。</span></div>
      <div class="sfv-rich-tools" role="toolbar" aria-label="介紹編輯工具">
        <button type="button" data-rich="add" disabled>＋ 在下面加一項</button>
        <button type="button" data-rich="del" disabled>刪除這項</button>
        <button type="button" data-rich="reset">回到預設內容</button>
        <span class="sfv-rich-where" aria-live="polite">先點一下要改的地方</span>
      </div>
      <textarea id="sfp-detail" hidden>${esc(s.detailHtml || DETAILS[slug] || "")}</textarea>
      <div class="sfv-preview" id="sfp-preview"></div>
    </section>
    <section class="sfv-detail"><h2>搭配一起用</h2><p class="sf-help">商品頁「搭配一起用」和購物車「順便帶一瓶？」會推薦這些。</p>${rowsHtml("pairs", COLS.pairs, pairs)}</section>
  </div>`;
}
const PREVIEW_VARS = ":host{--bg:#f6efe6;--ink:#392b23;--soft:#6f5d50;--card:#fffdf9;--line:#e6d9ca;--rust:#a65331;--rust-ink:#a65331;--sand:#ead8c3;--sand2:#d9bb9a;--chip:#f3e7da;display:block}.pv{background:var(--card);color:var(--ink);font:16px/1.7 'Noto Sans TC','PingFang TC',sans-serif;border-radius:24px;padding:4px 26px 26px}";
function paintPreview() {
  const host = $("#sfp-preview"); if (!host) return;
  const root = host.shadowRoot || host.attachShadow({ mode: "open" });
  const html = $("#sfp-detail").value;
  const box = document.createElement("div"); box.className = "pv";
  // 只拿來預覽：去掉 script 與 on* 屬性。
  const tpl = document.createElement("template"); tpl.innerHTML = html;
  tpl.content.querySelectorAll("script,iframe,object,embed").forEach((n) => n.remove());
  tpl.content.querySelectorAll("*").forEach((n) => [...n.attributes].forEach((a) => { if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) n.removeAttribute(a.name); }));
  tpl.content.querySelectorAll("img[src]").forEach((i) => { i.src = absImg(i.getAttribute("src")); });
  box.append(tpl.content);
  box.contentEditable = "true"; box.spellcheck = false;
  box.querySelectorAll("details").forEach((d) => { d.open = true; });
  const wrap = document.createElement("div"); wrap.className = "pvwrap";
  const p = products.find((x) => x.id === editing);
  const auto = p && !box.querySelector(".keys") ? autoContents(p) : null;
  if (auto) { auto.classList.add("pv", "pv-auto"); auto.title = "依規格自動產生，改規格名稱或價格就會更新"; wrap.append(auto); }
  wrap.append(box);
  root.replaceChildren(Object.assign(document.createElement("link"), { rel: "stylesheet", href: SITE + "store/store.css?v=20261201-store2" }), Object.assign(document.createElement("style"), { textContent: PREVIEW_VARS + EDIT_CSS }), wrap);
  richItem = null; richTools();
  box.addEventListener("input", syncRich);
  box.addEventListener("paste", (e) => { e.preventDefault(); document.execCommand("insertText", false, e.clipboardData.getData("text/plain")); });
  const pick = (e) => {
    const sel = root.getSelection?.() || document.getSelection();
    const node = e.type === "click" ? e.composedPath()[0] : sel?.anchorNode;
    const hit = itemOf(node, box);
    if (hit || e.type === "click") { richItem = hit; richTools(); }
  };
  box.addEventListener("click", pick); box.addEventListener("keyup", pick);
  // 編輯時點 summary 不要收合。
  box.addEventListener("click", (e) => { if (e.composedPath()[0]?.closest?.("summary")) e.preventDefault(); });
}
// 跟前台 store.js 的 contentsBlock 一樣：單品自動列出各規格與價格（跟組合的「組合內容」同樣式）。
function autoContents(p) {
  if (p.store?.bundle ?? PRODUCTS[slugOf(p)]?.bundle) return null;
  const s = p.store || {}, def = PRODUCTS[slugOf(p)] || {};
  const rows = normalizeVariants(p).map((v) => {
    const dv = (def.variants || []).find((x) => x.fv === v.id);
    const spec = s.specs?.[v.id] || dv?.spec || [v.name, v.capacity].filter(Boolean).join("｜");
    return [spec.replace("｜", " "), money(v.priceTWD)];
  });
  const box = document.createElement("div"); box.contentEditable = "false";
  const h = document.createElement("h2"); h.textContent = "商品內容";
  const ul = document.createElement("ul"); ul.className = "keys";
  rows.forEach(([a, b]) => { const li = document.createElement("li"); li.textContent = (s.name || def.name || p.name) + " "; const sp = document.createElement("span"); sp.textContent = `${a}・${b}`; li.append(sp); ul.append(li); });
  box.append(h, ul);
  const base = Math.min(...normalizeVariants(p).map((v) => v.priceTWD)), orig = num(s.original ?? def.original), gift = s.bundleGift ?? def.gift ?? "";
  if (orig > base || gift) {
    const sv = document.createElement("p"); sv.className = "setsave";
    sv.textContent = [orig > base ? `原價 ${money(orig)}　特價 ${money(base)}，省 ${money(orig - base)}` : "", gift ? `再送 ${gift}` : ""].filter(Boolean).join("　");
    box.append(sv);
  }
  return box;
}
const EDIT_CSS = ".pvwrap{background:var(--card);border-radius:24px}.pv-auto{padding-bottom:0!important;opacity:.85}.pv[contenteditable=true]{outline:none;min-height:120px}.pv [data-on]{outline:2px dashed #a65331;outline-offset:3px;border-radius:6px}.pv[contenteditable=true]:focus-within{box-shadow:inset 0 0 0 2px rgba(166,83,49,.25);border-radius:24px}";
const ITEM = "li,tr,p,h2,h3,details,.tip,dt,dd";
let richItem = null;
const LABEL = { LI: "這一項", TR: "這一列", P: "這段文字", H2: "這個標題", H3: "這個標題", DETAILS: "這個區塊", DIV: "這個區塊", DT: "這個欄位", DD: "這個欄位" };
function itemOf(node, box) {
  const el = node?.nodeType === 3 ? node.parentElement : node;
  const li = el?.closest?.("li,tr");
  if (li && box.contains(li)) return li;
  const blk = el?.closest?.(ITEM);
  return blk && box.contains(blk) && blk !== box ? blk : null;
}
function richTools() {
  const host = $("#sfp-preview"); if (!host?.shadowRoot) return;
  host.shadowRoot.querySelectorAll("[data-on]").forEach((n) => n.removeAttribute("data-on"));
  const has = Boolean(richItem?.isConnected);
  if (has) richItem.setAttribute("data-on", "");
  $$("[data-rich=add],[data-rich=del]").forEach((b) => { b.disabled = !has; });
  const where = $(".sfv-rich-where");
  if (where) where.textContent = has ? `選到${LABEL[richItem.tagName] || "這一項"}：「${richItem.textContent.replace(/[✓\s]+/g, " ").trim().slice(0, 14)}」` : "先點一下要改的地方";
}
function syncRich() {
  const box = $("#sfp-preview")?.shadowRoot?.querySelector(".pv[contenteditable=true]"); if (!box) return;
  const copy = box.cloneNode(true);
  copy.querySelectorAll("[data-on]").forEach((n) => n.removeAttribute("data-on"));
  copy.querySelectorAll("details[open]").forEach((n) => n.removeAttribute("open"));
  copy.querySelectorAll("img[src]").forEach((i) => { const src = i.getAttribute("src"); if (src.startsWith(SITE)) i.setAttribute("src", src.slice(SITE.length)); });
  $("#sfp-detail").value = copy.innerHTML.trim();
  dirty = true;
}
function richAction(kind) {
  const p = products.find((x) => x.id === editing);
  if (kind === "reset") {
    if (!confirm("要把商品介紹換回新版設計的預設內容嗎？（按儲存後才會生效）")) return;
    $("#sfp-detail").value = DETAILS[slugOf(p)] || ""; dirty = true; paintPreview(); return;
  }
  if (!richItem?.isConnected) return;
  if (kind === "del") {
    const parent = richItem.parentElement;
    if (["LI", "TR"].includes(richItem.tagName) && parent.children.length === 1) return flash("清單至少要留一項。", true);
    richItem.remove(); richItem = null;
  } else {
    const copy = richItem.cloneNode(true);
    copy.removeAttribute("data-on");
    const leaves = [...copy.querySelectorAll("*")].filter((n) => !n.children.length && n.textContent.trim() && !n.classList.contains("ck"));
    leaves.forEach((n) => { n.textContent = /^(B|STRONG|SUMMARY|DT)$/.test(n.tagName) ? "新的標題" : "新的內容"; });
    if (!copy.children.length) copy.textContent = "新的內容";
    richItem.after(copy); richItem = copy;
  }
  richTools(); syncRich();
}

/* ---------- 版面 ---------- */
function render() {
  if (!active) return;
  ensureNav();
  $$(".admin-nav button").forEach((b) => b.classList.toggle("on", Boolean(b.dataset.storefrontNav)));
  const title = $("#admin-title"); if (title) title.textContent = "前台編輯";
  const host = $("#admin-view"); if (!host) return;
  const p = products.find((x) => x.id === editing);
  const tabs = [["products", "商品"], ["home", "首頁內容"], ["basic", "基本設定"]];
  host.innerHTML = `<div class="sf-view sfv">
    <div class="sfv-tabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" data-tab-sf="${k}" aria-selected="${tab === k}">${l}</button>`).join("")}<a class="sfv-open" href="https://5j1u35k6.github.io/77select/" target="_blank" rel="noopener">開啟前台 ↗</a></div>
    <div data-pane="products" ${tab === "products" ? "" : "hidden"}>${p ? editorView(p) : gridView()}</div>
    <form id="sf-form" class="sf-form">
      <div data-pane="home" ${tab === "home" ? "" : "hidden"} class="sf-form">
        <details class="panel sf-panel" open><summary><b>關於 77select</b><span>首頁中段的品牌介紹</span></summary><p class="sf-help">第一段是標題，空一行後是內文。留白會用新版設計的文字。</p><div class="field"><textarea id="sf-about" rows="5">${esc(shop.homeContent?.about || "")}</textarea></div></details>
        ${listPanel("stars", "明星商品", "首頁最上面的推薦", "第一個會放大顯示。商品要先上架才會出現。", true)}
        ${listPanel("faq", "常見問題", "首頁 Q&A", "同一個分類的問題請放在一起，會依序顯示。")}
        ${listPanel("reviews", "客人好評", "首頁「客人怎麼說」", "只放客人真實的回饋，不要放全名或大頭照。")}
        <details class="panel sf-panel"><summary><b>客人照片</b><span>首頁「客人帶回家的保養」</span></summary><p class="sf-help">一行一個圖片網址，留白會用設計稿的 6 張照片。</p><div class="field"><textarea id="sf-photos" rows="4">${esc((Array.isArray(sf().reviewPhotos) ? sf().reviewPhotos : []).join("\n"))}</textarea></div><p class="sf-help">預設：${REVIEW_PHOTOS.map((x) => `<a href="${SITE + x}" target="_blank" rel="noopener">${x.split("/").pop()}</a>`).join("、")}</p></details>
      </div>
      <div data-pane="basic" ${tab === "basic" ? "" : "hidden"} class="sf-form">
        ${basicPanel()}
        ${listPanel("gifts", "贈品點數表", "購物車自選贈品", "顧客每買 1 瓶正裝累積 1 點（組合依裡面的正裝瓶數加總，試用瓶不算；套用折扣活動的訂單也不累積）。選了「對應庫存規格」的贈品，接單時會扣那個規格的庫存。", true)}
        ${listPanel("upsell", "購物車預設推薦", "「順便帶一瓶？」", "購物車裡的商品沒有設定搭配時，會從這裡推薦。")}
      </div>
      <div class="sf-sticky" ${tab === "products" ? "hidden" : ""}><button type="submit" class="primary-btn">儲存${tab === "home" ? "首頁內容" : "設定"}</button></div>
    </form>
    <div data-pane="basic" ${tab === "basic" ? "" : "hidden"}>${seedPanel()}</div>
  </div>`;
  bind();
  if (p) paintPreview();
}
function bind() {
  const view = $(".sf-view");
  view.addEventListener("input", (e) => {
    dirty = true;
  });
  view.addEventListener("change", (e) => {
    if (e.target.matches?.("[data-part], [data-part-qty]")) paintPartsStock(e.target.closest(".sfv-var"));
    if (e.target.id === "sfp-bundle") {
      $$("[data-parts]").forEach((box) => { box.hidden = !e.target.checked; });
      $(".sfv-vars")?.classList.toggle("is-bundle", e.target.checked);
      $$(".sfv-var[data-vid], .sfv-var[data-new-vid]").forEach(paintPartsStock);
    }
  });
  view.addEventListener("click", (e) => {
    const t = e.target.closest("[data-tab-sf]");
    if (t) {
      if (tab === "products" && editing && dirty && !confirm("這個商品還有沒儲存的修改，確定要離開嗎？")) return;
      if (tab === "products" && editing && dirty) { editing = ""; dirty = false; }
      tab = t.dataset.tabSf; $$("[data-tab-sf]").forEach((b) => b.setAttribute("aria-selected", String(b === t)));
      $$("[data-pane]").forEach((x) => { x.hidden = x.dataset.pane !== tab; });
      const sticky = $(".sf-sticky"); sticky.hidden = tab === "products"; sticky.querySelector("button").textContent = tab === "home" ? "儲存首頁內容" : "儲存設定";
      return;
    }
    const rich = e.target.closest("[data-rich]");
    if (rich) { richAction(rich.dataset.rich); return; }
    const addVar = e.target.closest("[data-add-var]");
    if (addVar) { addVariantTile(addVar); return; }
    const addPart = e.target.closest("[data-add-part]");
    if (addPart) { addPart.insertAdjacentHTML("beforebegin", partRow()); addPart.previousElementSibling.querySelector("select").focus(); dirty = true; return; }
    const rmPart = e.target.closest("[data-rm-part]");
    if (rmPart) { const tile = rmPart.closest(".sfv-var"); rmPart.closest(".sfv-part").remove(); paintPartsStock(tile); dirty = true; return; }
    const rmv = e.target.closest("[data-rm-var]");
    if (rmv) { rmv.closest(".sfv-var").remove(); dirty = true; return; }
    const card = e.target.closest("[data-edit]");
    if (card) { editing = card.dataset.edit; slide = 0; dirty = false; render(); scrollTo(0, 0); return; }
    if (e.target.closest("[data-back]")) {
      if (dirty && !confirm("這個商品還有沒儲存的修改，確定要回到全部商品嗎？")) return;
      editing = ""; dirty = false; render(); scrollTo(0, 0); return;
    }
    const arrow = e.target.closest("[data-slide]");
    if (arrow) {
      const imgs = slidesOf(products.find((x) => x.id === editing) || {});
      slide = (slide + Number(arrow.dataset.slide) + imgs.length) % imgs.length;
      $(".sfv-stage img").src = imgs[slide];
      $$(".sfv-dots i").forEach((d, i) => d.classList.toggle("on", i === slide));
      return;
    }
    const add = e.target.closest("[data-add]");
    const del = e.target.closest("[data-del]");
    const mv = e.target.closest("[data-move]");
    const box = (add || del || mv)?.closest("[data-rows]");
    if (!box) return;
    const key = box.dataset.rows;
    const rows = readRows(key);
    if (add) rows.push({});
    if (del) rows.splice(Number(del.dataset.del), 1);
    if (mv) { const i = Number(mv.dataset.i), j = i + Number(mv.dataset.move); if (j >= 0 && j < rows.length) [rows[i], rows[j]] = [rows[j], rows[i]]; }
    box.outerHTML = rowsHtml(key, COLS[key], rows);
    dirty = true;
  });
  $("#sf-seed")?.addEventListener("click", () => seed(false));
  $("#sf-form").addEventListener("submit", saveSettings);
  $("#sfp-save")?.addEventListener("click", saveProduct);
}

function addVariantTile(btn) {
  const p = products.find((x) => x.id === editing) || {};
  const first = normalizeVariants(p)[0] || {};
  const id = `v-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const tile = document.createElement("div");
  tile.className = "sfv-var sfv-var-new"; tile.dataset.newVid = id;
  tile.innerHTML = `<input class="sfv-spec" data-new-spec value="" placeholder="${$("#sfp-bundle")?.checked ? "例如：前導穩膚水＋亮白油" : "例如：小瓶｜30ml"}" aria-label="新規格名稱">
    <label class="sfv-price-in">NT$<input data-new-price type="number" min="0" value="${num(first.priceTWD) || ""}" aria-label="價格"></label>
    <div class="sfv-mini">
      <label>庫存<input data-new-stock type="number" min="0" value="20"></label>
      <span class="sfv-derived" data-derived hidden></span>
      <label>點數<input data-new-points type="number" min="0" placeholder="自動"></label>
      <label>2 件起單價<input data-new-bulk type="number" min="0" value="0"></label>
    </div>
    ${partsHtml([], Boolean($("#sfp-bundle")?.checked))}
    <button type="button" class="sfv-rm" data-rm-var>移除</button>`;
  btn.before(tile); tile.querySelector("[data-new-spec]").focus(); dirty = true;
}

async function saveSettings(e) {
  e.preventDefault();
  const btn = e.submitter || $("#sf-form button[type=submit]");
  const gifts = readRows("gifts").filter((g) => g.name).map((g, i) => {
    const [productId = "", variantId = ""] = (g.variant || "").split("::");
    return { id: `g${i + 1}-${(productId || g.name).slice(0, 12)}`, name: g.name, size: g.size || "", points: Math.max(1, num(g.points)), productId, variantId, img: g.img || "" };
  });
  const storefront = {
    motto: $("#sf-motto").value.trim(),
    lineId: $("#sf-line").value.trim() || "@517qsogs",
    free711: num($("#sf-free711").value),
    freeHome: num($("#sf-freehome").value),
    enableHome: $("#sf-home").checked,
    homeFee: num($("#sf-homefee").value),
    giftsEnabled: $("#sf-gifts").checked,
    pointPrice: num($("#sf-pointprice").value) || 1380,
    stars: readRows("stars").filter((r) => r.slug).map((r) => ({ slug: r.slug, rank: r.rank, why: r.why, save: r.save })),
    gifts,
    faq: readRows("faq").filter((r) => r.q).map((r) => ({ group: r.group, q: r.q, a: r.a })),
    reviews: readRows("reviews").filter((r) => r.text).map((r) => ({ name: r.name, prod: r.prod, text: r.text })),
    upsell: readRows("upsell").filter((r) => r.slug).map((r) => ({ slug: r.slug, v: num(r.v), why: r.why })),
    seeded: Boolean(sf().seeded),
    migrations: sf().migrations || {},
    reviewPhotos: $("#sf-photos").value.split("\n").map((x) => x.trim()).filter((x) => /^https:\/\//.test(x)),
  };
  const about = $("#sf-about").value.trim();
  btn.disabled = true;
  try {
    await setDoc(doc(db, "shopSettings", "public"), { storefront, homeContent: { about }, updatedAt: serverTimestamp() }, { merge: true });
    const check = await getDoc(doc(db, "shopSettings", "public"));
    if (JSON.stringify(check.data()?.storefront?.faq) !== JSON.stringify(storefront.faq)) throw new Error("儲存後讀回的內容不一致，請重新整理再試一次。");
    dirty = false;
    flash("已儲存，重新整理前台就會看到。");
  } catch (error) {
    console.error(error);
    flash(error?.message || "儲存失敗，請確認管理員登入狀態後再試。", true);
  } finally { btn.disabled = false; }
}

async function saveProduct() {
  const p = products.find((x) => x.id === editing);
  if (!p) return;
  const slug = $("#sfp-slug").value.trim().toLowerCase();
  if (!/^[a-z0-9-]+$/.test(slug)) return flash("網址代號只能用英文小寫、數字和 -。", true);
  const clash = products.find((x) => x.id !== p.id && slugOf(x) === slug);
  if (clash) return flash(`「${clash.name}」已經用了這個網址代號。`, true);
  const name = $("#sfp-name").value.trim();
  if (!name) return flash("請填商品名稱。", true);
  const def = PRODUCTS[slugOf(p)] || {};
  const specs = {}, giftPoints = {}, edits = {}, components = {};
  const bundleOn = $("#sfp-bundle").checked;
  if (bundleOn) $$(".sfv-var[data-vid], .sfv-var[data-new-vid]").forEach((tile) => {
    const parts = readParts(tile);
    if (parts.length) components[tile.dataset.vid || tile.dataset.newVid] = parts;
  });
  $$("[data-spec]").forEach((i) => { if (i.value.trim()) specs[i.dataset.spec] = i.value.trim(); });
  $$("[data-points]").forEach((i) => { if (i.value.trim() !== "") giftPoints[i.dataset.points] = num(i.value); });
  $$("[data-vid]").forEach((row) => {
    const id = row.dataset.vid;
    // 有組合內容的規格不用自己的庫存（扣的是單品），保持原值不動。
    const stock = components[id] ? num(loaded[id]) : num($(`[data-stock]`, row).value);
    edits[id] = { price: num($(`[data-price]`, row).value), stock, bulk: num($(`[data-bulk]`, row).value) };
  });
  const added = $$("[data-new-vid]").map((row) => ({
    id: row.dataset.newVid, spec: $("[data-new-spec]", row).value.trim(), price: num($("[data-new-price]", row).value),
    stock: components[row.dataset.newVid] ? 0 : num($("[data-new-stock]", row).value), points: $("[data-new-points]", row).value.trim(), bulk: num($("[data-new-bulk]", row).value),
  }));
  if (added.some((x) => !x.spec)) return flash("新規格請填名稱（例如：前導穩膚水＋亮白油）。", true);
  added.forEach((x) => { specs[x.id] = x.spec; if (x.points !== "") giftPoints[x.id] = num(x.points); });
  if ([...Object.values(edits), ...added].some((x) => x.price <= 0)) return flash("每個規格都要有價格。", true);
  const detail = $("#sfp-detail").value.trim();
  const store = {
    ...(p.store || {}),
    slug, name,
    catLabel: $("#sfp-catlabel").value.trim(),
    cats: $$("[data-cat]").filter((i) => i.checked).map((i) => i.dataset.cat),
    bundle: $("#sfp-bundle").checked,
    hidden: $("#sfp-hidden").checked,
    tags: $("#sfp-tags").value.split(/[｜|，,]/).map((x) => x.trim()).filter(Boolean),
    badge: $("#sfp-badge").value.trim(),
    hot: $("#sfp-hot").value.trim(),
    sort: $("#sfp-sort").value === "" ? null : Number($("#sfp-sort").value),
    bundleGift: $("#sfp-gift").value.trim(),
    original: num($("#sfp-original").value),
    slides: $("#sfp-slides").value.split("\n").map((x) => x.trim()).filter((x) => /^https:\/\//.test(x)),
    specs, giftPoints, components,
    pairs: readRows("pairs").filter((r) => r.slug).map((r) => ({ slug: r.slug, v: num(r.v), why: r.why })),
    detailHtml: detail && detail !== (DETAILS[slug] || DETAILS[slugOf(p)] || "").trim() ? detail : "",
  };
  if (!store.cats.length && !store.bundle) store.cats = def.cats || ["face"];
  const active = $("#sfp-active").checked;
  const btn = $("#sfp-save"); btn.disabled = true; btn.textContent = "儲存中…";
  try {
    await runTransaction(db, async (tx) => {
      const ref = doc(db, "shopProducts", p.id);
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error("這個商品已經被刪除了。");
      const latest = snap.data();
      const data = { store, active, updatedAt: serverTimestamp() };
      if (Array.isArray(latest.variants) && latest.variants.length) {
        const variants = latest.variants.map((v) => {
          const e = edits[v.id]; if (!e) return v;
          const stock = Math.max(0, num(v.stock) + (e.stock - num(loaded[v.id])));
          const out = { ...v, priceTWD: e.price, stock };
          if (e.bulk > 0 && e.bulk < e.price) Object.assign(out, { bulkMinQty: Math.max(2, num(v.bulkMinQty)), bulkPriceTWD: e.bulk });
          else Object.assign(out, { bulkMinQty: 0, bulkPriceTWD: 0 });
          return out;
        });
        for (const x of added) {
          const [vname, capacity = ""] = x.spec.split("｜");
          const bulkOk = x.bulk > 0 && x.bulk < x.price;
          variants.push({ id: x.id, name: capacity ? vname.trim() : x.spec, capacity: capacity.trim(), priceTWD: x.price, priceHKD: 0, stock: x.stock, bulkMinQty: bulkOk ? 2 : 0, bulkPriceTWD: bulkOk ? x.bulk : 0, bulkPriceHKD: 0 });
        }
        Object.assign(data, { variants, price: Math.min(...variants.map((v) => num(v.priceTWD))), stock: variants.reduce((sum, v) => sum + num(v.stock), 0) });
      }
      tx.update(ref, data);
    });
    dirty = false;
    flash(`「${name}」已儲存。`);
  } catch (error) {
    console.error(error);
    flash("儲存失敗：" + (error?.message || "請確認管理員登入狀態後再試。"), true);
  } finally { if (btn.isConnected) { btn.disabled = false; btn.textContent = "儲存這個商品"; } }
}

// 建立設計稿裡的組合與防曬。用固定 id（select-<slug>），重複執行或兩個分頁同時開都不會建立兩次。
async function seed(auto = false) {
  const missing = missingSeeds();
  if (!missing.length) return;
  const stock = num($("#sf-seed-stock")?.value ?? 20);
  if (!auto && !confirm(`要建立 ${missing.map(([, d]) => d.name).join("、")}，每個規格庫存 ${stock} 件，並直接上架嗎？`)) return;
  const btn = $("#sf-seed"); if (btn) { btn.disabled = true; btn.textContent = "建立中…"; }
  let created = 0;
  try {
    for (const [slug, d] of missing) {
      const variants = d.variants.map((v, i) => {
        const [name, capacity = ""] = v.spec.split("｜");
        return { id: `${slug}-${v.key || i + 1}`, name: capacity ? name : v.spec, capacity, priceTWD: v.price, priceHKD: 0, stock, bulkMinQty: 0, bulkPriceTWD: 0, bulkPriceHKD: 0, _key: v.key || "", _img: v.img };
      });
      const media = d.slides.map((s, i) => ({ id: `${slug}-${i}`, url: absImg(s.src), variantId: "", sortOrder: i }));
      const data = {
        name: d.name, category: d.bundle ? "明星組合" : d.catLabel, active: true,
        variants: variants.map(({ _key, _img, ...v }) => v),
        media, imageUrl: media[0]?.url || "",
        price: Math.min(...variants.map((v) => v.priceTWD)), priceHKD: 0, stock: stock * variants.length,
        pricingModel: "regional-variants-bulk-v2", supportedRegions: ["TW"],
        sortOrder: Math.round((d.sort || 900) / 10), description: (d.tags || []).join("｜"), spec: "",
        store: {
          slug, bundle: Boolean(d.bundle), bundleGift: d.gift || "", original: num(d.original),
          variantImages: Object.fromEntries(variants.map((v) => [v.id, absImg(v._img)])),
          variantKeys: Object.fromEntries(variants.filter((v) => v._key).map((v) => [v.id, v._key])),
          specs: Object.fromEntries(variants.map((v, i) => [v.id, d.variants[i]?.spec || ""])),
        },
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      };
      const made = await runTransaction(db, async (tx) => {
        const ref = doc(db, "shopProducts", SEED_PREFIX + slug);
        if ((await tx.get(ref)).exists()) return false;
        tx.set(ref, data); return true;
      });
      if (made) created += 1;
    }
    await setDoc(doc(db, "shopSettings", "public"), { storefront: { seeded: true }, updatedAt: serverTimestamp() }, { merge: true });
    if (created) flash(`已建立並上架 ${created} 個新版商品（每個規格庫存 ${stock} 件）。`);
  } catch (error) {
    console.error(error);
    if (!auto) flash("建立失敗：" + (error?.message || "請確認管理員登入狀態後再試。"), true);
  } finally { if (btn?.isConnected) { btn.disabled = false; btn.textContent = "建立商品"; } }
}

// 一次性資料修正：潔膚油小瓶是 30ml。
async function migrate() {
  if (sf().migrations?.oil30) return;
  try {
    await runTransaction(db, async (tx) => {
      const ref = doc(db, "shopProducts", OIL.id);
      const snap = await tx.get(ref);
      if (!snap.exists()) return;
      const variants = snap.data().variants;
      if (!Array.isArray(variants)) return;
      const next = variants.map((v) => (v.id === OIL.variant && v.capacity !== OIL.capacity ? { ...v, capacity: OIL.capacity } : v));
      if (JSON.stringify(next) !== JSON.stringify(variants)) tx.update(ref, { variants: next, updatedAt: serverTimestamp() });
    });
    await setDoc(doc(db, "shopSettings", "public"), { storefront: { migrations: { oil30: true } } }, { merge: true });
  } catch (error) { console.error("oil capacity migration", error); }
}
// 一次性：把設計稿的組合內容（catalog.js 的 parts）寫進還沒設定的組合商品，
// 之後賣出組合就改扣裡面的單品庫存。已經在後台設定過組合內容的商品不會被改動。
async function migrateBundleParts() {
  if (sf().migrations?.bundleParts) return;
  const resolve = (slug, index) => {
    const def = PRODUCTS[slug], dv = def?.variants?.[index];
    const p = products.find((x) => slugOf(x) === slug);
    if (!p || !dv) return null;
    const v = normalizeVariants(p).find((x) => (dv.fv && x.id === dv.fv) || (dv.key && (p.store?.variantKeys?.[x.id] === dv.key || x.id === `${slug}-${dv.key}`)));
    return v ? { productId: p.id, variantId: v.id } : null;
  };
  let complete = true;
  try {
    for (const [slug, def] of Object.entries(PRODUCTS)) {
      if (!def.bundle) continue;
      const p = products.find((x) => slugOf(x) === slug);
      if (!p) { complete = false; continue; }
      const components = {};
      def.variants.forEach((dv, i) => {
        const own = dv.parts && resolve(slug, i);
        if (!own) return;
        const parts = dv.parts.map(([ps, pi, q]) => { const hit = resolve(ps, pi); return hit && { ...hit, qty: Math.max(1, num(q || 1)) }; });
        if (parts.every(Boolean)) components[own.variantId] = parts; else complete = false;
      });
      if (!Object.keys(components).length) continue;
      await runTransaction(db, async (tx) => {
        const ref = doc(db, "shopProducts", p.id);
        const snap = await tx.get(ref);
        if (!snap.exists()) return;
        const now = snap.data().store?.components;
        if (now && typeof now === "object" && Object.keys(now).length) return;
        tx.update(ref, { "store.components": components, updatedAt: serverTimestamp() });
      });
    }
    if (complete) await setDoc(doc(db, "shopSettings", "public"), { storefront: { migrations: { bundleParts: true } } }, { merge: true });
  } catch (error) { console.error("bundle parts migration", error); }
}
async function autoSetup() {
  if (autoRan || !gotProducts || !gotShop) return;
  autoRan = true;
  await migrate();
  if (missingSeeds().length) await seed(true);
  await migrateBundleParts();
}

function ensureNav() {
  const nav = $(".admin-nav");
  if (!nav || nav.querySelector("[data-storefront-nav]")) return;
  const b = document.createElement("button");
  b.type = "button"; b.textContent = "前台編輯"; b.dataset.storefrontNav = "1";
  b.addEventListener("click", () => {
    if (active && dirty && !confirm("還有沒儲存的修改，確定要重新載入嗎？")) return;
    active = true; editing = ""; dirty = false; render(); scrollTo(0, 0);
  });
  nav.insertBefore(b, nav.querySelector('[data-view="homepage"]') || nav.querySelector('[data-view="products"]') || null);
  // 舊的「首頁」頁籤只剩「關於」文字會影響新版前台，已搬到「前台編輯 → 首頁內容」。
  const oldHome = nav.querySelector('[data-view="homepage"]'); if (oldHome) oldHome.hidden = true;
  const oldProducts = nav.querySelector('[data-view="products"]'); if (oldProducts) oldProducts.textContent = "商品進階";
}
function subscribe() {
  unsubs.push(onSnapshot(collection(db, "shopProducts"), (snap) => {
    products = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    gotProducts = true; autoSetup();
    if (active && !dirty) render();
  }, console.error));
  unsubs.push(onSnapshot(doc(db, "shopSettings", "public"), (snap) => {
    shop = snap.exists() ? snap.data() : {};
    gotShop = true; autoSetup();
    if (active && !dirty) render();
  }, console.error));
}

try {
  const app = await waitApp();
  auth = getAuth(app); db = getFirestore(app);
  new MutationObserver(ensureNav).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener("click", (e) => {
    if (e.target.closest?.(".admin-nav button") && !e.target.closest("[data-storefront-nav]")) {
      if (active && dirty && !confirm("前台編輯還有沒儲存的修改，確定要離開嗎？")) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      active = false; dirty = false;
    }
  }, true);
  onAuthStateChanged(auth, async (user) => {
    const version = ++authVersion;
    unsubs.forEach((u) => u?.()); unsubs = []; active = false; products = []; shop = {}; gotProducts = gotShop = autoRan = false;
    if (!user || user.isAnonymous) return;
    const ok = await getDoc(doc(db, "admins", user.uid)).then((s) => s.exists()).catch(() => false);
    if (version !== authVersion || !ok) return;
    subscribe(); ensureNav();
  });
} catch (error) {
  console.error("77select storefront admin failed", error);
}
