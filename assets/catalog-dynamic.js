import { loadCatalog, publicCatalog, watchCatalog } from "./service-catalog-store.js?v=20261026-audit1";
import { bindServiceCareCards } from './service-care-ui.js?v=20261026-audit1';

const B = "/77-waxing-site";
const CACHE_KEY = "77waxing-public-catalog-v1";
let catalog = [];
let scheduled = false;
let rendering = false;
let catalogLoaded = false;
let catalogError = false;

const catalogHierarchyStyle = document.createElement("style");
catalogHierarchyStyle.textContent = ".service-group-head{display:block!important}.service-group-head p{margin:8px 0 0!important;max-width:620px}";
document.head.appendChild(catalogHierarchyStyle);

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
const app = () => document.querySelector("#app");
const normalizedPath = () => {
  let path = location.pathname.startsWith(B) ? location.pathname.slice(B.length) : location.pathname;
  if (!path.startsWith("/")) path = `/${path}`;
  if (path !== "/" && !path.endsWith("/")) path += "/";
  return path;
};
const servicePath = (service) => `${B}/services/${service.slug}/`;
const serviceByPath = () => catalog.find((service) => normalizedPath() === `/services/${service.slug}/`);

function readCachedCatalog() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? publicCatalog(parsed) : [];
  } catch {
    return [];
  }
}

function writeCachedCatalog(next) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(next)); } catch {}
}

function renderLoading() {
  const root = app();
  if (!root || root.querySelector("[data-catalog-loading]")) return;
  const path = normalizedPath();
  if (path !== "/menu/" && path !== "/services/" && !path.startsWith("/services/")) return;
  root.innerHTML = `<section class="section" data-catalog-loading><div class="wrap narrow"><span class="tag">${path === "/menu/" ? "MENU" : "SERVICES"}</span><p class="muted">正在載入最新服務內容…</p></div></section>`;
}

function homeCatalogMessage(kind) {
  const text = kind === "error" ? "服務資料暫時無法載入，請稍後再試，或直接 LINE 問 77。" : "目前沒有開放中的服務，歡迎直接 LINE 問 77。";
  document.querySelectorAll("[data-home-service-grid], [data-home-price-menu]").forEach((host) => {
    host.innerHTML = `<p class="muted">${text}</p>`;
    delete host.dataset.dynamicCatalog;
  });
}

function renderCatalogMessage(kind) {
  const root = app(), path = normalizedPath();
  if (path === "/") { homeCatalogMessage(kind); return; }
  if (!root || (path !== "/menu/" && path !== "/services/" && !path.startsWith("/services/"))) return;
  if (root.dataset.catalogMessage === kind && root.dataset.catalogPath === path && root.querySelector('[data-catalog-message]')) return;
  root.dataset.catalogMessage = kind;
  root.dataset.catalogPath = path;
  const title = kind === "error" ? "服務資料載入失敗" : kind === "empty" ? "目前沒有開放中的服務" : "找不到這個服務項目";
  const message = kind === "error" ? "請稍後再試，或直接聯絡 77waxing。" : kind === "empty" ? "請稍後再回來檢視，或直接聯絡 77waxing。" : "請選擇其他服務，或從價目表檢視目前開放的項目。";
  root.innerHTML = `<section class="section" data-catalog-message><div class="wrap narrow"><h1>${title}</h1><p>${message}</p>${kind === "missing" ? serviceSwitcher("") : ""}<div class="catalog-actions">${kind === "error" ? '<button type="button" class="btn" data-catalog-retry>重新載入</button>' : ""}<a class="btn" href="${B}/">回到首頁</a></div></div></section>`;
  root.querySelector('[data-catalog-retry]')?.addEventListener('click', () => {
    catalogError = false;
    renderLoading();
    start().catch(catalogFailed);
  });
}

function catalogFailed(error) {
  console.error("77waxing dynamic catalog failed", error);
  catalogError = true;
  renderCurrent(true);
}

function markHeader() {
  const nav = document.querySelector(".header nav");
  if (!nav) return;
  const path = normalizedPath();
  nav.querySelectorAll(":scope > a").forEach((link) => link.classList.remove("on"));
  if (path.startsWith("/services/")) [...nav.querySelectorAll("a")].find((link) => link.querySelector(".nav-zh")?.textContent.trim() === "服務")?.classList.add("on");
  if (path === "/menu/") [...nav.querySelectorAll("a")].find((link) => link.querySelector(".nav-zh")?.textContent.trim() === "價目")?.classList.add("on");
}

function serviceSwitcher(activeKey) {
  return `<nav class="service-switcher" aria-label="其他服務項目">${catalog.map((service) => `<a href="${servicePath(service)}" data-catalog-link class="${service.key === activeKey ? "on" : ""}">${esc(service.name)}</a>`).join("")}</nav>`;
}

function renderService(service) {
  const root = app(); if (!root) return;
  rendering = true;
  root.dataset.catalogPath = normalizedPath();
  root.dataset.dynamicCatalog = "1";
  const groups = service.groups.filter((group) => group.items.length);
  root.innerHTML = `<div class="catalog-page" data-catalog-page="service"><section class="catalog-hero"><div class="wrap"><span class="tag">${esc(service.en)}</span><h1>${esc(service.name)}</h1><p class="lead muted">${esc(service.intro)}</p>${serviceSwitcher(service.key)}</div></section><section class="service-detail-section"><div class="wrap">${groups.map((group) => `<div class="service-group" data-service-group="${esc(group.id)}" data-service-kind="${esc(group.kind)}"><div class="service-group-head"><div><span class="tag">${group.kind === "addon" ? "ADD ON" : "SERVICE"}</span><h2>${esc(group.title)}</h2></div>${group.desc ? `<p class="muted">${esc(group.desc)}</p>` : ""}</div><div class="service-item-grid">${group.items.map((item) => `<article class="service-item-card" data-service-item-id="${esc(item.id)}"><h3>${esc(item.name)}</h3>${item.description ? `<p>${esc(item.description)}</p>` : ""}${item.durationLabel ? `<span class="duration">${esc(item.durationLabel)}</span>` : ""}</article>`).join("")}</div></div>`).join("")}<div class="catalog-actions"><a class="btn dark" href="${B}/booking/">立即預約</a><a class="btn" href="${B}/menu/" data-catalog-link>檢視價目</a></div></div></section></div>`;
  bindServiceCareCards(root, service);
  markHeader();
  rendering = false;
  if (location.hash.startsWith("#item=")) setTimeout(() => window.dispatchEvent(new HashChangeEvent("hashchange")), 0);
}

function renderPrice() {
  const root = app(); if (!root) return;
  rendering = true;
  root.dataset.catalogPath = normalizedPath();
  root.dataset.dynamicCatalog = "1";
  root.innerHTML = `<div class="price-page" data-catalog-page="price"><section class="pagehero price-hero"><div class="wrap narrow"><span class="tag">MENU</span><h1>價目表</h1><p class="lead muted">依服務項目依序整理。可用上方分類按鈕快速移動到指定區塊。</p></div></section><div class="price-jump-shell"><nav class="price-jump" aria-label="價目分類">${catalog.map((service, index) => `<button type="button" data-price-jump="price-${esc(service.key)}" class="${index === 0 ? "on" : ""}">${esc(service.name)}</button>`).join("")}</nav></div><section class="price-sections"><div class="wrap narrow">${catalog.map((service) => `<section id="price-${esc(service.key)}" class="price-section" data-price-section="${esc(service.key)}" data-service-slug="${esc(service.slug)}"><div class="price-section-title"><h2>${esc(service.name)}</h2><small>${esc(service.en)}</small></div>${service.groups.filter((group) => group.items.length).map((group) => `<div class="price-group" data-price-kind="${esc(group.kind)}"><h3>${esc(group.priceTitle || group.title)}</h3><div class="price-list">${group.items.map((item) => `<div class="price-row" data-price-item-id="${esc(item.id)}"><b>${esc(item.name)}</b><span class="price">${esc(item.priceLabel || "—")}</span>${item.durationLabel && (group.kind !== "main" || item.durationMinutes !== 90) ? `<p>${esc(item.durationLabel)}</p>` : ""}</div>`).join("")}</div></div>`).join("")}${service.notes?.length ? `<div class="price-note">${service.notes.map((note) => `<div>｜${esc(note)}</div>`).join("")}</div>` : ""}</section>`).join("")}</div></section></div>`;
  bindPriceJump();
  markHeader();
  rendering = false;
  if (location.hash.startsWith("#price-")) setTimeout(() => document.querySelector(location.hash)?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
}

function bindPriceJump() {
  document.querySelectorAll("[data-price-jump]").forEach((button) => {
    button.onclick = () => {
      const target = document.getElementById(button.dataset.priceJump);
      if (!target) return;
      document.querySelectorAll("[data-price-jump]").forEach((entry) => entry.classList.toggle("on", entry === button));
      history.replaceState(null, "", `${location.pathname}#${button.dataset.priceJump}`);
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    };
  });
}

function syncServiceMenus() {
  const html = catalog.map((service) => `<a href="${servicePath(service)}" data-catalog-link><span>${esc(service.name)}</span><small>${esc(service.en)}</small></a>`).join("");
  const flyout = document.querySelector(".header nav .service-flyout");
  if (flyout && flyout.dataset.dynamicCatalog !== "1") { flyout.innerHTML = html; flyout.dataset.dynamicCatalog = "1"; }
  const dropdown = document.querySelector(".header nav .service-dropdown");
  if (dropdown) {
    const current = serviceByPath();
    dropdown.innerHTML = catalog.map((service) => `<a href="${servicePath(service)}" data-catalog-link class="${service.key === current?.key ? "on" : ""}"><strong>${esc(service.name)}</strong><small>${esc(service.en)}</small></a>`).join("");
    dropdown.dataset.dynamicCatalog = "1";
  }
}

function syncHomeCards(force = false) {
  if (normalizedPath() !== "/") return;
  const section = document.querySelector("[data-home-service-catalog]");
  const grid = section?.querySelector("[data-home-service-grid]");
  if (!grid || (!force && grid.dataset.dynamicCatalog === "1")) return;
  const known = {
    women: "今次嘅妳想改變啲咩呢？77waxing幫妳實現願望。",
    men: "唔使怕醜！專業嘅77waxing一樣可以令你變得更型、更有自信！",
    skin: "臉部、粉刺、鬆筋與身體肌膚保養",
    bust: "依時間與需求選擇不同美胸保養流程",
  };
  const homeIntro = (service) => service.key === "women" || service.key === "men"
    ? service.intro || known[service.key]
    : known[service.key] || service.intro || "檢視服務項目與內容";
  grid.innerHTML = catalog.map((service, index) => `<article class="svc-card"><span class="num">${String(index + 1).padStart(2, "0")}</span><h3>${esc(service.name)}</h3>${service.en ? `<small>${esc(service.en)}</small>` : ""}<p>${esc(homeIntro(service))}</p><button type="button" data-home-service-open="${esc(service.key)}">了解更多</button></article>`).join("");
  grid.dataset.dynamicCatalog = "1";
  syncHomePrices();
}

// 服務價目 on the one-page homepage: one tab per service category.
function syncHomePrices() {
  const host = document.querySelector("[data-home-price-menu]");
  if (!host || typeof host.querySelectorAll !== "function") return;
  const selected = host.querySelector('[role="tab"][aria-selected="true"]')?.dataset.priceTab;
  const activeKey = catalog.some((service) => service.key === selected) ? selected : catalog[0]?.key;
  const groupsOf = (service) => service.groups.filter((group) => group.items.length);
  host.innerHTML = `<div class="price-tabs" role="tablist" aria-label="價目分類">${catalog.map((service) => `<button type="button" role="tab" id="price-tab-${esc(service.key)}" aria-controls="price-${esc(service.key)}" aria-selected="${service.key === activeKey}" data-price-tab="${esc(service.key)}">${esc(service.name)}</button>`).join("")}</div>${catalog.map((service) => `<section class="price-panel" role="tabpanel" id="price-${esc(service.key)}" aria-labelledby="price-tab-${esc(service.key)}" ${service.key === activeKey ? "" : "hidden"}>${groupsOf(service).map((group) => `<div class="price-group"><h3>${esc(group.priceTitle || group.title)}</h3>${group.items.map((item) => `<div class="price-row"><b>${esc(item.name)}</b><span class="price">${esc(item.priceLabel || "—")}</span>${item.durationLabel ? `<small>${esc(item.durationLabel)}</small>` : ""}</div>`).join("")}</div>`).join("")}${service.notes?.length ? `<div class="price-notes">${service.notes.map((note) => `<p>｜${esc(note)}</p>`).join("")}</div>` : ""}</section>`).join("")}`;
  host.querySelectorAll("[data-price-tab]").forEach((tab) => tab.addEventListener("click", () => {
    host.querySelectorAll("[data-price-tab]").forEach((other) => other.setAttribute("aria-selected", String(other === tab)));
    host.querySelectorAll('[role="tabpanel"]').forEach((panel) => { panel.hidden = panel.id !== `price-${tab.dataset.priceTab}`; });
  }));
}

// 「了解更多」: introduction, items and prices of one service in a dialog.
function openHomeService(key) {
  const service = catalog.find((entry) => entry.key === key);
  const dialog = document.querySelector("[data-service-dialog]");
  if (!service || !dialog) return;
  const groups = service.groups.filter((group) => group.items.length);
  dialog.innerHTML = `<div class="svc-dialog-inner"><div class="svc-dialog-head"><div>${service.en ? `<small>${esc(service.en)}</small>` : ""}<h2>${esc(service.name)}</h2></div><button type="button" class="svc-dialog-close" aria-label="關閉" data-service-dialog-close>×</button></div>${service.intro ? `<p class="muted">${esc(service.intro)}</p>` : ""}${groups.map((group) => `<section><h3>${esc(group.title)}</h3>${group.desc ? `<p class="muted">${esc(group.desc)}</p>` : ""}${group.items.map((item) => `<div class="svc-item"><b>${esc(item.name)}</b><span class="price">${esc(item.priceLabel || "—")}</span>${item.description ? `<p>${esc(item.description)}</p>` : ""}${item.durationLabel ? `<small>${esc(item.durationLabel)}</small>` : ""}</div>`).join("")}</section>`).join("")}${service.notes?.length ? `<div class="price-notes">${service.notes.map((note) => `<p>｜${esc(note)}</p>`).join("")}</div>` : ""}<a class="btn btn-line" href="https://line.me/R/ti/p/@517qsogs" target="_blank" rel="noopener noreferrer">LINE 預約</a></div>`;
  dialog.querySelector("[data-service-dialog-close]").addEventListener("click", () => dialog.close());
  if (typeof dialog.showModal === "function") { if (!dialog.open) dialog.showModal(); }
  else dialog.setAttribute("open", "");
  dialog.scrollTop = 0;
}

function renderCurrent(force = false) {
  if (rendering) return;
  if (!catalog.length) {
    if (catalogError) renderCatalogMessage("error");
    else if (catalogLoaded) renderCatalogMessage("empty");
    else renderLoading();
    return;
  }
  syncServiceMenus();
  syncHomeCards(force);
  const root = app(); if (!root) return;
  const path = normalizedPath();
  if (path === "/services/") {
    history.replaceState(null, "", servicePath(catalog[0]));
  }
  const service = serviceByPath() || (path === "/services/" ? catalog[0] : null);
  if (service) {
    if (!force && root.dataset.dynamicCatalog === "1" && root.dataset.catalogPath === normalizedPath() && root.querySelector('[data-catalog-page="service"]')) return;
    renderService(service);
    return;
  }
  if (path.startsWith("/services/")) {
    if (catalogError) renderCatalogMessage("error");
    else if (catalogLoaded) renderCatalogMessage("missing");
    else renderLoading();
    return;
  }
  if (path === "/menu/") {
    if (!force && root.dataset.dynamicCatalog === "1" && root.dataset.catalogPath === path && root.querySelector('[data-catalog-page="price"]')) return;
    renderPrice();
  }
}

function schedule() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => { scheduled = false; renderCurrent(); });
}

async function start() {
  const cached = readCachedCatalog();
  if (cached.length) {
    catalog = cached;
    renderCurrent(true);
  } else {
    renderLoading();
  }

  const fresh = publicCatalog(await loadCatalog());
  catalogLoaded = true;
  catalogError = false;
  catalog = fresh;
  writeCachedCatalog(fresh);
  renderCurrent(true);

  await watchCatalog((next) => {
    const publicNext = publicCatalog(next);
    catalog = publicNext;
    writeCachedCatalog(publicNext);
    document.querySelectorAll("[data-dynamic-catalog]").forEach((node) => delete node.dataset.dynamicCatalog);
    renderCurrent(true);
  });
}

document.addEventListener("click", (event) => {
  const link = event.target.closest?.("a[data-catalog-link]");
  if (!link) return;
  let url;
  try { url = new URL(link.href, location.href); } catch { return; }
  if (url.origin !== location.origin || !url.pathname.startsWith(B)) return;
  const relative = url.pathname.slice(B.length) || "/";
  if (relative !== "/menu/" && relative !== "/services/" && !relative.startsWith("/services/")) return;
  event.preventDefault();
  history.pushState(null, "", url.pathname + url.search + url.hash);
  renderCurrent(true);
  if (!url.hash) requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "auto" }));
}, true);

document.addEventListener("click", (event) => {
  const open = event.target.closest?.("[data-home-service-open]");
  if (open) { openHomeService(open.dataset.homeServiceOpen); return; }
  const dialog = event.target.closest?.("[data-service-dialog]");
  if (dialog && event.target === dialog) dialog.close();
});

new MutationObserver(() => schedule()).observe(document.querySelector("#app") || document.body, { childList: true, subtree: true });
addEventListener("popstate", () => setTimeout(() => renderCurrent(true), 0));
addEventListener("hashchange", () => schedule());
start().catch(catalogFailed);

