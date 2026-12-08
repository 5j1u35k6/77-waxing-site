// 77select 新版前台（2026-12 改版）。
// 版面來自新版設計；商品價格／庫存／上下架、訂單、留言、會員都沿用原本的 Firebase 後台。
import "../../assets/member-auth.js?v=20261026-audit1";
import "../../assets/google-auth-ui.js?v=20261026-audit1";
import "../../assets/member-auth-popup-fix.js?v=20261026-audit1";
import "../../assets/account-linking.js?v=20261026-audit1";
import { onAuthStateChanged, signInAnonymously } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { addDoc, collection, doc, onSnapshot, query, serverTimestamp, setDoc, where } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { getPublicFirebase } from "../../assets/public-firebase.js?v=20261026-audit1";
import { firebaseConfig } from "../../assets/firebase-config.js?v=20261026-audit1";
import { DETAILS } from "./details.js?v=20261201-store1";
import { FAQ, GIFTS, IMG, PAIRS, PRODUCTS, REVIEWS, REVIEW_PHOTOS, SETTINGS, STARS, UPSELL_DEFAULT } from "./catalog.js?v=20261208-rwd1";
import { bundleParts, int, normalizeVariants, partsStock, promotionPricing, unitPriceTWD, variantGiftPoints } from "./pricing.js?v=20261208-rwd1";

const CART_KEY = "77select_cart_v4";
const GIFT_KEY = "77select-giftpick";
const EMAIL_URL = "https://script.google.com/macros/s/AKfycbx6iC26KXbHWYte5XhLGNRMmG16Yydx2vPHDxYpmp4rmWn3plk__6Qwwr7Y09hLptTW/exec";
const DB_URL = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents`;
const PRODUCT_FIELDS = ["name", "active", "variants", "store", "sortOrder", "category", "description", "precautions", "spec", "price", "stock"];

const $ = (id) => document.getElementById(id);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const money = (n) => "NT$" + int(n).toLocaleString("en-US");
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const load = (key, fallback) => { try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; } };
const store = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };
const CART_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 8.5h15l1.2 12H3.3l1.2-12Z"/><path d="M8.6 9V6.4a3.4 3.4 0 0 1 6.8 0V9"/><path d="M12 12.5v5M9.5 15h5"/></svg>';

// 只允許站內錨點、https 與 mailto 連結，避免後台貼上的內容夾帶腳本。
function safeHtml(html) {
  const tpl = document.createElement("template");
  tpl.innerHTML = String(html || "");
  tpl.content.querySelectorAll("script,style,iframe,object,embed,form,input,button,link,meta").forEach((n) => n.remove());
  tpl.content.querySelectorAll("*").forEach((node) => {
    [...node.attributes].forEach((attr) => {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on")) node.removeAttribute(attr.name);
      if ((name === "href" || name === "src") && !/^(#|https:|mailto:|store\/img\/|\.\/)/i.test(attr.value.trim())) node.removeAttribute(attr.name);
    });
  });
  return tpl.content;
}

/* ---------------- data ---------------- */
function fsValue(value) {
  if (!value || typeof value !== "object") return null;
  if ("stringValue" in value) return value.stringValue;
  if ("booleanValue" in value) return value.booleanValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return Number(value.doubleValue);
  if ("timestampValue" in value) return value.timestampValue;
  if ("nullValue" in value) return null;
  if ("arrayValue" in value) return (value.arrayValue.values || []).map(fsValue);
  if ("mapValue" in value) return fsFields(value.mapValue.fields);
  return null;
}
function fsFields(fields = {}) {
  const out = {};
  for (const [key, value] of Object.entries(fields || {})) out[key] = fsValue(value);
  return out;
}
async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(url, { credentials: "omit", cache: "no-store", signal: controller.signal, ...options });
    return res.ok ? await res.json() : null;
  } catch { return null; } finally { clearTimeout(timer); }
}
async function fetchProducts() {
  const body = {
    structuredQuery: {
      from: [{ collectionId: "shopProducts" }],
      select: { fields: PRODUCT_FIELDS.map((fieldPath) => ({ fieldPath })) },
      where: { fieldFilter: { field: { fieldPath: "active" }, op: "EQUAL", value: { booleanValue: true } } },
    },
  };
  const rows = await fetchJson(`${DB_URL}:runQuery`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!Array.isArray(rows)) return null;
  return rows.filter((row) => row.document).map((row) => ({ ...fsFields(row.document.fields), id: row.document.name.split("/").pop() }));
}
async function fetchSettings() {
  const docJson = await fetchJson(`${DB_URL}/shopSettings/public`);
  return docJson?.fields ? fsFields(docJson.fields) : {};
}
// 沒有預設圖片的新商品，才另外讀取後台上傳的商品圖。
const mediaCache = new Map();
function fetchMedia(id) {
  if (!mediaCache.has(id)) {
    mediaCache.set(id, fetchJson(`${DB_URL}/shopProducts/${encodeURIComponent(id)}?mask.fieldPaths=media&mask.fieldPaths=imageUrl`).then((d) => {
      const f = d?.fields ? fsFields(d.fields) : {};
      const media = (Array.isArray(f.media) ? f.media : []).filter((m) => m && (m.url || m.dataUrl)).sort((a, b) => int(a.sortOrder) - int(b.sortOrder));
      const urls = media.map((m) => ({ src: m.url || m.dataUrl, variantId: m.variantId || "" }));
      if (!urls.length && f.imageUrl) urls.push({ src: f.imageUrl, variantId: "" });
      return urls;
    }));
  }
  return mediaCache.get(id);
}

let settings = {};
let SF = { ...SETTINGS };
let catalog = { list: [], bySlug: new Map(), byVariant: new Map(), stock: new Map() };
let catalogReady = false;

function buildCatalog(fsProducts) {
  const bySlug = new Map();
  const byVariant = new Map();
  const fidToSlug = new Map(Object.entries(PRODUCTS).filter(([, d]) => d.fid).map(([slug, d]) => [d.fid, slug]));
  const linked = new Set();
  const pointPrice = int(SF.pointPrice) || 1380;
  // 每個單品規格的實際庫存（組合會用這些算出還能賣幾組）。
  const stock = new Map();
  for (const fp of fsProducts) normalizeVariants(fp).forEach((v) => stock.set(`${fp.id}::${v.id}`, v.stock));
  const stockOf = (productId, variantId) => stock.get(`${productId}::${variantId}`) ?? 0;
  const byId = new Map(fsProducts.map((fp) => [fp.id, fp]));
  const productOf = (id) => byId.get(id);

  for (const fp of fsProducts) {
    const s = fp.store && typeof fp.store === "object" ? fp.store : {};
    if (s.hidden) continue;
    const slug = String(s.slug || fidToSlug.get(fp.id) || fp.id).trim();
    if (bySlug.has(slug)) continue;
    const def = PRODUCTS[slug] || {};
    linked.add(slug);
    const fv = normalizeVariants(fp);
    const variants = fv.map((v) => {
      const dv = (def.variants || []).find((x) => x.fv === v.id || (x.key && s.variantKeys?.[v.id] === x.key));
      const specOverride = s.specs?.[v.id];
      const spec = specOverride || dv?.spec || [v.name, v.capacity].filter(Boolean).join("｜") || "一般規格";
      // 訂單上的容量跟前台顯示一致（例如精華油小瓶前台寫 30ml，就以 30ml 下單）。
      const shownCapacity = (spec.split("｜").pop().match(/\d+(?:\.\d+)?\s*(?:ml|g|mL|ML)\b/) || [])[0];
      // 組合：庫存＝各單品能湊出的組數，下單後也是扣單品庫存。
      const parts = bundleParts(fp, v.id).filter((x) => !(x.productId === fp.id && x.variantId === v.id));
      return {
        parts,
        productId: fp.id, variantId: v.id, raw: v, capacity: shownCapacity || v.capacity || "",
        spec,
        price: v.priceTWD, stock: parts.length ? partsStock(parts, stockOf) : v.stock, img: dv?.img || s.variantImages?.[v.id] || "", pairImg: dv?.pairImg || "",
        slide: dv?.slide ?? null, points: variantGiftPoints({ ...fp, store: { ...s, bundle: Boolean(s.bundle ?? def.bundle) } }, v, pointPrice, productOf), orderable: true,
        order: dv ? def.variants.indexOf(dv) : 100 + fv.indexOf(v),
      };
    }).sort((a, b) => a.order - b.order);
    const slides = Array.isArray(s.slides) && s.slides.length ? s.slides.map((src) => ({ src })) : def.slides ? def.slides.map((x) => ({ ...x })) : [];
    bySlug.set(slug, {
      slug, productId: fp.id, fs: fp,
      name: s.name || def.name || fp.name || "商品",
      catLabel: s.catLabel || def.catLabel || fp.category || "",
      cats: Array.isArray(s.cats) && s.cats.length ? s.cats : def.cats || (/身體/.test(fp.category || "") ? ["body"] : ["face"]),
      tags: Array.isArray(s.tags) && s.tags.length ? s.tags : def.tags || [],
      badge: s.badge ?? def.badge ?? "", hot: s.hot ?? def.hot ?? "",
      bundle: Boolean(s.bundle ?? def.bundle), gift: s.bundleGift ?? def.gift ?? "", original: int(s.original ?? def.original ?? 0),
      detailHtml: s.detailHtml || DETAILS[slug] || "",
      description: fp.description || "", precautions: fp.precautions || "", specText: fp.spec || "",
      pairs: Array.isArray(s.pairs) ? s.pairs : null,
      cardImg: s.cardImage || def.cardImg || "", cardCover: s.cardImage ? false : Boolean(def.cardCover), cardTop: Boolean(def.cardTop),
      slides, needsMedia: !slides.length,
      sort: Number.isFinite(Number(s.sort)) && s.sort !== "" && s.sort != null ? Number(s.sort) : def.sort ?? 500 + int(fp.sortOrder),
      variants,
    });
    variants.forEach((v, i) => byVariant.set(`${fp.id}::${v.variantId}`, { slug, index: i }));
  }
  // 設計裡有、但後台還沒建立的商品（組合、水光防曬）：先顯示，按鈕顯示「即將開賣」。
  if (!SF.seeded) {
    for (const [slug, def] of Object.entries(PRODUCTS)) {
      if (linked.has(slug) || def.fid) continue;
      bySlug.set(slug, {
        slug, productId: "", name: def.name, catLabel: def.catLabel, cats: def.cats, tags: def.tags || [], badge: def.badge || "", hot: def.hot || "",
        bundle: Boolean(def.bundle), gift: def.gift || "", original: int(def.original), detailHtml: DETAILS[slug] || "", pairs: null,
        cardImg: def.cardImg || "", cardCover: Boolean(def.cardCover), cardTop: Boolean(def.cardTop), slides: def.slides.map((x) => ({ ...x })), sort: def.sort ?? 900,
        variants: def.variants.map((v, i) => ({ productId: "", variantId: v.key || `v${i}`, spec: v.spec, price: v.price, stock: 0, img: v.img, pairImg: v.pairImg || "", slide: v.slide, points: def.bundle ? 0 : v.points, orderable: false, order: i })),
      });
    }
  }
  const list = [...bySlug.values()].sort((a, b) => a.sort - b.sort);
  return { list, bySlug, byVariant, stock };
}
const findVariant = (productId, variantId) => {
  const hit = catalog.byVariant.get(`${productId}::${variantId}`);
  if (!hit) return null;
  const p = catalog.bySlug.get(hit.slug);
  return p ? { p, v: p.variants[hit.index] } : null;
};
const isFull = (v) => v.points > 0;
const cardImage = (p) => p.cardImg || p.variants[0]?.img || p.slides[0]?.src || "";
function priceLabel(p) {
  const prices = p.variants.map((v) => v.price).filter((n) => n > 0);
  if (!prices.length) return "即將上架";
  const min = Math.min(...prices);
  return min === Math.max(...prices) ? money(min) : money(min) + " 起";
}
function variantImg(v, p) {
  return v.img || p.slides[v.slide ?? 0]?.src || p.slides[0]?.src || cardImage(p);
}

/* ---------------- 前台編輯模式的掛勾 ---------------- */
// 管理員在前台直接編輯（store-edit.js）：文字標上 data-ed 路徑，渲染完通知編輯器重新掛上編輯工具。
let editing = false;
const renderHooks = new Set();
function afterRender(kind) { renderHooks.forEach((fn) => { try { fn(kind); } catch (error) { console.error(error); } }); }
function edit(node, path, placeholder = "") {
  if (editing) { node.dataset.ed = path; if (placeholder) node.dataset.edPh = placeholder; }
  return node;
}
// 客人照片：可以是網址、站內預設圖，或後台上傳到 shopSettings/rvphoto-* 的圖片。
const photoDocs = new Map();
function photoSource(src) {
  const key = String(src || "");
  if (!/^rvphoto-[\w-]+$/.test(key)) return Promise.resolve(key);
  if (!photoDocs.has(key)) photoDocs.set(key, fetchJson(`${DB_URL}/shopSettings/${encodeURIComponent(key)}`).then((d) => (d?.fields ? fsFields(d.fields).dataUrl || "" : "")));
  return photoDocs.get(key);
}
function setPhoto(img, src) {
  photoSource(src).then((url) => { if (url) img.src = url; else img.remove(); });
}

/* ---------------- toast ---------------- */
let toastTimer;
function toast(text, withCart = true) {
  $("toast-t").textContent = text;
  document.querySelector("#toast .open-cart").hidden = !withCart;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, 3600);
}

/* ---------------- cart ---------------- */
let cart = (Array.isArray(load(CART_KEY, [])) ? load(CART_KEY, []) : [])
  .filter((r) => r && typeof r.productId === "string" && typeof r.variantId === "string" && int(r.qty) > 0)
  .map((r) => ({ productId: r.productId, variantId: r.variantId, qty: Math.min(20, int(r.qty)) }));
let pick = load(GIFT_KEY, {}) || {};
const saveCart = () => { store(CART_KEY, cart); badge(); };
const cartRows = () => cart.map((r) => { const hit = findVariant(r.productId, r.variantId); return hit ? { ...r, ...hit } : null; }).filter(Boolean);

// 這個商品會用到哪些單品庫存：組合展開成裡面的單品，單品就是自己。
function usesOf(productId, variantId) {
  const hit = findVariant(productId, variantId);
  return hit?.v.parts?.length ? hit.v.parts : [{ productId, variantId, qty: 1 }];
}
// 扣掉購物車其他列已經用掉的單品庫存後，這個商品最多還能放幾件（組合和單品共用同一份庫存）。
function maxFor(productId, variantId, others = []) {
  const hit = findVariant(productId, variantId);
  if (!hit) return 0;
  const used = new Map();
  others.forEach((r) => usesOf(r.productId, r.variantId).forEach((u) => {
    const k = `${u.productId}::${u.variantId}`;
    used.set(k, (used.get(k) || 0) + u.qty * int(r.qty));
  }));
  const own = !hit.v.parts?.length;
  return Math.min(...usesOf(productId, variantId).map((u) => {
    const k = `${u.productId}::${u.variantId}`;
    const have = own ? hit.v.stock : catalog.stock.get(k) ?? 0;
    return Math.floor(Math.max(0, have - (used.get(k) || 0)) / Math.max(1, u.qty));
  }));
}
const othersOf = (row) => cart.filter((r) => r !== row && !(r.productId === row.productId && r.variantId === row.variantId));

function reconcile() {
  if (!catalogReady) return;
  const kept = [];
  cart.forEach((r) => {
    const hit = findVariant(r.productId, r.variantId);
    if (!hit || !hit.v.orderable || hit.v.stock <= 0) return;
    const qty = Math.min(r.qty, maxFor(r.productId, r.variantId, kept), 20);
    if (qty > 0) kept.push({ ...r, qty });
  });
  cart = kept;
  store(CART_KEY, cart);
}
function badge() {
  const n = cart.reduce((s, r) => s + r.qty, 0);
  const b = $("cart-count");
  b.textContent = n;
  b.hidden = !n;
}
function add(productId, variantId, qty = 1) {
  const hit = findVariant(productId, variantId);
  if (!hit || !hit.v.orderable) return false;
  const row = cart.find((r) => r.productId === productId && r.variantId === variantId);
  const max = Math.min(20, maxFor(productId, variantId, row ? othersOf(row) : cart));
  if (max <= 0 || (row && row.qty >= max)) {
    toast(max >= 20 ? "同一個商品一次最多 20 件" : hit.v.stock > 0 ? "購物車裡的數量已經用完目前庫存（組合和單品共用庫存）" : "這個規格目前已售完，可以 LINE 問 77 補貨時間", false);
    return false;
  }
  if (row) row.qty = Math.min(max, row.qty + qty); else cart.push({ productId, variantId, qty: Math.min(max, qty) });
  saveCart();
  return true;
}
function setQty(productId, variantId, qty) {
  const row = cart.find((r) => r.productId === productId && r.variantId === variantId);
  if (!row) return;
  const hit = findVariant(productId, variantId);
  row.qty = Math.min(qty, hit ? Math.min(20, maxFor(productId, variantId, othersOf(row))) : 20);
  if (row.qty < 1) cart = cart.filter((r) => r !== row);
  saveCart();
  renderCart();
}
function addAndToast(p, v, qty = 1, label) {
  if (add(v.productId, v.variantId, qty)) toast((label || p.name + "（" + v.spec.replace("｜", " ") + "）") + " 已加入購物車");
}

function pricing() {
  const rows = cartRows();
  const priced = rows.map((r) => ({ productId: r.productId, variantId: r.variantId, qty: r.qty, unitPrice: unitPriceTWD(r.v.raw, r.qty), listPrice: r.v.price, row: r }));
  const promo = promotionPricing(priced, settings);
  // 套用折扣活動的訂單不另外累積贈品點數（活動恕不搭贈贈品）。
  const earned = promo.adjustments.length ? 0 : rows.reduce((s, r) => s + r.v.points * r.qty, 0);
  return { rows: priced, ...promo, earned };
}

/* ---------------- gifts ---------------- */
function giftList() {
  const src = Array.isArray(SF.gifts) && SF.gifts.length ? SF.gifts : GIFTS;
  return src.map((g, i) => {
    let productId = g.productId || "", variantId = g.variantId || "";
    if (!productId && g.slug) {
      const p = catalog.bySlug.get(g.slug);
      const v = p?.variants[int(g.v)];
      if (v?.orderable) { productId = v.productId; variantId = v.variantId; }
    }
    const hit = productId ? findVariant(productId, variantId) : null;
    return {
      id: String(g.id || `gift-${i}`), points: Math.max(1, int(g.points)), name: String(g.name || "贈品"), size: String(g.size || ""),
      img: g.img || (hit ? variantImg(hit.v, hit.p) : ""), productId, variantId,
      stock: hit ? hit.v.stock : (productId ? 0 : 99),
    };
  }).filter((g) => g.name);
}
const usedPoints = (gifts = giftList()) => Object.entries(pick).reduce((s, [id, q]) => { const g = gifts.find((x) => x.id === id); return s + (g ? g.points * int(q) : 0); }, 0);
function trimPick(earned) {
  const gifts = giftList();
  Object.keys(pick).forEach((id) => { if (!gifts.some((g) => g.id === id) || int(pick[id]) <= 0) delete pick[id]; });
  for (const g of [...gifts].reverse()) {
    while (usedPoints(gifts) > earned && pick[g.id] > 0) { pick[g.id] -= 1; if (!pick[g.id]) delete pick[g.id]; }
  }
  store(GIFT_KEY, pick);
}
const giftsOn = () => SF.giftsEnabled !== false;
// 還能選、但還沒選的點數（有贈品點數夠、也還有庫存才算；都選不了的零頭不會擋結帳）。
function pointsLeftToPick(pr) {
  if (!giftsOn() || !pr.earned) return 0;
  const gifts = giftList();
  const left = pr.earned - usedPoints(gifts);
  return left > 0 && gifts.some((g) => g.points <= left && g.stock > int(pick[g.id])) ? left : 0;
}
function pickedGifts() {
  const gifts = giftList();
  return gifts.filter((g) => int(pick[g.id]) > 0).map((g) => ({ ...g, qty: int(pick[g.id]) }));
}

/* ---------------- shipping ---------------- */
function shipOptions() {
  const rows = [];
  if (settings.enable711 !== false) rows.push({ id: "7-11", label: "7-11 店到店", fee: int(settings.shippingFee711 ?? SF.fee711), free: int(SF.free711), field: "store" });
  if (settings.enableFamily) rows.push({ id: "family", label: "全家店到店", fee: int(settings.shippingFeeFamily ?? SF.fee711), free: int(SF.free711), field: "store" });
  if (SF.enableHome) rows.push({ id: "home", label: "宅配", fee: int(SF.homeFee), free: int(SF.freeHome), field: "address", confirmFee: !int(SF.homeFee) });
  if (settings.enablePickup) rows.push({ id: "pickup", label: "工作室自取", fee: 0, free: 0, field: "none" });
  return rows.length ? rows : [{ id: "7-11", label: "7-11 店到店", fee: 60, free: 1380, field: "store" }];
}
const currentShip = () => { const id = document.querySelector("input[name=ship]:checked")?.value; return shipOptions().find((o) => o.id === id) || shipOptions()[0]; };
function shipFee(opt, total) {
  if (opt.free && total >= opt.free) return 0;
  return opt.fee;
}

/* ---------------- product page ---------------- */
let P = null, cur = 0, slide = 0, S = [], qty = 1, dots = [], vbtns = [];
const img = $("pimg"), dbox = document.querySelector(".dots"), stage = document.querySelector(".stage");
function go(i) {
  if (!S.length) return;
  slide = (i + S.length) % S.length;
  const s = S[slide];
  img.classList.add("fade");
  setTimeout(() => {
    img.src = s.src; img.alt = s.alt || P?.name || "";
    img.classList.toggle("cover", !!s.cover); img.classList.toggle("small", !!s.small); img.classList.toggle("top", !!s.top);
    stage.classList.toggle("photo", !!s.cover); img.classList.remove("fade");
  }, 180);
  dots.forEach((d, k) => d.classList.toggle("on", k === slide));
}
function showVariant(i) {
  cur = i;
  const v = P.variants[cur];
  vbtns.forEach((b, k) => b.setAttribute("aria-pressed", String(k === cur)));
  $("bvar").textContent = v.spec;
  $("bprice").textContent = money(v.price);
  const soldOut = v.orderable && v.stock <= 0;
  $$(".add").forEach((b) => { b.disabled = !v.orderable || soldOut; b.textContent = !v.orderable ? "即將開賣" : soldOut ? "已售完" : "加入購物車"; });
  if (v.slide != null && S[v.slide]) go(v.slide);
  else { const idx = S.findIndex((s) => s.variantId === v.variantId); if (idx >= 0) go(idx); }
}
function pairList(p) {
  if (Array.isArray(p.pairs)) return p.pairs.map((x) => [x.slug, int(x.v), x.why || ""]);
  return PAIRS[p.slug] || [];
}
function renderPair(p) {
  const box = $("pair"), list = $("pair-list");
  list.innerHTML = "";
  let n = 0;
  pairList(p).forEach(([slug, vi, why]) => {
    const q = catalog.bySlug.get(slug);
    const v = q?.variants[vi] || q?.variants[0];
    if (!q || !v || !v.orderable) return;
    n += 1;
    const c = el("div", "pc");
    const a = el("a", "pimg2"); a.href = "#" + slug;
    const im = el("img"); im.src = v.pairImg || variantImg(v, q); im.alt = q.name; im.loading = "lazy"; a.append(im);
    const r = el("div"); const nm = el("a", "nm", q.name); nm.href = "#" + slug;
    const row = el("div", "row"); const pr = el("span", "pr", money(v.price));
    const b = el("button", null, v.stock > 0 ? "＋ 加購" : "已售完"); b.type = "button"; b.disabled = v.stock <= 0;
    b.addEventListener("click", () => { if (add(v.productId, v.variantId, 1)) { b.textContent = "已加入 ✓"; b.classList.add("done"); toast(q.name + "（" + v.spec.replace("｜", " ") + "）已加入"); } });
    row.append(pr, b);
    r.append(nm, el("div", "sp", v.spec.replace("｜", " ")), el("p", "why", why), row);
    c.append(a, r); list.append(c);
  });
  box.hidden = !n;
}
function renderMore(p) {
  const row = $("more-row");
  row.innerHTML = "";
  const sets = catalog.list.filter((x) => x.bundle && x.slug !== p.slug);
  const singles = catalog.list.filter((x) => !x.bundle && x.slug !== p.slug);
  [...sets, ...singles].forEach((x) => {
    const a = el("a", "mc"); a.href = "#" + x.slug;
    const mi = el("span", "mi"); const im = el("img", x.cardCover ? "cover" : null); im.src = cardImage(x); im.alt = x.name; im.loading = "lazy"; mi.append(im);
    a.append(mi, el("b", null, x.name), el("small", null, x.badge || ""), el("span", "mp", priceLabel(x)));
    row.append(a);
  });
  row.scrollLeft = 0;
}
function fallbackDetail(p) {
  const frag = document.createDocumentFragment();
  if (p.description) { frag.append(el("h2", null, "商品介紹")); p.description.split(/\n{2,}/).forEach((t) => frag.append(el("p", "safe", t))); }
  if (p.specText) { frag.append(el("h2", null, "規格")); frag.append(el("p", "safe", p.specText)); }
  if (p.precautions) { const d = el("details"); d.append(el("summary", null, "注意事項"), el("p", null, p.precautions)); frag.append(el("h2", null, "商品資訊"), d); }
  return frag;
}
function contentsBlock(p) {
  const f = el("div", "auto-keys"); f.dataset.auto = "1";
  f.append(el("h2", null, "商品內容"));
  const ul = el("ul", "keys");
  p.variants.forEach((v) => { const li = el("li", null, p.name + " "); li.append(el("span", null, `${v.spec.replace("｜", " ")}・${money(v.price)}`)); ul.append(li); });
  f.append(ul);
  return f;
}
async function renderProduct(slug) {
  P = catalog.bySlug.get(slug);
  if (!P) return false;
  S = P.slides.map((x) => ({ ...x }));
  if (P.needsMedia && P.productId) {
    const media = await fetchMedia(P.productId);
    if (P?.slug !== slug) return true;
    S = media.map((m) => ({ src: m.src, variantId: m.variantId }));
  }
  $("crumb-cat").textContent = P.catLabel;
  $("p-cat").textContent = P.catLabel;
  $("p-name").textContent = P.name;
  const t = $("p-tags"); t.innerHTML = ""; P.tags.forEach((x) => t.append(el("span", null, x)));
  const vb = $("vars"); vb.innerHTML = "";
  vbtns = P.variants.map((v, k) => {
    const b = el("button", "var"); b.type = "button";
    b.append(el("small", null, v.spec), el("b", null, money(v.price)));
    if (v.orderable && v.stock <= 0) b.append(el("em", "soldout", "已售完"));
    b.addEventListener("click", () => showVariant(k));
    vb.append(b);
    return b;
  });
  vb.style.gridTemplateColumns = P.variants.length === 3 ? "1fr 1fr 1fr" : P.variants.length > 1 ? "1fr 1fr" : "1fr";
  vb.classList.toggle("three", P.variants.length === 3);
  const save = $("p-save");
  const base = P.variants[0]?.price || 0;
  if (P.original > base || P.gift) {
    save.hidden = false;
    save.innerHTML = "";
    if (P.original > base) save.append("原價 ", el("s", null, money(P.original)), P.bundle ? "　組合價 " : "　特價 ", el("b", null, money(base)), `，省 ${money(P.original - base)}`);
    if (P.gift) { if (P.original > base) save.append(el("br")); save.append("再送 " + P.gift); }
  } else save.hidden = true;
  if (!S.length) S = [{ src: cardImage(P) }];
  dbox.innerHTML = "";
  dots = S.map(() => { const d = el("i"); dbox.append(d); return d; });
  dbox.hidden = S.length < 2;
  $$(".arrow").forEach((a) => { a.hidden = S.length < 2; });
  const body = $("pbody");
  body.innerHTML = "";
  const detail = P.detailHtml ? safeHtml(P.detailHtml) : fallbackDetail(P);
  // 單品跟組合同一個版面：最上面都是「內容」清單（組合寫在介紹裡，單品依規格自動產生）。
  if (!P.bundle && !detail.querySelector?.(".keys")) body.append(contentsBlock(P));
  body.append(detail);
  if (body.querySelector(".setsave")) save.hidden = true;
  renderPair(P);
  renderMore(P);
  qty = 1; $("qty").textContent = "1";
  slide = 0; go(0);
  showVariant(P.variants.findIndex((v) => v.orderable && v.stock > 0) >= 0 ? P.variants.findIndex((v) => v.orderable && v.stock > 0) : 0);
  document.title = "77select｜" + P.name;
  afterRender("product");
  return true;
}
document.querySelector(".prev").addEventListener("click", () => go(slide - 1));
document.querySelector(".next").addEventListener("click", () => go(slide + 1));
stage.addEventListener("keydown", (e) => { if (e.key === "ArrowLeft") go(slide - 1); if (e.key === "ArrowRight") go(slide + 1); });
let x0 = null;
stage.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
stage.addEventListener("touchend", (e) => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) go(slide + (dx < 0 ? 1 : -1)); x0 = null; });
$$(".buy [data-q]").forEach((b) => b.addEventListener("click", () => { qty = Math.min(20, Math.max(1, qty + Number(b.dataset.q))); $("qty").textContent = qty; }));
$$(".add").forEach((b) => b.addEventListener("click", () => {
  const v = P?.variants[cur];
  if (!v || !v.orderable) return;
  if (add(v.productId, v.variantId, qty)) toast("已加入購物車（共 " + cart.reduce((s, r) => s + r.qty, 0) + " 件）");
  qty = 1; $("qty").textContent = "1";
}));
$$(".more-nav button").forEach((b) => b.addEventListener("click", () => { const r = $("more-row"); r.scrollBy({ left: Number(b.dataset.d) * r.clientWidth * 0.9, behavior: "smooth" }); }));

/* ---------------- home ---------------- */
function quickAdd(p, v, label) {
  const q = el("button", "qadd"); q.type = "button";
  q.setAttribute("aria-label", "把 " + p.name + " " + v.spec + " 加入購物車");
  q.innerHTML = CART_SVG;
  q.addEventListener("click", () => addAndToast(p, v, 1, label));
  return q;
}
function card(p, v, opts = {}) {
  const c = el("div", "pcard2");
  const link = el("a", "plink"); link.href = "#" + p.slug;
  const im = el("span", "pimg");
  const i = el("img"); i.src = opts.img || cardImage(p); i.alt = ""; i.loading = "lazy";
  if (!opts.img && p.cardCover) i.className = "cover" + (p.cardTop ? " top" : "");
  im.append(i);
  if (opts.badge ?? p.badge) im.append(el("span", "pbadge", opts.badge ?? p.badge));
  if (!opts.trial && p.hot) im.append(el("span", "phot", p.hot));
  const info = el("span", "pinfo");
  info.append(el("b", null, p.name));
  if (opts.hook) info.append(el("small", "phook", opts.hook));
  info.append(el("span", null, opts.price || priceLabel(p)));
  link.append(im, info);
  c.append(link);
  const qv = v || p.variants.find((x) => x.orderable && x.stock > 0 && isFull(x)) || p.variants.find((x) => x.orderable && x.stock > 0);
  if (qv) c.append(quickAdd(p, qv, opts.label || (v ? null : p.name + (isFull(qv) && !p.bundle ? " 正裝" : ""))));
  else if (!p.variants.some((x) => x.orderable)) c.classList.add("soon2");
  return c;
}
let currentCat = "all";
function renderGrid(cat = currentCat) {
  currentCat = cat;
  const g = $("pgrid");
  g.innerHTML = "";
  g.removeAttribute("aria-busy");
  if (cat === "trial") {
    g.append(el("p", "trial-note", `第一次用、想先試試看？所有小瓶試用品都在這裡。店到店滿 ${money(SF.free711)} 免運，未滿運費 ${money(settings.shippingFee711 ?? SF.fee711)}。`));
    catalog.list.filter((p) => !p.bundle).forEach((p) => p.variants.filter((v) => !isFull(v) && v.orderable).forEach((v) => {
      g.append(card(p, v.stock > 0 ? v : null, { img: variantImg(v, p), badge: "試用", hook: v.spec.replace("｜", " "), price: money(v.price), trial: true, label: p.name + " " + v.spec.replace("｜", " ") }));
    }));
    return;
  }
  const rows = catalog.list.filter((p) => cat === "all" ? !p.bundle : cat === "set" ? p.bundle : p.cats.includes(cat) && !p.bundle);
  if (cat === "all") rows.push(...catalog.list.filter((p) => p.bundle));
  rows.forEach((p) => g.append(card(p)));
  if (!rows.length) g.append(el("p", "trial-note", "這個分類目前沒有商品。"));
}
$$(".tabs button").forEach((b) => b.addEventListener("click", () => {
  $$(".tabs button").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
  renderGrid(b.dataset.cat);
}));
function renderStars() {
  const row = $("stars-row");
  row.innerHTML = "";
  row.removeAttribute("aria-busy");
  const stars = Array.isArray(SF.stars) && SF.stars.length ? SF.stars : STARS;
  row.dataset.edList = "stars";
  stars.forEach((st, idx) => {
    const p = catalog.bySlug.get(st.slug);
    if (!p) return;
    const a = el("a", "star " + (row.children.length ? "sm" : "big")); a.href = "#" + p.slug; a.dataset.edI = idx;
    const im = el("span", "star-img"); const i = el("img"); i.src = p.slides[0]?.src || cardImage(p); i.alt = ""; im.append(i);
    const tx = el("span", "star-tx");
    tx.append(edit(el("span", "star-rank", st.rank || p.catLabel), `stars.${idx}.rank`), el("b", null, p.name), edit(el("span", "star-why", st.why || p.badge || ""), `stars.${idx}.why`));
    tx.append(el("span", "star-price", priceLabel(p)));
    const base = p.variants[0]?.price || 0;
    if (st.save || editing) tx.append(edit(el("span", "star-why", st.save || ""), `stars.${idx}.save`, p.original > base ? `留白會顯示：原價 ${money(p.original)}，省 ${money(p.original - base)}` : "優惠說明（可留白）"));
    if (!st.save && p.original > base) tx.append(el("span", "star-why" + (editing ? " ed-auto" : ""), `原價 ${money(p.original)}，省 ${money(p.original - base)}`));
    tx.append(el("span", "star-go", p.variants.some((v) => v.orderable) ? "看看 →" : "即將開賣 →"));
    a.append(im, tx);
    row.append(a);
  });
  $("stars").hidden = !row.children.length && !editing;
}
function renderReviews() {
  const list = Array.isArray(SF.reviews) && SF.reviews.length ? SF.reviews : REVIEWS;
  const photos = Array.isArray(SF.reviewPhotos) && SF.reviewPhotos.length ? SF.reviewPhotos : REVIEW_PHOTOS;
  const row = $("rv-row"); row.innerHTML = ""; row.dataset.edList = "reviews";
  list.forEach((r, idx) => {
    if (!r?.text) return;
    const c = el("figure", "rv"); c.style.margin = "0"; c.dataset.edI = idx;
    c.append(edit(el("q", null, r.text), `reviews.${idx}.text`));
    const m = el("figcaption", "rv-meta"), w = el("span", "rv-who");
    w.append(el("i", null, "♡"), edit(el("span", null, r.name || "客人"), `reviews.${idx}.name`));
    m.append(w);
    const p = r.prod && catalog.bySlug.get(r.prod);
    if (p) { const a = el("a", "rv-prod", p.name); a.href = "#" + p.slug; m.append(a); }
    c.append(m); row.append(c);
  });
  const gal = $("rv-gal"); gal.innerHTML = ""; gal.dataset.edList = "reviewPhotos";
  photos.forEach((src, idx) => {
    const im = el("img"); im.alt = "客人帶回家的 77select 保養品"; im.loading = "lazy"; im.dataset.edI = idx;
    setPhoto(im, src);
    gal.append(im);
  });
  $("reviews").hidden = !row.children.length && !gal.children.length && !editing;
}
function renderFaq() {
  const list = Array.isArray(SF.faq) && SF.faq.length ? SF.faq : FAQ;
  const box = $("faq-list"); box.innerHTML = "";
  box.dataset.edList = "faq";
  let group = null;
  list.forEach((f, idx) => {
    if (!f?.q) return;
    if (f.group && f.group !== group) { group = f.group; box.append(edit(el("h3", "faq-g", group), `faqGroup.${idx}`)); }
    const d = el("details"); d.dataset.edI = idx; const s = edit(el("summary", null, f.q), `faq.${idx}.q`); const p = el("p");
    p.append(safeHtml(String(f.a || "").replace(/\n/g, "<br>")));
    if (editing) { p.dataset.ed = `faq.${idx}.a`; p.dataset.edRich = "1"; }
    d.append(s, p); box.append(d);
  });
}
function applyCopy() {
  const about = settings.homeContent?.about;
  if (SF.motto) $("motto").textContent = SF.motto;
  if (SF.heroEn) $("hero-en").textContent = SF.heroEn;
  if (SF.heroZh) $("hero-zh").textContent = SF.heroZh;
  if (typeof about === "string" && about.trim()) {
    const [title, ...rest] = about.trim().split(/\n{2,}/);
    if (title && rest.length) { $("about-title").textContent = title.trim(); $("about-text").textContent = rest.join("\n").replace(/\n/g, ""); }
  }
  $("perk-ship").textContent = `滿 ${money(SF.free711)} 就免運（未滿運費 ${money(settings.shippingFee711 ?? SF.fee711)}）`;
}

/* ---------------- cart sheet ---------------- */
const sheet = $("sheet"), steps = [$("step0"), $("step1"), $("step2"), $("step3")];
let lastFocus = null;
function step(n) {
  steps.forEach((s, k) => { s.hidden = k !== n; });
  if (n === 0) renderCart();
  if (n === 1) { renderShip(); renderSum(); }
  if (n === 3) renderOrders();
  sheet.querySelector(".sheet-box").scrollTop = 0;
}
function openCart(n = 0) {
  lastFocus = document.activeElement;
  $("toast").hidden = true;
  sheet.hidden = false;
  document.body.style.overflow = "hidden";
  step(n);
  sheet.querySelector(".x").focus({ preventScroll: true });
}
function closeSheet() {
  sheet.hidden = true;
  document.body.style.overflow = "";
  lastFocus?.focus?.({ preventScroll: true });
}
$("cart-open").addEventListener("click", () => openCart(0));
document.querySelector("#toast .open-cart").addEventListener("click", () => openCart(0));
sheet.addEventListener("click", (e) => {
  if (e.target.closest("[data-close]")) closeSheet();
  const goBtn = e.target.closest("[data-go]");
  if (goBtn) step(Number(goBtn.dataset.go));
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !sheet.hidden) closeSheet(); });

function progress(box, pr) {
  const s = pr.total;
  const o711 = shipOptions().find((o) => o.id === "7-11");
  if (o711) {
    const p1 = el("p");
    if (s >= o711.free) { p1.className = "ok"; p1.textContent = "✓ 已達店到店免運"; }
    else p1.textContent = `店到店滿 ${money(o711.free)} 免運（還差 ${money(o711.free - s)}，目前運費 ${money(o711.fee)}）`;
    box.append(p1);
  }
  const home = shipOptions().find((o) => o.id === "home");
  if (home && home.free) {
    const p3 = el("p");
    if (s >= home.free) { p3.className = "ok"; p3.textContent = "✓ 已達宅配免運"; } else p3.textContent = `宅配滿 ${money(home.free)} 免運（還差 ${money(home.free - s)}）`;
    box.append(p3);
  }
  if (giftsOn() && pr.adjustments.length) box.append(el("p", null, "已套用優惠活動，這筆訂單不另外累積贈品點數"));
  else if (giftsOn() && !pr.earned) box.append(el("p", null, "買 1 瓶正裝就能選贈品，買越多送越多（只有正裝單品有點數，組合和試用瓶不算）"));
  pr.adjustments.forEach((a) => box.append(el("p", "ok", `✓ 已套用「${a.title}」${a.setCount > 1 ? " × " + a.setCount : ""}，折 ${money(a.amount)}`)));
  pr.gifts.forEach((g) => box.append(el("p", "ok", `✓ 活動贈品：${g.name}${g.capacity ? " " + g.capacity : ""} × ${g.quantity}`)));
  pr.rows.filter((r) => r.row.p.bundle && r.row.p.gift).forEach((r) => box.append(el("p", "ok", `✓ ${r.row.p.name}：送 ${r.row.p.gift}${r.qty > 1 ? " × " + r.qty : ""}`)));
}
function upsell() {
  const inCart = new Set(cartRows().map((r) => r.p.slug));
  const list = [], seen = new Set();
  const hasOil = ["oil", "set-oily", "set-polish"].some((k) => inCart.has(k)), hasWash = ["wash", "set-sens"].some((k) => inCart.has(k));
  const push = ([slug, vi, why]) => {
    const p = catalog.bySlug.get(slug), v = p?.variants[vi];
    if (!p || !v || !v.orderable || v.stock <= 0 || inCart.has(slug) || seen.has(slug)) return;
    if ((slug === "wash" && hasOil) || (slug === "oil" && hasWash)) return;
    seen.add(slug); list.push([p, v, why]);
  };
  cartRows().forEach((r) => pairList(r.p).forEach(push));
  (Array.isArray(SF.upsell) && SF.upsell.length ? SF.upsell.map((x) => [x.slug, int(x.v), x.why]) : UPSELL_DEFAULT).forEach(push);
  if (!list.length) return null;
  const box = el("div", "upsell");
  box.append(el("h3", null, "順便帶一瓶？"), el("p", null, "77 推薦和你購物車裡的商品一起用" + (giftsOn() ? "，每多 1 瓶正裝單品就多 1 點贈品" : "")));
  list.slice(0, 2).forEach(([p, v, why]) => {
    const r = el("div", "us-row"), im = el("img"); im.src = v.pairImg || variantImg(v, p); im.alt = "";
    const t = el("div"), b = el("b"), a = el("a", null, p.name); a.href = "#" + p.slug; a.style.color = "inherit"; a.style.textDecoration = "none"; a.addEventListener("click", closeSheet); b.append(a);
    t.append(b, el("small", null, why), el("span", "pr", money(v.price) + "・" + v.spec.replace("｜", " ")));
    const bt = el("button", null, "＋ 加入"); bt.type = "button"; bt.addEventListener("click", () => { add(v.productId, v.variantId, 1); renderCart(); });
    r.append(im, t, bt); box.append(r);
  });
  return box;
}
function giftPicker(pr) {
  if (!giftsOn() || !pr.earned) return null;
  const gifts = giftList();
  const left = pr.earned - usedPoints(gifts), box = el("div", "gp");
  const hd = el("div", "gp-hd"); hd.append(el("b", null, "🎁 選擇贈品"), el("span", "gp-pts", `共 ${pr.earned} 點・還剩 ${left} 點`));
  box.append(hd, el("p", null, "每買 1 瓶正裝單品得 1 點（組合、試用瓶不計），點數可以自由搭配。"), el("p", "gp-rule", "點數限這次訂單使用完畢，不會累積到下次，請在結帳前選完。"));
  [...new Set(gifts.map((g) => g.points))].sort((a, b) => a - b).forEach((pt) => {
    box.append(el("div", "gp-tier", pt + " 點"));
    gifts.filter((g) => g.points === pt).forEach((g) => {
      const n = int(pick[g.id]), out = g.stock <= n, can = left >= g.points && !out;
      const r = el("div", "gp-row" + (!n && !can ? " off" : ""));
      const im = el("img"); im.src = g.img || IMG("eye-lip"); im.alt = "";
      const nm = el("div", "gn", g.name); if (g.size) nm.append(el("small", null, g.size)); if (g.stock <= 0) nm.append(el("small", null, "暫時沒有庫存"));
      const q = el("div", "qty"); const m = el("button", null, "−"), o = el("output", null, n), pl = el("button", null, "＋");
      m.type = pl.type = "button"; m.setAttribute("aria-label", "少選一個 " + g.name); pl.setAttribute("aria-label", "多選一個 " + g.name);
      m.disabled = !n; pl.disabled = !can;
      m.addEventListener("click", () => { pick[g.id] = n - 1; if (!pick[g.id]) delete pick[g.id]; store(GIFT_KEY, pick); renderCart(); });
      pl.addEventListener("click", () => { pick[g.id] = n + 1; store(GIFT_KEY, pick); renderCart(); });
      q.append(m, o, pl); r.append(im, nm, q); box.append(r);
    });
  });
  return box;
}
function renderCart() {
  reconcile();
  const body = $("cart-body");
  body.innerHTML = "";
  if (!catalogReady) { body.append(el("p", "empty", "商品資料載入中…")); return; }
  if (!cart.length) {
    body.append(el("p", "empty", "購物車還是空的"));
    const b = el("button", "ghost", "繼續逛逛"); b.type = "button"; b.addEventListener("click", () => { closeSheet(); location.hash = "shop"; }); body.append(b);
    return;
  }
  const pr = pricing();
  trimPick(pr.earned);
  const ul = el("ul", "items");
  pr.rows.forEach((r) => {
    const { p, v } = r.row, li = el("li");
    const im = el("img"); im.src = variantImg(v, p); im.alt = "";
    const nm = el("div", "nm", p.name);
    const unitText = r.unitPrice < r.listPrice ? `${money(r.unitPrice)}（多件優惠，原價 ${money(r.listPrice)}）` : money(r.unitPrice);
    nm.append(el("small", null, v.spec + "・" + unitText));
    const rt = el("div", "rt");
    const q = el("div", "qty"); const m = el("button", null, "−"), o = el("output", null, r.qty), pl = el("button", null, "＋");
    m.type = pl.type = "button"; m.setAttribute("aria-label", "減少"); pl.setAttribute("aria-label", "增加"); pl.disabled = r.qty >= Math.min(20, maxFor(r.productId, r.variantId, othersOf(cart.find((c) => c.productId === r.productId && c.variantId === r.variantId) || {})));
    m.addEventListener("click", () => setQty(r.productId, r.variantId, r.qty - 1));
    pl.addEventListener("click", () => setQty(r.productId, r.variantId, r.qty + 1));
    q.append(m, o, pl);
    const rm = el("button", "rm", "移除"); rm.type = "button"; rm.addEventListener("click", () => setQty(r.productId, r.variantId, 0));
    rt.append(q, rm); li.append(im, nm, rt); ul.append(li);
  });
  const prog = el("div", "prog"); progress(prog, pr);
  const tot = el("div", "tot");
  if (pr.discountTotal) {
    const d = el("div", "tot-sub"); d.append(el("span", null, "優惠折抵"), el("b", null, "−" + money(pr.discountTotal)));
    body.append(ul, prog);
    tot.append(el("span", null, "商品小計"), el("b", null, money(pr.total)));
    const us = upsell(); if (us) body.append(us);
    const gp = giftPicker(pr); if (gp) body.append(gp);
    body.append(d);
  } else {
    tot.append(el("span", null, "商品小計"), el("b", null, money(pr.total)));
    body.append(ul, prog);
    const us = upsell(); if (us) body.append(us);
    const gp = giftPicker(pr); if (gp) body.append(gp);
  }
  const goBtn = el("button", "line-btn", "去結帳"); goBtn.type = "button"; goBtn.id = "checkout-open";
  const warn = el("p", "err gp-warn"); warn.setAttribute("role", "alert");
  goBtn.addEventListener("click", () => {
    const left = pointsLeftToPick(pricing());
    if (left > 0) { warn.textContent = `還有 ${left} 點可以選贈品。點數限這次訂單使用完畢，不會保留到下次，請先選完再結帳。`; body.querySelector(".gp")?.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
    step(1);
  });
  body.append(tot, warn, goBtn);
}

/* ---------------- checkout ---------------- */
function renderShip() {
  const box = $("ship-options");
  const prev = document.querySelector("input[name=ship]:checked")?.value || load("77select-ship", "");
  box.innerHTML = "";
  shipOptions().forEach((o, i) => {
    const l = el("label", "rad"); const r = el("input"); r.type = "radio"; r.name = "ship"; r.value = o.id;
    r.checked = prev ? prev === o.id : i === 0;
    r.addEventListener("change", () => { renderShipFields(); renderPay(); renderSum(); });
    l.append(r, o.label); box.append(l);
  });
  if (!document.querySelector("input[name=ship]:checked")) box.querySelector("input")?.click();
  renderShipFields(); renderPay();
}
function renderShipFields() {
  const o = currentShip(), box = $("ship-fields");
  const keep = { store: $("f-store")?.value, storeId: $("f-store-id")?.value, addr: $("f-addr")?.value };
  const saved = load("77select-profile", {}) || {};
  box.innerHTML = "";
  if (o.field === "store") {
    box.innerHTML = '<label>取貨門市名稱<input id="f-store" maxlength="80" placeholder="例如：7-11 民生門市" required></label><label>門市店號（可不填）<input id="f-store-id" maxlength="40" inputmode="numeric"></label>';
    $("f-store").value = keep.store ?? saved.store ?? "";
    $("f-store-id").value = keep.storeId ?? saved.storeId ?? "";
  } else if (o.field === "address") {
    box.innerHTML = '<label>收件地址<input id="f-addr" maxlength="170" autocomplete="street-address" required></label>';
    $("f-addr").value = keep.addr ?? saved.addr ?? "";
  } else if (settings.pickupNote) box.append(el("p", "hint", settings.pickupNote));
}
function renderPay() {
  const o = currentShip(), box = $("pay-options");
  const opts = [];
  if (settings.enableTransfer !== false) opts.push(["transfer", "銀行匯款（77 會提供帳號）"]);
  if (o.id === "pickup" && settings.enableCashPickup) opts.push(["pickup_cash", "自取時付現"]);
  if (!opts.length) opts.push(["transfer", "銀行匯款（77 會提供帳號）"]);
  const prev = document.querySelector("input[name=pay]:checked")?.value;
  box.innerHTML = "";
  opts.forEach(([id, label], i) => {
    const l = el("label", "rad"); const r = el("input"); r.type = "radio"; r.name = "pay"; r.value = id; r.checked = prev ? prev === id : i === 0;
    l.append(r, label); box.append(l);
  });
  if (!document.querySelector("input[name=pay]:checked")) box.querySelector("input").checked = true;
}
function renderSum() {
  const box = $("sum"); box.innerHTML = "";
  if (!cart.length) return;
  const pr = pricing();
  trimPick(pr.earned);
  const o = currentShip(), fee = shipFee(o, pr.total);
  const row = (a, b, cls) => { const d = el("div", cls); d.append(el("span", null, a), el("b", null, b)); box.append(d); };
  pr.rows.forEach((r) => row(`${r.row.p.name}（${r.row.v.spec}）× ${r.qty}`, money(r.unitPrice * r.qty)));
  pr.adjustments.forEach((a) => row(`優惠：${a.title}`, "−" + money(a.amount)));
  pr.rows.filter((r) => r.row.p.bundle && r.row.p.gift).forEach((r) => row(`贈品：${r.row.p.gift} × ${r.qty}`, "免費"));
  pr.gifts.forEach((g) => row(`贈品：${g.name}${g.capacity ? " " + g.capacity : ""} × ${g.quantity}`, "免費"));
  if (giftsOn()) {
    pickedGifts().forEach((g) => row(`贈品：${g.name}${g.size ? " " + g.size : ""} × ${g.qty}`, "免費"));
  }
  row("運費", fee === 0 && o.confirmFee && o.free && pr.total < o.free ? "77 會再確認" : fee === 0 ? "免運" : money(fee));
  row("應付總計", money(pr.total + fee), "grand");
}
function lineMessage(orderNo, pr, o, fee, info) {
  const lines = pr.rows.map((r) => `・${r.row.p.name}（${r.row.v.spec}）× ${r.qty}　${money(r.unitPrice * r.qty)}`);
  const gifts = [
    ...pr.rows.filter((r) => r.row.p.bundle && r.row.p.gift).map((r) => `・贈品：${r.row.p.gift} × ${r.qty}`),
    ...pr.gifts.map((g) => `・贈品：${g.name} × ${g.quantity}`),
    ...(giftsOn() ? pickedGifts().map((g) => `・贈品：${g.name}${g.size ? " " + g.size : ""} × ${g.qty}`) : []),
  ];
  return `【77select 網站訂單 ${orderNo}】\n${lines.join("\n")}${gifts.length ? "\n" + gifts.join("\n") : ""}`
    + `${pr.discountTotal ? `\n\n優惠折抵：−${money(pr.discountTotal)}` : "\n"}\n商品小計：${money(pr.total)}\n運費：${fee ? money(fee) : "免運"}\n應付總計：${money(pr.total + fee)}`
    + `\n付款方式：${info.pay === "pickup_cash" ? "自取付現" : "銀行匯款（匯款後回傳帳號末五碼）"}\n\n姓名：${info.name}\n手機：${info.phone}\n取貨方式：${o.label}${info.storeInfo ? "\n" + (o.field === "address" ? "地址" : "門市") + "：" + info.storeInfo : ""}`;
}
function taipeiDay() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Taipei", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()).replace(/-/g, "");
}
async function createOrder(data) {
  const day = taipeiDay();
  const hintKey = `77waxing_shop_sequence_${day}`;
  const hint = Math.min(9998, int(load(hintKey, 0)));
  const seq = [];
  for (let n = Math.max(1, hint + 1); n <= 9999; n += 1) seq.push(n);
  for (let n = 1; n <= hint; n += 1) seq.push(n);
  for (const n of seq) {
    const orderNo = `${day}${String(n).padStart(4, "0")}`;
    try {
      await setDoc(doc(db, "shopOrders", orderNo), { ...data, orderNo });
      store(hintKey, n);
      return orderNo;
    } catch (error) {
      if (error?.code === "permission-denied") continue;
      throw error;
    }
  }
  throw new Error("今天的訂單編號已滿，請 LINE 聯絡 77。");
}
let submitting = false;
$("checkout-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (submitting) return;
  const err = $("err");
  const g = (id) => ($(id)?.value || "").trim();
  const name = g("checkout-name"), phone = g("checkout-phone"), email = g("checkout-email"), note = g("checkout-note");
  const o = currentShip();
  const pay = document.querySelector("input[name=pay]:checked")?.value || "transfer";
  let storeInfo = "";
  if (o.field === "store") storeInfo = g("f-store") + (g("f-store-id") ? ` (${g("f-store-id")})` : "");
  if (o.field === "address") storeInfo = g("f-addr");
  if (!cart.length) { err.textContent = "購物車是空的"; return; }
  if (!name || !phone || !email) { err.textContent = "請填寫姓名、手機和 Email"; return; }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { err.textContent = "Email 格式好像不對，請再確認一下"; return; }
  if (phone.replace(/\D/g, "").length < 8) { err.textContent = "手機號碼格式好像不對，請再確認一下"; return; }
  if (o.field !== "none" && !storeInfo.trim()) { err.textContent = o.field === "address" ? "請填寫收件地址" : "請填寫取貨門市名稱"; return; }
  if (!$("checkout-terms").checked) { err.textContent = "請先勾選同意訂購、退換貨與隱私說明"; return; }
  if (!currentUser || currentUser.isAnonymous) { err.textContent = "請先登入會員再送出訂單"; return; }
  err.textContent = "";
  submitting = true;
  const btn = $("checkout-submit"); btn.disabled = true; btn.textContent = "送出中…";
  try {
    const before = JSON.stringify(pricing().rows.map((r) => [r.productId, r.variantId, r.qty, r.unitPrice]));
    await refreshCatalog();
    reconcile();
    const pr = pricing();
    if (JSON.stringify(pr.rows.map((r) => [r.productId, r.variantId, r.qty, r.unitPrice])) !== before) {
      renderSum();
      throw new Error("商品價格或庫存剛剛有更新，請確認上方金額後再送出一次。");
    }
    if (!pr.rows.length) throw new Error("購物車內容已失效，請重新選擇商品。");
    trimPick(pr.earned);
    const fee = shipFee(o, pr.total);
    const items = pr.rows.map((r) => ({
      productId: r.productId, variantId: r.variantId, name: r.row.p.name, variantName: r.row.v.raw.name, capacity: r.row.v.capacity || "",
      region: "TW", currency: "TWD", quantity: r.qty, listUnitPrice: r.listPrice, unitPrice: r.unitPrice, discountApplied: r.unitPrice < r.listPrice,
      bulkMinQty: int(r.row.v.raw.bulkMinQty), imageUrl: "", ...(r.row.p.bundle && r.row.p.gift ? { bundleGift: r.row.p.gift } : {}),
    }));
    const promoGifts = pr.gifts.map((gft) => ({
      productId: gft.productId, variantId: gft.variantId, name: gft.name, variantName: gft.variantName, capacity: gft.capacity, region: "TW", currency: "TWD",
      quantity: gft.quantity, listUnitPrice: 0, unitPrice: 0, discountApplied: true, isGift: true, promotionId: gft.promotionId, promotionTitle: gft.promotionTitle, imageUrl: "",
    }));
    const pointGifts = giftsOn() ? pickedGifts().map((gft) => {
      if (gft.productId && gft.stock < gft.qty) throw new Error(`贈品「${gft.name}」目前庫存不足，請換一個贈品。`);
      return {
        productId: gft.productId || "", variantId: gft.variantId || "", name: gft.name, variantName: "贈品", capacity: gft.size, region: "TW", currency: "TWD",
        quantity: gft.qty, listUnitPrice: 0, unitPrice: 0, discountApplied: true, isGift: true, giftSource: "points", giftPoints: gft.points, giftId: gft.id, imageUrl: "",
      };
    }) : [];
    const orderItems = [...items, ...promoGifts, ...pointGifts];
    if (orderItems.length > 30) throw new Error("一筆訂單最多 30 種商品（含贈品），請分開下單。");
    if (pr.adjustments.length || pr.gifts.length) {
      orderItems[0] = { ...orderItems[0], promotionSummary: {
        subtotalBeforePromotions: pr.subtotal, discountTotal: pr.discountTotal,
        adjustments: pr.adjustments.map((a) => ({ id: a.id, title: a.title, type: a.type, setCount: a.setCount, amount: a.amount, regularTotal: a.regularTotal })),
        gifts: pr.gifts.map((x) => ({ promotionId: x.promotionId, promotionTitle: x.promotionTitle, productId: x.productId, variantId: x.variantId, name: x.name, variantName: x.variantName, capacity: x.capacity, quantity: x.quantity })),
      } };
    }
    const left = pointsLeftToPick(pr);
    if (left > 0) throw new Error(`還有 ${left} 點贈品沒選。點數限這次訂單使用完畢，請回購物車選好贈品再送出。`);
    const notes = [note, o.confirmFee && fee === 0 && o.free && pr.total < o.free ? "宅配運費待 77 確認" : ""].filter(Boolean).join("\n").slice(0, 1000);
    const data = {
      ownerUid: currentUser.uid, customerName: name, phone, email, deliveryMethod: o.id, paymentMethod: pay, storeInfo: storeInfo.slice(0, 180),
      shippingFee: fee, items: orderItems, subtotal: pr.total, total: pr.total + fee, status: "pending", inventoryCommitted: false, trackingNumber: null,
      note: notes || null, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    };
    const orderNo = await createOrder(data);
    store("77select-profile", { store: g("f-store"), storeId: g("f-store-id"), addr: g("f-addr") });
    store("77select-ship", o.id);
    const msg = lineMessage(orderNo, pr, o, fee, { name, phone, pay, storeInfo });
    cart = []; pick = {}; saveCart(); store(GIFT_KEY, pick);
    $("done-hint").innerHTML = "";
    $("done-hint").append(`訂單編號 `, el("b", null, orderNo), `，77 收到後會在 LINE／Email 回覆匯款帳號。想更快確認，可以按下方按鈕用 LINE 把訂單傳給 77；之後在「會員 → 我的訂單」可以看到出貨進度。`);
    $("preview").textContent = msg;
    $("send").href = "https://line.me/R/oaMessage/" + encodeURIComponent(SF.lineId || "@517qsogs") + "/?" + encodeURIComponent(msg);
    $("copy").textContent = "複製訂單內容";
    $("copy").onclick = async () => { try { await navigator.clipboard.writeText(msg); $("copy").textContent = "已複製，貼到 LINE 傳給 77 就好"; } catch { $("copy").textContent = "無法複製，請長按上方文字複製"; } };
    step(2);
    dispatchEmail(orderNo);
  } catch (error) {
    console.error(error);
    err.textContent = error?.code === "permission-denied" ? "訂單暫時無法送出，請重新整理後再試，或直接 LINE 聯絡 77。" : (error?.message || "訂單送出失敗，請稍後再試。");
  } finally {
    submitting = false; btn.disabled = false; btn.textContent = "送出訂單";
  }
});
async function dispatchEmail(orderId) {
  try {
    const idToken = await currentUser?.getIdToken?.();
    const url = String(settings.appsScriptEmailUrl || EMAIL_URL).trim() || EMAIL_URL;
    await fetch(url, { method: "POST", mode: "no-cors", cache: "no-store", keepalive: true, headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ kind: "shop_order", orderId, idToken }) });
  } catch (error) { console.warn("77select order email", error); }
}

/* ---------------- orders & messages ---------------- */
const STATUS = { pending: "待接單", confirmed: "已接單", packing: "處理中", ready: "已準備完成・待取貨", shipped: "已出貨", completed: "已完成", cancelled: "已取消" };
let orders = [], messages = [], ordersReady = false;
function fmtDate(v) {
  const ms = v?.toMillis?.() ?? (typeof v === "string" ? Date.parse(v) : 0);
  if (!ms) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}
function renderOrders() {
  const box = $("orders-list"); box.innerHTML = "";
  if (!currentUser || currentUser.isAnonymous) { box.append(el("p", "empty", "登入會員後就能看到訂單紀錄")); return; }
  if (!ordersReady) { box.append(el("p", "empty", "正在讀取訂單…")); return; }
  if (!orders.length) { box.append(el("p", "empty", "還沒有訂單紀錄")); return; }
  orders.forEach((o) => {
    const c = el("div", "ocard");
    const head = el("div", "ohead"); head.append(el("b", null, `${o.orderNo || o.id}・${fmtDate(o.createdAt)}`), el("span", "ostatus" + (o.status === "cancelled" ? " off" : ""), STATUS[o.status] || o.status || ""));
    const ul = el("ul");
    (o.items || []).forEach((i) => ul.append(el("li", null, `${i.isGift ? "贈品：" : ""}${i.name}${i.capacity ? "（" + i.capacity + "）" : ""} × ${int(i.quantity)}`)));
    const meta = el("p", "ometa", `總計 ${money(o.total)}・${({ "7-11": "7-11 店到店", family: "全家店到店", home: "宅配", pickup: "工作室自取" })[o.deliveryMethod] || o.deliveryMethod || ""}${o.trackingNumber ? "・物流編號 " + o.trackingNumber : ""}`);
    c.append(head, ul, meta);
    if (o.status === "cancelled" && o.cancellationReason) c.append(el("p", "ometa", "取消原因：" + o.cancellationReason));
    const again = el("button", "ghost", "再買一次"); again.type = "button";
    again.addEventListener("click", () => { (o.items || []).filter((i) => !i.isGift).forEach((i) => add(i.productId, i.variantId, int(i.quantity))); step(0); });
    c.append(again);
    box.append(c);
  });
}
function renderMessages() {
  const box = $("messages-list"); box.innerHTML = "";
  if (!messages.length) return;
  box.append(el("h3", "faq-g", "我的留言紀錄"));
  messages.forEach((m) => {
    const c = el("div", "msg");
    const meta = el("div", "msg-meta"); meta.append(el("b", null, m.name || "我"), el("span", null, fmtDate(m.createdAt)), el("span", "msg-st" + (m.reply ? " ok" : ""), m.reply ? "77 已回覆" : "等待回覆"));
    c.append(meta, el("p", null, m.content || ""));
    if (m.reply) { const r = el("div", "msg-reply"); r.append(el("b", null, "77 回覆"), el("p", null, m.reply)); c.append(r); }
    box.append(c);
  });
}
document.addEventListener("click", (e) => {
  const t = e.target.closest?.('[data-tab="orders"]');
  if (!t) return;
  e.preventDefault();
  if (sheet.hidden) openCart(3); else step(3);
});
$("qa-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = $("qa-err"), name = $("qa-name").value.trim(), email = $("qa-email").value.trim(), content = $("qa-content").value.trim();
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || content.length < 2) { err.textContent = "請填寫姓名、有效的 Email 和想問的問題"; return; }
  err.textContent = "";
  const btn = $("qa-submit"); btn.disabled = true; btn.textContent = "送出中…";
  try {
    if (!auth.currentUser) await signInAnonymously(auth);
    await addDoc(collection(db, "shopMessages"), { ownerUid: auth.currentUser.uid, name, email, content: content.slice(0, 1500), reply: null, status: "pending", createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    $("qa-content").value = "";
    err.textContent = "";
    toast("留言已送出，77 回覆後會顯示在留言紀錄", false);
  } catch (error) {
    console.error(error);
    err.textContent = "留言送出失敗，請稍後再試，或直接 LINE 問 77。";
  } finally { btn.disabled = false; btn.textContent = "送出留言"; }
});

/* ---------------- auth ---------------- */
const { auth, db } = getPublicFirebase();
let currentUser = null, authVersion = 0, unsubs = [], triedAnon = false;
onAuthStateChanged(auth, (user) => {
  const version = ++authVersion;
  unsubs.forEach((u) => u?.());
  unsubs = [];
  currentUser = user || null;
  orders = []; messages = []; ordersReady = false;
  renderMessages();
  if (!$("step3").hidden) renderOrders();
  document.querySelector(".nav-member")?.classList.toggle("is-member", Boolean(user && !user.isAnonymous));
  if (!user) {
    if (!triedAnon) { triedAnon = true; signInAnonymously(auth).catch((error) => console.warn("77select anonymous auth", error)); }
    return;
  }
  unsubs.push(onSnapshot(query(collection(db, "shopOrders"), where("ownerUid", "==", user.uid)), (snap) => {
    if (version !== authVersion) return;
    orders = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
    ordersReady = true;
    if (!$("step3").hidden) renderOrders();
  }, (error) => { console.warn(error); ordersReady = true; }));
  unsubs.push(onSnapshot(query(collection(db, "shopMessages"), where("ownerUid", "==", user.uid)), (snap) => {
    if (version !== authVersion) return;
    messages = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
    renderMessages();
  }, (error) => console.warn(error)));
});
// 會員中心的標題沿用 77select 品牌。
new MutationObserver(() => {
  document.querySelectorAll(".member-auth-kicker").forEach((n) => { if (n.textContent.trim() === "77waxing MEMBER") n.textContent = "77select MEMBER"; });
  const t = document.querySelector("#member-center-title");
  if (t && t.textContent.trim() === "我的紀錄") t.textContent = "會員中心";
}).observe(document.body, { childList: true, subtree: true });

/* ---------------- routing ---------------- */
// 77select 網域的頁面用 <base href> 指向 77-waxing-site/shop/，所以站內 # 連結要自己處理，避免跳到另一個網址。
document.addEventListener("click", (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest?.("a[href^='#']");
  if (!a || a.target) return;
  e.preventDefault();
  const h = a.getAttribute("href").slice(1);
  if (!sheet.hidden) closeSheet();
  if (("#" + h) === location.hash) route(); else location.hash = h;
});
const vh = $("view-home"), vp = $("view-product");
let inApp = false;
async function route() {
  const h = decodeURIComponent(location.hash.slice(1));
  const isProduct = catalogReady && catalog.bySlug.has(h);
  if (isProduct) await renderProduct(h);
  if (!isProduct) document.title = "77select｜日常保養選物";
  vh.hidden = isProduct; vp.hidden = !isProduct;
  document.body.classList.toggle("is-home", !isProduct);
  $$("[data-nav]").forEach((a) => a.classList.toggle("on", (!isProduct && a.dataset.nav === (h || "home")) || (isProduct && a.dataset.nav === "shop")));
  const target = !isProduct && h && h !== "home" ? document.getElementById(h) : null;
  if (target) target.scrollIntoView(); else window.scrollTo(0, 0);
}
window.addEventListener("hashchange", () => { inApp = true; route(); });
$("back-btn").addEventListener("click", () => { if (inApp && history.length > 1) history.back(); else location.hash = "shop"; });

/* ---------------- boot ---------------- */
function applySettings(next) {
  settings = next || {};
  const sf = settings.storefront && typeof settings.storefront === "object" ? settings.storefront : {};
  SF = { ...SETTINGS, ...Object.fromEntries(Object.entries(sf).filter(([, v]) => v !== null && v !== "")) };
  SF.free711 = int(SF.free711) || SETTINGS.free711;
  SF.freeHome = int(SF.freeHome) || SETTINGS.freeHome;
}
async function refreshCatalog() {
  const [products, nextSettings] = await Promise.all([fetchProducts(), fetchSettings()]);
  if (!products) throw new Error("商品資料暫時讀不到，請確認網路後再試。");
  applySettings(nextSettings);
  catalog = buildCatalog(products);
  catalogReady = true;
}
function legacyRedirect() {
  const params = new URLSearchParams(location.search);
  const pid = params.get("product");
  if (pid && !location.hash) {
    const slug = Object.entries(PRODUCTS).find(([, d]) => d.fid === pid)?.[0] || catalog.list.find((p) => p.productId === pid)?.slug;
    if (slug) history.replaceState(null, "", location.pathname + "#" + slug);
  } else if (params.has("collection") && !location.hash) history.replaceState(null, "", location.pathname + "#shop");
}
function renderAll() {
  applyCopy();
  renderStars();
  renderGrid();
  renderReviews();
  renderFaq();
  badge();
  afterRender("home");
}
renderFaq();
badge();
try {
  await refreshCatalog();
} catch (error) {
  console.error(error);
  $("pgrid").innerHTML = "";
  const p = el("p", "trial-note", "商品資料暫時讀不到，請重新整理再試一次，或直接 LINE 問 77。");
  $("pgrid").append(p);
}
legacyRedirect();
reconcile();
renderAll();
route();

/* ---------------- 前台編輯模式 ---------------- */
// 網址加上 ?edit 進入；同一個分頁之後都保持編輯模式，直到按「離開編輯」。
const wantEdit = new URLSearchParams(location.search).has("edit") || sessionStorage.getItem("77select-edit") === "1";
if (wantEdit) {
  try { sessionStorage.setItem("77select-edit", "1"); } catch { /* private mode */ }
  import("./store-edit.js?v=20261208-rwd1").then((m) => m.start({
    get SF() { return SF; }, get settings() { return settings; }, get catalog() { return catalog; }, get product() { return P; },
    defaults: { FAQ, REVIEWS, REVIEW_PHOTOS, STARS },
    setEditing(on) { editing = on; },
    onRender(fn) { renderHooks.add(fn); },
    preview(next) { applySettings(next); renderAll(); },
    async reloadProduct() { await refreshCatalog(); if (P) await renderProduct(P.slug); },
    photoDocs, photoSource, safeHtml, toast, route, renderAll,
  })).catch((error) => console.error("77select editor", error));
}
