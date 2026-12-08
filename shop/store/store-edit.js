// 77select 前台編輯模式：管理員直接在前台畫面上點文字修改，所見即所得。
// 進入方式：前台網址加上 ?edit（後台「前台編輯」也有按鈕）。只有 admins 名單裡的帳號能儲存。
// 可以編輯：最上方標語、主視覺文字、關於 77select、明星商品、常見問題（Q&A）、客人好評、客人照片（上傳檔案），
// 以及商品頁的名稱、分類文字、特色標籤與商品介紹。價格、庫存、規格與商品圖片仍在後台修改。
import { getApps, initializeApp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import { browserLocalPersistence, getAuth, onAuthStateChanged, setPersistence, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { deleteDoc, doc, getDoc, getFirestore, serverTimestamp, setDoc, updateDoc } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";
import { firebaseConfig } from "../../assets/firebase-config.js?v=20261026-audit1";

// 跟後台共用同一個 Firebase app 名稱：在後台登入過，前台編輯就不用再登入一次（同網域共用登入狀態）。
const APP = "77waxing-shop-admin";
const ADMIN_URL = "https://5j1u35k6.github.io/77-waxing-site/shop/admin.html";
const MAX_PHOTO = 800000; // 單張照片 data URL 上限（Firestore 單一文件 1 MiB）

const $ = (id) => document.getElementById(id);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const clone = (v) => JSON.parse(JSON.stringify(v ?? null));
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

let api, auth, db;
let on = false, draft = null, original = null, homeDirty = false;
const prodDrafts = new Map(); // productId → { id, name, catLabel, tags, detail, dirty:Set }
const newPhotos = new Map(); // rvphoto-id → dataUrl（還沒儲存的上傳照片）

/* ---------------- 編輯列 ---------------- */
const CSS = `
body.ed-on{padding-bottom:84px}
.ed-bar{position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:90;width:min(960px,calc(100% - 20px));display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;padding:10px 14px;border-radius:18px;background:#2f2420;color:#fff5e9;box-shadow:0 10px 30px rgba(0,0,0,.28);font:14px/1.5 "Noto Sans TC",sans-serif}
.ed-bar b{letter-spacing:.08em}
.ed-bar .ed-msg{flex:1;min-width:160px;color:#e9d9c6;font-size:13px}
.ed-bar .ed-msg a{color:#ffd2b5}
.ed-bar button{min-height:40px;padding:0 16px;border-radius:999px;border:1px solid #6f5d50;background:none;color:#fff5e9;font:inherit;cursor:pointer}
.ed-bar button.ed-primary{background:#e08b62;border-color:#e08b62;color:#2f2420;font-weight:700}
.ed-bar button:disabled{opacity:.45;cursor:default}
.ed-login{display:flex;flex-wrap:wrap;gap:8px;width:100%}
.ed-login[hidden]{display:none}
.ed-login input{flex:1 1 180px;min-height:40px;border-radius:12px;border:1px solid #6f5d50;background:#3a2d27;color:#fff5e9;padding:0 12px;font:inherit}
body.ed-on [data-ed]{outline:1.5px dashed rgba(166,83,49,.55);outline-offset:3px;border-radius:4px;cursor:text;min-width:2em}
body.ed-on [data-ed]:hover{outline-color:#a65331;background:rgba(224,139,98,.08)}
body.ed-on [data-ed]:focus{outline:2px solid #a65331;background:rgba(224,139,98,.12)}
body.ed-on [data-ed]:empty:before{content:attr(data-ed-ph);color:#b79c88}
body.ed-on .hero-cap [data-ed]{outline-color:rgba(255,245,233,.7)}
body.ed-on .ed-auto{opacity:.55}
body.ed-on .auto-keys{opacity:.7}
.auto-keys{display:contents}
.ed-tools{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:8px 0 0;padding:6px;border-radius:12px;background:#f3e7da;color:#392b23;font:13px/1.3 "Noto Sans TC",sans-serif}
.ed-tools button,.ed-tools select,.ed-add button,.ed-add select,.ed-add label{min-height:34px;border-radius:999px;border:1px solid #d9bb9a;background:#fffdf9;color:#392b23;padding:0 12px;font:inherit;font-size:13px;cursor:pointer}
.ed-tools select{max-width:200px}
.ed-tools .ed-del{color:#c0392b}
.ed-add{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0 4px}
.ed-add button,.ed-add label{border-style:dashed;border-color:#a65331;color:#a65331;display:inline-flex;align-items:center}
.ed-add input[type=file]{display:none}
.ed-ph{position:relative;display:inline-block;flex:0 0 auto}
.ed-ph img{display:block}
.ed-ph .ed-tools{position:absolute;left:6px;right:6px;bottom:6px;margin:0;justify-content:center;background:rgba(255,253,249,.92)}
.rv-gal .ed-ph{scroll-snap-align:start}
@media(min-width:1000px){.rv-gal .ed-ph img{width:100%}}
.ed-note{font-size:12px;color:#a65331;margin:6px 0 0}
`;
let bar, msg, saveBtn, discardBtn, loginForm;
function buildBar() {
  document.head.append(Object.assign(document.createElement("style"), { textContent: CSS }));
  bar = el("div", "ed-bar"); bar.setAttribute("role", "region"); bar.setAttribute("aria-label", "前台編輯");
  msg = el("span", "ed-msg", "正在確認管理員登入…");
  saveBtn = el("button", "ed-primary", "儲存變更"); saveBtn.type = "button"; saveBtn.disabled = true;
  discardBtn = el("button", null, "放棄修改"); discardBtn.type = "button"; discardBtn.disabled = true;
  const exit = el("button", null, "離開編輯"); exit.type = "button";
  loginForm = el("form", "ed-login"); loginForm.hidden = true;
  loginForm.innerHTML = '<input name="email" type="email" autocomplete="username" placeholder="管理員 Email" required><input name="password" type="password" autocomplete="current-password" placeholder="密碼" required><button class="ed-primary" type="submit">登入編輯</button>';
  bar.append(el("b", null, "前台編輯"), msg, discardBtn, saveBtn, exit, loginForm);
  document.body.append(bar);
  document.body.classList.add("ed-on");
  saveBtn.addEventListener("click", saveAll);
  discardBtn.addEventListener("click", discard);
  exit.addEventListener("click", leave);
  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const b = loginForm.querySelector("button"); b.disabled = true;
    try {
      await signInWithEmailAndPassword(auth, loginForm.elements.email.value.trim(), loginForm.elements.password.value);
      loginForm.elements.password.value = "";
    } catch (error) {
      console.error(error);
      say("登入失敗，請確認 Email 和密碼。");
    } finally { b.disabled = false; }
  });
}
function say(text, link) {
  msg.textContent = text;
  if (link) { msg.append(" "); const a = el("a", null, link[0]); a.href = link[1]; a.target = "_blank"; a.rel = "noopener"; msg.append(a); }
}
const anyDirty = () => homeDirty || [...prodDrafts.values()].some((d) => d.dirty.size);
function refreshBar() {
  if (!on) return;
  saveBtn.disabled = !anyDirty();
  discardBtn.disabled = !anyDirty();
  const onProduct = !$("view-product").hidden;
  if (anyDirty()) say("有還沒儲存的修改。");
  else if (onProduct) say("點虛線框的文字就能修改。價格、庫存、規格和商品圖片請到", ["後台 ↗", ADMIN_URL]);
  else say("點虛線框的文字就能直接修改，用下方的按鈕新增、排序或刪除。");
}
function leave() {
  if (anyDirty() && !confirm("還有沒儲存的修改，確定要離開編輯嗎？")) return;
  homeDirty = false; prodDrafts.clear();
  try { sessionStorage.removeItem("77select-edit"); } catch { /* private mode */ }
  location.href = location.pathname + location.hash;
}
window.addEventListener("beforeunload", (e) => { if (on && anyDirty()) { e.preventDefault(); e.returnValue = ""; } });

/* ---------------- 草稿 ---------------- */
function snapshot() {
  const SF = api.SF, d = api.defaults;
  const list = (v, fallback) => clone(Array.isArray(v) && v.length ? v : fallback);
  return {
    motto: $("motto").textContent.trim(),
    heroEn: $("hero-en").textContent.trim(),
    heroZh: $("hero-zh").textContent.trim(),
    about: { title: $("about-title").textContent.trim(), text: $("about-text").textContent.trim() },
    stars: list(SF.stars, d.STARS.map((x) => ({ ...x, save: "" }))).map((x) => ({ slug: x.slug || "", rank: x.rank || "", why: x.why || "", save: x.save || "" })),
    faq: list(SF.faq, d.FAQ).map((x) => ({ group: x.group || "", q: x.q || "", a: x.a || "" })),
    reviews: list(SF.reviews, d.REVIEWS).map((x) => ({ name: x.name || "", prod: x.prod || "", text: x.text || "" })),
    reviewPhotos: list(SF.reviewPhotos, d.REVIEW_PHOTOS).map(String),
  };
}
function nextSettings() {
  const s = api.settings || {};
  return {
    ...s,
    homeContent: { ...(s.homeContent || {}), about: `${draft.about.title}\n\n${draft.about.text}` },
    storefront: {
      ...(s.storefront || {}),
      motto: draft.motto, heroEn: draft.heroEn, heroZh: draft.heroZh,
      stars: draft.stars, faq: draft.faq, reviews: draft.reviews, reviewPhotos: draft.reviewPhotos,
    },
  };
}
// 版面有增減時重新畫，文字修改不重畫（避免游標跳掉）。
function repaint() { homeDirty = true; api.preview(nextSettings()); refreshBar(); }
function setPath(path, value) {
  const [head, i, key] = path.split(".");
  if (head === "faqGroup") {
    const from = Number(i), old = draft.faq[from]?.group;
    for (let k = from; k < draft.faq.length && draft.faq[k].group === old; k += 1) draft.faq[k].group = value;
  } else if (head === "about") draft.about[i] = value;
  else if (["stars", "faq", "reviews"].includes(head)) { if (draft[head][Number(i)]) draft[head][Number(i)][key] = value; }
  else if (head === "p") {
    const pd = prodDrafts.get(api.product?.productId);
    if (pd) { pd[i] = value; pd.dirty.add(i); }
    refreshBar(); return;
  } else draft[head] = value;
  homeDirty = true; refreshBar();
}
function richValue(node) {
  const c = node.cloneNode(true);
  c.querySelectorAll(".ed-tools,[data-auto]").forEach((n) => n.remove());
  c.querySelectorAll("[contenteditable],[data-ed],[data-ed-i],[data-ed-ph]").forEach((n) => { n.removeAttribute("contenteditable"); n.removeAttribute("data-ed"); n.removeAttribute("data-ed-i"); n.removeAttribute("data-ed-ph"); n.classList.remove("ed-field"); if (!n.className) n.removeAttribute("class"); });
  c.querySelectorAll("details[open]").forEach((n) => n.removeAttribute("open"));
  return c.innerHTML.trim();
}
function answerValue(node) {
  return richValue(node).replace(/<div>/gi, "<br>").replace(/<\/div>/gi, "").replace(/^<br>/i, "").replace(/<br\s*\/?>/gi, "\n").replace(/&nbsp;/g, " ").trim();
}

/* ---------------- 把畫面變成可以編輯 ---------------- */
function tools(list, i, extra) {
  const box = el("div", "ed-tools"); box.contentEditable = "false";
  const btn = (label, act, cls) => { const b = el("button", cls, label); b.type = "button"; b.dataset.edAct = act; b.dataset.edList = list; b.dataset.edIdx = i; return b; };
  if (extra) box.append(extra);
  box.append(btn("↑", "up"), btn("↓", "down"));
  if (list === "faq") box.append(btn("＋ 下面加一題", "add-after"));
  box.append(btn("刪除", "del", "ed-del"));
  return box;
}
function productSelect(value, list, i, key, blank) {
  const s = el("select"); s.dataset.edSel = `${list}.${i}.${key}`; s.setAttribute("aria-label", "選擇商品");
  if (blank) s.append(new Option(blank, ""));
  api.catalog.list.forEach((p) => s.append(new Option(p.name, p.slug, false, p.slug === value)));
  if (value && !api.catalog.bySlug.has(value)) s.append(new Option(value + "（找不到）", value, false, true));
  return s;
}
function addBar(after, buttons) {
  const box = el("div", "ed-add");
  buttons.forEach((b) => box.append(b));
  after.after(box);
}
function addBtn(label, act, list) { const b = el("button", null, label); b.type = "button"; b.dataset.edAct = act; b.dataset.edList = list; return b; }

function decorateHome() {
  $$(".ed-add").forEach((n) => n.remove());
  $("motto").dataset.ed = "motto";
  $("hero-en").dataset.ed = "heroEn";
  $("hero-zh").dataset.ed = "heroZh";
  $("about-title").dataset.ed = "about.title";
  $("about-text").dataset.ed = "about.text";
  // 明星商品
  $$("#stars-row > [data-ed-i]").forEach((a) => {
    const i = Number(a.dataset.edI);
    a.querySelector(".star-tx")?.append(tools("stars", i, productSelect(draft.stars[i]?.slug, "stars", i, "slug")));
  });
  addBar($("stars-row"), [addBtn("＋ 新增明星商品", "add", "stars")]);
  // 客人好評
  $$("#rv-row > [data-ed-i]").forEach((c) => {
    const i = Number(c.dataset.edI);
    c.append(tools("reviews", i, productSelect(draft.reviews[i]?.prod, "reviews", i, "prod", "（不連結商品）")));
  });
  addBar($("rv-row"), [addBtn("＋ 新增一則好評", "add", "reviews")]);
  // 客人照片（上傳檔案）
  $$("#rv-gal > img[data-ed-i]").forEach((img) => {
    const wrap = el("span", "ed-ph"); img.before(wrap); wrap.append(img, tools("reviewPhotos", Number(img.dataset.edI)));
  });
  const up = el("label"); up.append("＋ 上傳客人照片");
  const file = el("input"); file.type = "file"; file.accept = "image/*"; file.multiple = true; file.dataset.edUpload = "1"; up.append(file);
  addBar($("rv-gal"), [up]);
  $("rv-gal").nextElementSibling.append(el("p", "ed-note", "可以一次選多張；照片會自動壓縮，按「儲存變更」後才會上傳。請先取得客人同意，避免拍到臉和個資。"));
  // 常見問題
  $$("#faq-list > details[data-ed-i]").forEach((d) => {
    d.open = true;
    d.append(tools("faq", Number(d.dataset.edI)));
  });
  addBar($("faq-list"), [addBtn("＋ 新增問題", "add", "faq"), addBtn("＋ 新增分類", "add-group", "faq")]);
  $$("#view-home [data-ed]").forEach(makeEditable);
}
function makeEditable(n) {
  n.classList.add("ed-field");
  if (n.dataset.edRich) n.contentEditable = "true";
  else { n.contentEditable = "plaintext-only"; if (n.contentEditable !== "plaintext-only") n.contentEditable = "true"; }
  n.spellcheck = false;
}

function decorateProduct() {
  const P = api.product;
  $$("#view-product [data-ed]").forEach((n) => { n.removeAttribute("data-ed"); n.removeAttribute("contenteditable"); });
  $$("#view-product .ed-note").forEach((n) => n.remove());
  if (!P) return;
  if (!P.productId) { $("p-name").after(el("p", "ed-note", "這個商品還沒在後台建立，請先到後台建立後再編輯。")); return; }
  let pd = prodDrafts.get(P.productId);
  if (!pd) {
    pd = { id: P.productId, name: P.name, catLabel: P.catLabel, tags: P.tags.join("｜"), detail: null, dirty: new Set() };
    prodDrafts.set(P.productId, pd);
  }
  // 還沒儲存的草稿，切回這個商品時放回畫面上。
  if (pd.dirty.has("name")) $("p-name").textContent = pd.name;
  if (pd.dirty.has("catLabel")) $("p-cat").textContent = pd.catLabel;
  if (pd.dirty.has("detail")) { $$("#pbody > :not([data-auto])").forEach((n) => n.remove()); $("pbody").append(api.safeHtml(pd.detail)); }
  $("p-name").dataset.ed = "p.name";
  $("p-cat").dataset.ed = "p.catLabel";
  const tags = $("p-tags"); tags.textContent = pd.tags; tags.dataset.ed = "p.tags"; tags.dataset.edPh = "特色標籤，用｜分開";
  const body = $("pbody"); body.dataset.ed = "p.detail"; body.dataset.edRich = "1";
  $$("#pbody details").forEach((d) => { d.open = true; });
  $$("#pbody [data-auto]").forEach((n) => { n.contentEditable = "false"; n.title = "依規格自動產生，請到後台改規格和價格"; });
  $$("#view-product [data-ed]").forEach(makeEditable);
  tags.after(el("p", "ed-note", "特色用「｜」分開；商品介紹可以直接改字，Ctrl/⌘+B 加粗。"));
}
function decorate(kind) {
  if (!on) return;
  if (kind === "home") decorateHome();
  if (kind === "product") decorateProduct();
  refreshBar();
}

/* ---------------- 事件 ---------------- */
function bindEvents() {
  document.addEventListener("input", (e) => {
    if (!on) return;
    const n = e.target.closest?.("[data-ed]");
    if (!n) return;
    const path = n.dataset.ed;
    if (path === "p.detail") setPath(path, richValue(n));
    else if (n.dataset.edRich) setPath(path, answerValue(n));
    else setPath(path, n.innerText.replace(/\s*\n\s*/g, " ").trim());
  });
  document.addEventListener("change", async (e) => {
    if (!on) return;
    const sel = e.target.closest?.("[data-ed-sel]");
    if (sel) { const [list, i, key] = sel.dataset.edSel.split("."); draft[list][Number(i)][key] = sel.value; repaint(); return; }
    if (e.target.matches?.("[data-ed-upload]")) { await upload([...e.target.files]); e.target.value = ""; }
  });
  // 編輯模式下，點可以編輯的區塊不要跳頁、不要收合。
  document.addEventListener("click", (e) => {
    if (!on) return;
    const act = e.target.closest?.("[data-ed-act]");
    if (act) { e.preventDefault(); act_(act.dataset.edAct, act.dataset.edList, Number(act.dataset.edIdx)); return; }
    if (e.target.closest?.("[data-ed-list] a, [data-ed] a, summary[data-ed], .ed-tools, a[data-ed-i]")) e.preventDefault();
  }, true);
  document.addEventListener("keydown", (e) => {
    if (!on) return;
    const n = e.target.closest?.("[data-ed]");
    if (!n) return;
    if (e.key === "Enter" && !n.dataset.edRich) { e.preventDefault(); n.blur(); }
    if (e.key === " " && n.matches("summary")) { e.preventDefault(); document.execCommand("insertText", false, " "); }
  }, true);
  // 貼上時只貼純文字，避免帶進別的網站的樣式。
  document.addEventListener("paste", (e) => {
    if (!on || !e.target.closest?.("[data-ed]")) return;
    e.preventDefault();
    document.execCommand("insertText", false, e.clipboardData.getData("text/plain"));
  }, true);
}
function act_(kind, list, i) {
  const rows = draft[list];
  if (kind === "up" || kind === "down") {
    const j = i + (kind === "up" ? -1 : 1);
    if (j < 0 || j >= rows.length) return;
    [rows[i], rows[j]] = [rows[j], rows[i]];
  } else if (kind === "del") {
    if (list !== "reviewPhotos" && rows.length <= 1) { api.toast("至少要留一項", false); return; }
    rows.splice(i, 1);
  } else if (kind === "add-after") {
    rows.splice(i + 1, 0, { group: rows[i]?.group || "", q: "新的問題", a: "回答內容" });
  } else if (kind === "add-group") {
    rows.push({ group: "新分類", q: "新的問題", a: "回答內容" });
  } else if (kind === "add") {
    if (list === "stars") {
      const used = new Set(rows.map((r) => r.slug));
      const p = api.catalog.list.find((x) => !used.has(x.slug)) || api.catalog.list[0];
      if (!p) return;
      rows.push({ slug: p.slug, rank: p.catLabel || "", why: p.badge || "", save: "" });
    } else if (list === "reviews") rows.push({ name: "LINE 客人", prod: "", text: "客人的話" });
    else if (list === "faq") rows.push({ group: rows[rows.length - 1]?.group || "", q: "新的問題", a: "回答內容" });
  }
  repaint();
}

/* ---------------- 客人照片上傳 ---------------- */
function readFile(file) {
  return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = reject; r.readAsDataURL(file); });
}
function loadImage(src) {
  return new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = src; });
}
async function compress(file) {
  const image = await loadImage(await readFile(file));
  for (const [side, quality] of [[1400, 0.82], [1200, 0.76], [1000, 0.7], [800, 0.66], [640, 0.6]]) {
    const scale = Math.min(1, side / Math.max(image.naturalWidth, image.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(image.naturalWidth * scale)); c.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = c.getContext("2d", { alpha: false });
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(image, 0, 0, c.width, c.height);
    const url = c.toDataURL("image/jpeg", quality);
    if (url.length <= MAX_PHOTO) return url;
  }
  throw new Error("照片太大了，請換一張小一點的照片。");
}
async function upload(files) {
  const images = files.filter((f) => /^image\//.test(f.type));
  if (!images.length) return;
  say(`正在處理 ${images.length} 張照片…`);
  let ok = 0;
  for (const f of images) {
    try {
      const url = await compress(f);
      const id = `rvphoto-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
      newPhotos.set(id, url);
      api.photoDocs.set(id, Promise.resolve(url));
      draft.reviewPhotos.push(id);
      ok += 1;
    } catch (error) {
      console.error(error);
      api.toast(`「${f.name}」${error?.message || "無法讀取，請換一張照片"}`, false);
    }
  }
  if (ok) repaint();
  else refreshBar();
}

/* ---------------- 儲存 ---------------- */
async function saveAll() {
  saveBtn.disabled = true; discardBtn.disabled = true;
  say("儲存中…");
  try {
    if (homeDirty) await saveHome();
    for (const pd of prodDrafts.values()) if (pd.dirty.size) await saveProduct(pd);
    say("已儲存，客人重新整理就會看到。");
    api.toast("已儲存", false);
  } catch (error) {
    console.error(error);
    say(error?.message || "儲存失敗，請確認管理員登入狀態後再試。");
    saveBtn.disabled = false; discardBtn.disabled = false;
    return;
  }
  setTimeout(refreshBar, 2500);
}
async function saveHome() {
  const keep = draft.reviewPhotos.filter((x) => !/^rvphoto-/.test(x) || newPhotos.has(x) || (original.storefront?.reviewPhotos || []).includes(x));
  draft.reviewPhotos = keep;
  for (const [id, dataUrl] of newPhotos) {
    if (!draft.reviewPhotos.includes(id)) continue;
    await setDoc(doc(db, "shopSettings", id), { kind: "review_photo", dataUrl, createdAt: serverTimestamp() });
  }
  const data = nextSettings();
  const storefront = {
    motto: draft.motto, heroEn: draft.heroEn, heroZh: draft.heroZh,
    stars: draft.stars.filter((r) => r.slug),
    faq: draft.faq.filter((r) => r.q.trim()),
    reviews: draft.reviews.filter((r) => r.text.trim()),
    reviewPhotos: draft.reviewPhotos,
  };
  await setDoc(doc(db, "shopSettings", "public"), { storefront, homeContent: { about: data.homeContent.about }, updatedAt: serverTimestamp() }, { merge: true });
  const check = (await getDoc(doc(db, "shopSettings", "public"))).data()?.storefront || {};
  if (JSON.stringify(check.faq) !== JSON.stringify(storefront.faq) || JSON.stringify(check.reviewPhotos) !== JSON.stringify(storefront.reviewPhotos)) {
    throw new Error("儲存後讀回的內容不一致，請重新整理再試一次。");
  }
  // 從列表移除的上傳照片，順便刪掉照片檔。
  const before = Array.isArray(original.storefront?.reviewPhotos) ? original.storefront.reviewPhotos : [];
  for (const id of before.filter((x) => /^rvphoto-/.test(x) && !storefront.reviewPhotos.includes(x))) {
    await deleteDoc(doc(db, "shopSettings", id)).catch((error) => console.warn("刪除舊照片", error));
  }
  newPhotos.clear();
  original = clone(data);
  original.storefront = { ...original.storefront, ...storefront };
  homeDirty = false;
}
async function saveProduct(pd) {
  const patch = { updatedAt: serverTimestamp() };
  if (pd.dirty.has("name")) { if (!pd.name.trim()) throw new Error("商品名稱不能空白。"); patch["store.name"] = pd.name.trim(); }
  if (pd.dirty.has("catLabel")) patch["store.catLabel"] = pd.catLabel.trim();
  if (pd.dirty.has("tags")) patch["store.tags"] = pd.tags.split(/[｜|，,]/).map((x) => x.trim()).filter(Boolean);
  if (pd.dirty.has("detail")) patch["store.detailHtml"] = pd.detail;
  await updateDoc(doc(db, "shopProducts", pd.id), patch);
  pd.dirty.clear();
  prodDrafts.delete(pd.id);
  await api.reloadProduct();
}
function discard() {
  if (!confirm("要放棄所有還沒儲存的修改嗎？")) return;
  newPhotos.forEach((_, id) => api.photoDocs.delete(id));
  newPhotos.clear();
  prodDrafts.clear();
  homeDirty = false;
  api.preview(clone(original));
  draft = snapshot();
  api.route();
  refreshBar();
}

/* ---------------- 開始 ---------------- */
function enter() {
  if (on) return;
  on = true;
  api.setEditing(true);
  original = clone(api.settings);
  draft = snapshot();
  api.renderAll();
  api.route();
}
export async function start(storeApi) {
  api = storeApi;
  buildBar();
  bindEvents();
  api.onRender(decorate);
  const app = getApps().find((a) => a.name === APP) || initializeApp(firebaseConfig, APP);
  auth = getAuth(app); db = getFirestore(app);
  await setPersistence(auth, browserLocalPersistence).catch(() => {});
  onAuthStateChanged(auth, async (user) => {
    if (!user || user.isAnonymous) {
      if (on) location.reload();
      loginForm.hidden = false;
      say("請用後台的管理員帳號登入，就能直接在這個畫面修改。");
      return;
    }
    const ok = await getDoc(doc(db, "admins", user.uid)).then((s) => s.exists()).catch(() => false);
    if (!ok) {
      loginForm.hidden = true;
      say("這個帳號沒有管理權限。");
      const out = el("button", null, "換帳號"); out.type = "button"; out.addEventListener("click", () => signOut(auth)); msg.append(" ", out);
      return;
    }
    loginForm.hidden = true;
    enter();
    refreshBar();
  });
}
