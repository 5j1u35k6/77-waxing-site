// 77select 後台「前台內容」：管理新版前台的明星商品、贈品點數、常見問題、客人好評、
// 每個商品的前台文字／圖片／搭配，以及建立設計稿裡的組合商品。
import { getApps } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { addDoc, collection, doc, getDoc, getFirestore, onSnapshot, serverTimestamp, setDoc, updateDoc } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { FAQ, GIFTS, PAIRS, PRODUCTS, REVIEWS, REVIEW_PHOTOS, SETTINGS, STARS } from "./store/catalog.js?v=20261201-store1";
import { DETAILS } from "./store/details.js?v=20261201-store1";
import { normalizeVariants, variantGiftPoints } from "./store/pricing.js?v=20261201-store1";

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
    <p class="sf-help">7-11／全家運費、自取、付款方式仍在「商店設定」頁籤。首頁「關於」文字仍在「首頁」頁籤。</p>
  </details>`;
}
function listPanel(key, title, sub, help, open = false) {
  return `<details class="panel sf-panel" ${open ? "open" : ""}><summary><b>${title}</b><span>${sub}</span></summary><p class="sf-help">${help}</p>${rowsHtml(key, COLS[key], currentRows()[key])}</details>`;
}
function productPanel() {
  const list = [...products].sort((a, b) => (PRODUCTS[slugOf(a)]?.sort ?? 999) - (PRODUCTS[slugOf(b)]?.sort ?? 999));
  const p = products.find((x) => x.id === editing);
  return `<details class="panel sf-panel" ${editing ? "open" : ""}><summary><b>商品前台內容</b><span>名稱、標籤、介紹、圖片、搭配、贈品點數</span></summary>
    <p class="sf-help">價格、規格、庫存、上下架請在「商品」頁籤修改。這裡只管前台怎麼呈現；欄位留白就會用新版設計的預設內容。</p>
    <div class="field"><label>選擇商品</label><select id="sf-product"><option value="">— 選一個商品 —</option>${list.map((x) => `<option value="${esc(x.id)}" ${x.id === editing ? "selected" : ""}>${esc(x.name)}${x.active === false ? "（下架）" : ""}</option>`).join("")}</select></div>
    ${p ? productForm(p) : ""}
  </details>`;
}
function productForm(p) {
  const s = p.store || {};
  const slug = slugOf(p);
  const def = PRODUCTS[slug] || {};
  const cats = Array.isArray(s.cats) && s.cats.length ? s.cats : def.cats || [];
  const bundle = Boolean(s.bundle ?? def.bundle);
  const pairs = Array.isArray(s.pairs) ? s.pairs : (PAIRS[slug] || []).map(([ps, v, why]) => ({ slug: ps, v, why }));
  const variants = normalizeVariants(p);
  return `<div class="sf-product" data-id="${esc(p.id)}">
    <div class="settings-grid">
      <div class="field"><label>前台網址代號（網址 #後面那段，只用英文小寫和 -）</label><input id="sfp-slug" value="${esc(s.slug || slug)}" pattern="[a-z0-9-]+"></div>
      <div class="field"><label>前台顯示名稱</label><input id="sfp-name" value="${esc(s.name || def.name || p.name)}"></div>
      <div class="field"><label>分類標籤文字（例如：臉部・身體）</label><input id="sfp-catlabel" value="${esc(s.catLabel || def.catLabel || "")}"></div>
      <div class="field"><label>出現在哪些分類</label><div class="sf-checks">
        <label class="check-line"><input type="checkbox" data-cat="face" ${cats.includes("face") ? "checked" : ""}><span>臉部保養</span></label>
        <label class="check-line"><input type="checkbox" data-cat="body" ${cats.includes("body") ? "checked" : ""}><span>身體保養</span></label>
        <label class="check-line"><input type="checkbox" id="sfp-bundle" ${bundle ? "checked" : ""}><span>這是組合（放在明星組合、不累積點數）</span></label>
        <label class="check-line"><input type="checkbox" id="sfp-hidden" ${s.hidden ? "checked" : ""}><span>先不要在新版前台顯示</span></label></div></div>
      <div class="field"><label>標籤（用逗號分開）</label><input id="sfp-tags" value="${esc((Array.isArray(s.tags) && s.tags.length ? s.tags : def.tags || []).join("，"))}"></div>
      <div class="field"><label>卡片短語</label><input id="sfp-badge" value="${esc(s.badge ?? def.badge ?? "")}"></div>
      <div class="field"><label>角標（例如：🔥 熱銷 No.1）</label><input id="sfp-hot" value="${esc(s.hot ?? def.hot ?? "")}"></div>
      <div class="field"><label>排列順序（數字小的在前）</label><input id="sfp-sort" type="number" value="${esc(s.sort ?? def.sort ?? "")}"></div>
      <div class="field"><label>組合附贈（例如：C粉 試用瓶）</label><input id="sfp-gift" value="${esc(s.bundleGift ?? def.gift ?? "")}"></div>
      <div class="field"><label>組合原價（顯示「省多少」用）</label><input id="sfp-original" type="number" min="0" value="${esc(s.original ?? def.original ?? "")}"></div>
      <div class="field wide"><label>商品圖片網址（一行一張；留白用預設圖片，再沒有就用「商品」頁籤上傳的圖）</label><textarea id="sfp-slides" rows="3">${esc((Array.isArray(s.slides) ? s.slides : []).join("\n"))}</textarea></div>
    </div>
    <h3 class="sf-h3">規格顯示與贈品點數</h3>
    <div class="table-wrap"><table class="admin-table" style="min-width:0"><thead><tr><th>規格</th><th>前台顯示文字</th><th>每件累積點數</th></tr></thead><tbody>${variants.map((v) => {
      const dv = (def.variants || []).find((x) => x.fv === v.id);
      const auto = variantGiftPoints({ store: { bundle } }, v, num(sf().pointPrice) || 1380);
      return `<tr><td>${esc([v.name, v.capacity].filter(Boolean).join("｜"))}<div class="order-date">NT$${v.priceTWD}・庫存 ${v.stock}</div></td><td><input data-spec="${esc(v.id)}" value="${esc(s.specs?.[v.id] || dv?.spec || "")}" placeholder="${esc([v.name, v.capacity].filter(Boolean).join("｜"))}"></td><td><input data-points="${esc(v.id)}" type="number" min="0" value="${esc(s.giftPoints?.[v.id] ?? "")}" placeholder="自動：${auto}"></td></tr>`;
    }).join("")}</tbody></table></div>
    <h3 class="sf-h3">搭配一起用（商品頁和購物車推薦）</h3>
    ${rowsHtml("pairs", COLS.pairs, pairs)}
    <h3 class="sf-h3">商品介紹內容</h3>
    <p class="sf-help">可用 HTML：&lt;h2&gt;標題&lt;/h2&gt;、&lt;ul class="feats"&gt;特色清單、&lt;div class="tip"&gt;小叮嚀、&lt;details&gt;成分等。清空後儲存會回到預設內容。</p>
    <textarea id="sfp-detail" class="sf-code" rows="16">${esc(s.detailHtml || DETAILS[slug] || "")}</textarea>
    <div class="sf-inline"><button type="button" class="primary-btn" id="sfp-save">儲存這個商品的前台內容</button><a class="mini-btn" href="https://5j1u35k6.github.io/77select/#${esc(s.slug || slug)}" target="_blank" rel="noopener">在前台看</a></div>
  </div>`;
}

function render() {
  if (!active) return;
  ensureNav();
  $$(".admin-nav button").forEach((b) => b.classList.toggle("on", Boolean(b.dataset.storefrontNav)));
  const title = $("#admin-title"); if (title) title.textContent = "前台內容";
  const host = $("#admin-view"); if (!host) return;
  host.innerHTML = `<div class="sf-view">
    ${seedPanel()}
    <form id="sf-form" class="sf-form">
      ${basicPanel()}
      ${listPanel("stars", "明星商品", "首頁最上面的推薦", "第一個會放大顯示。商品要先在「商品」頁籤上架才會出現。", false)}
      ${listPanel("gifts", "贈品點數表", "購物車自選贈品", "顧客每買 1 瓶正裝累積 1 點（組合、試用瓶不算；套用折扣活動的訂單也不累積）。選了「對應庫存規格」的贈品，接單時會扣那個規格的庫存。")}
      ${listPanel("faq", "常見問題", "首頁 Q&A", "同一個分類的問題請放在一起，會依序顯示。")}
      ${listPanel("reviews", "客人好評", "首頁「客人怎麼說」", "只放客人真實的回饋，不要放全名或大頭照。")}
      ${listPanel("upsell", "購物車預設推薦", "「順便帶一瓶？」", "購物車裡的商品沒有設定搭配時，會從這裡推薦。")}
      <details class="panel sf-panel"><summary><b>客人照片</b><span>首頁「客人帶回家的保養」</span></summary><p class="sf-help">一行一個圖片網址，留白會用設計稿的 6 張照片。</p><div class="field"><textarea id="sf-photos" rows="4">${esc((Array.isArray(sf().reviewPhotos) ? sf().reviewPhotos : []).join("\n"))}</textarea></div><p class="sf-help">預設：${REVIEW_PHOTOS.map((x) => `<a href="${SITE + x}" target="_blank" rel="noopener">${x.split("/").pop()}</a>`).join("、")}</p></details>
      <div class="sf-sticky"><button type="submit" class="primary-btn">儲存前台設定</button><a class="mini-btn" href="https://5j1u35k6.github.io/77select/" target="_blank" rel="noopener">開啟前台</a></div>
    </form>
    ${productPanel()}
  </div>`;
  bind();
}
function bind() {
  const view = $(".sf-view");
  view.addEventListener("input", () => { dirty = true; });
  view.addEventListener("click", (e) => {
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
  $("#sf-seed")?.addEventListener("click", seed);
  $("#sf-form").addEventListener("submit", saveSettings);
  $("#sf-product").addEventListener("change", (e) => {
    if (dirty && !confirm("還有沒儲存的修改，確定要切換商品嗎？")) { e.target.value = editing; return; }
    editing = e.target.value; dirty = false; render();
    $(".sf-product")?.scrollIntoView({ block: "start" });
  });
  $("#sfp-save")?.addEventListener("click", saveProduct);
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
    reviewPhotos: $("#sf-photos").value.split("\n").map((x) => x.trim()).filter((x) => /^https:\/\//.test(x)),
  };
  btn.disabled = true;
  try {
    await setDoc(doc(db, "shopSettings", "public"), { storefront, updatedAt: serverTimestamp() }, { merge: true });
    const check = await getDoc(doc(db, "shopSettings", "public"));
    if (JSON.stringify(check.data()?.storefront?.faq) !== JSON.stringify(storefront.faq)) throw new Error("儲存後讀回的內容不一致，請重新整理再試一次。");
    dirty = false;
    flash("前台設定已儲存，重新整理前台就會看到。");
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
  const def = PRODUCTS[slugOf(p)] || {};
  const specs = {}, giftPoints = {};
  $$("[data-spec]").forEach((i) => { if (i.value.trim()) specs[i.dataset.spec] = i.value.trim(); });
  $$("[data-points]").forEach((i) => { if (i.value.trim() !== "") giftPoints[i.dataset.points] = num(i.value); });
  const detail = $("#sfp-detail").value.trim();
  const store = {
    slug,
    name: $("#sfp-name").value.trim(),
    catLabel: $("#sfp-catlabel").value.trim(),
    cats: $$("[data-cat]").filter((i) => i.checked).map((i) => i.dataset.cat),
    bundle: $("#sfp-bundle").checked,
    hidden: $("#sfp-hidden").checked,
    tags: $("#sfp-tags").value.split(/[，,]/).map((x) => x.trim()).filter(Boolean),
    badge: $("#sfp-badge").value.trim(),
    hot: $("#sfp-hot").value.trim(),
    sort: $("#sfp-sort").value === "" ? null : Number($("#sfp-sort").value),
    bundleGift: $("#sfp-gift").value.trim(),
    original: num($("#sfp-original").value),
    slides: $("#sfp-slides").value.split("\n").map((x) => x.trim()).filter((x) => /^https:\/\//.test(x)),
    specs, giftPoints,
    pairs: readRows("pairs").filter((r) => r.slug).map((r) => ({ slug: r.slug, v: num(r.v), why: r.why })),
    detailHtml: detail && detail !== (DETAILS[slug] || DETAILS[slugOf(p)] || "").trim() ? detail : "",
  };
  if (!store.cats.length && !store.bundle) store.cats = def.cats || ["face"];
  const btn = $("#sfp-save"); btn.disabled = true;
  try {
    await updateDoc(doc(db, "shopProducts", p.id), { store, updatedAt: serverTimestamp() });
    dirty = false;
    flash(`「${store.name || p.name}」的前台內容已儲存。`);
  } catch (error) {
    console.error(error);
    flash("儲存失敗，請確認管理員登入狀態後再試。", true);
  } finally { btn.disabled = false; }
}

async function seed() {
  const missing = Object.entries(PRODUCTS).filter(([slug, d]) => !d.fid && !products.some((p) => slugOf(p) === slug));
  if (!missing.length) return;
  const stock = num($("#sf-seed-stock")?.value ?? 20);
  if (!confirm(`要建立 ${missing.map(([, d]) => d.name).join("、")}，每個規格庫存 ${stock} 件，並直接上架嗎？`)) return;
  const btn = $("#sf-seed"); btn.disabled = true; btn.textContent = "建立中…";
  try {
    for (const [slug, d] of missing) {
      const variants = d.variants.map((v) => {
        const [name, capacity = ""] = v.spec.split("｜");
        const id = globalThis.crypto?.randomUUID?.() || `${slug}-${Math.random().toString(36).slice(2)}`;
        return { id, name: capacity ? name : v.spec, capacity, priceTWD: v.price, priceHKD: 0, stock, bulkMinQty: 0, bulkPriceTWD: 0, bulkPriceHKD: 0, _key: v.key, _img: v.img };
      });
      const media = d.slides.map((s, i) => ({ id: `${slug}-${i}`, url: absImg(s.src), variantId: "", sortOrder: i }));
      const prices = variants.map((v) => v.priceTWD);
      const data = {
        name: d.name, category: d.bundle ? "明星組合" : d.catLabel, active: true,
        variants: variants.map(({ _key, _img, ...v }) => v),
        media, imageUrl: media[0]?.url || "",
        price: Math.min(...prices), priceHKD: 0, stock: stock * variants.length,
        pricingModel: "regional-variants-bulk-v2", supportedRegions: ["TW"],
        sortOrder: Math.round((d.sort || 900) / 10), description: (d.tags || []).join("｜"), spec: "",
        store: {
          slug, bundle: Boolean(d.bundle), bundleGift: d.gift || "", original: num(d.original),
          variantImages: Object.fromEntries(variants.map((v) => [v.id, absImg(v._img)])),
          variantKeys: Object.fromEntries(variants.map((v) => [v.id, v._key])),
          specs: Object.fromEntries(variants.map((v) => [v.id, d.variants.find((x) => x.key === v._key)?.spec || ""])),
        },
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      };
      await addDoc(collection(db, "shopProducts"), data);
    }
    await setDoc(doc(db, "shopSettings", "public"), { storefront: { seeded: true }, updatedAt: serverTimestamp() }, { merge: true });
    flash("新版商品已建立並上架。");
  } catch (error) {
    console.error(error);
    flash("建立失敗：" + (error?.message || "請確認管理員登入狀態後再試。"), true);
  } finally { if (btn.isConnected) { btn.disabled = false; btn.textContent = "建立商品"; } }
}

function ensureNav() {
  const nav = $(".admin-nav");
  if (!nav || nav.querySelector("[data-storefront-nav]")) return;
  const b = document.createElement("button");
  b.type = "button"; b.textContent = "前台內容"; b.dataset.storefrontNav = "1";
  b.addEventListener("click", () => {
    if (active && dirty && !confirm("還有沒儲存的修改，確定要重新載入嗎？")) return;
    active = true; editing = ""; dirty = false; render(); scrollTo(0, 0);
  });
  nav.insertBefore(b, nav.querySelector('[data-view="products"]') || null);
}
function subscribe() {
  unsubs.push(onSnapshot(collection(db, "shopProducts"), (snap) => {
    products = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (active && !dirty) render();
  }, console.error));
  unsubs.push(onSnapshot(doc(db, "shopSettings", "public"), (snap) => {
    shop = snap.exists() ? snap.data() : {};
    if (active && !dirty) render();
  }, console.error));
}

try {
  const app = await waitApp();
  auth = getAuth(app); db = getFirestore(app);
  new MutationObserver(ensureNav).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener("click", (e) => {
    if (e.target.closest?.(".admin-nav button") && !e.target.closest("[data-storefront-nav]")) {
      if (active && dirty && !confirm("前台內容還有沒儲存的修改，確定要離開嗎？")) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      active = false; dirty = false;
    }
  }, true);
  onAuthStateChanged(auth, async (user) => {
    const version = ++authVersion;
    unsubs.forEach((u) => u?.()); unsubs = []; active = false; products = []; shop = {};
    if (!user || user.isAnonymous) return;
    const ok = await getDoc(doc(db, "admins", user.uid)).then((s) => s.exists()).catch(() => false);
    if (version !== authVersion || !ok) return;
    subscribe(); ensureNav();
  });
} catch (error) {
  console.error("77select storefront admin failed", error);
}
