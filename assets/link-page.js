// 連結頁（/link/）：價目讀後台「服務管理」（services/catalog-main），
// 77select 明星商品讀商店後台的上架商品與價格，兩邊都不在這裡另存一份。
import { categoryMarkup } from "./home-prices.js?v=20261224-4";
import { isDuplicate } from "./home-cards.js?v=20261224-3";

const PAGE_URL = "https://5j1u35k6.github.io/77-waxing-site/link/";
const SELECT_URL = "https://5j1u35k6.github.io/77select/";
const DB_URL = "https://firestore.googleapis.com/v1/projects/waxing-86909/databases/(default)/documents";
const LINE_URL = "https://line.me/R/ti/p/@517qsogs";
const $ = (id) => document.getElementById(id);
const el = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text != null) node.textContent = text; return node; };

/* 輪播：左右滑動、箭頭與圓點 */
const ARROWS = { prev: ["上一張", "M15 5l-7 7 7 7"], next: ["下一張", "M9 5l7 7-7 7"] };
function setupCarousel(car) {
  const track = car.querySelector(".track");
  const count = track.children.length;
  if (count < 2) return;
  const current = () => Math.round(track.scrollLeft / track.clientWidth);
  const go = (index) => track.scrollTo({ left: ((index + count) % count) * track.clientWidth, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  for (const [side, [label, path]] of Object.entries(ARROWS)) {
    const button = el("button", `ar ${side}`);
    button.type = "button";
    button.setAttribute("aria-label", label);
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
    button.addEventListener("click", () => go(current() + (side === "next" ? 1 : -1)));
    car.append(button);
  }
  const dots = el("div", "dots");
  for (let index = 0; index < count; index += 1) {
    const dot = el("button");
    dot.type = "button";
    dot.setAttribute("aria-label", `第 ${index + 1} 張，共 ${count} 張`);
    dot.addEventListener("click", () => go(index));
    dots.append(dot);
  }
  car.after(dots);
  const mark = () => [...dots.children].forEach((dot, index) => dot.setAttribute("aria-current", String(index === current())));
  track.addEventListener("scroll", mark, { passive: true });
  mark();
}

/* 價目表 */
async function showPrices() {
  const box = $("price");
  try {
    const { loadCatalog, publicCatalog } = await import("./service-catalog-store.js?v=20261209-dur0b");
    const all = publicCatalog(await loadCatalog());
    const categories = all.filter((category) => !isDuplicate(category.key, all) && category.groups.some((group) => group.items.length));
    if (!categories.length) throw new Error("EMPTY_CATALOG");
    const buttons = categories.map((category) => {
      const button = el("button", "", category.name);
      button.type = "button";
      button.addEventListener("click", () => select(category));
      return button;
    });
    const select = (category) => {
      buttons.forEach((button, index) => button.setAttribute("aria-pressed", String(categories[index] === category)));
      box.innerHTML = categoryMarkup(category);
    };
    $("tabs").replaceChildren(...buttons);
    select(categories[0]);
  } catch (error) {
    console.error("link page prices load failed", error);
    box.innerHTML = `<p class="pc-x">價目暫時載入不了，請稍後再試，或<a href="${LINE_URL}">用 LINE 問 77</a>。</p>`;
  }
}

/* 77select 明星商品：清單與介紹跟商店首頁相同，下架的不顯示；讀不到時只留商店按鈕 */
function plain(value) {
  if (!value || "nullValue" in value) return null;
  if ("integerValue" in value || "doubleValue" in value) return Number(value.integerValue ?? value.doubleValue);
  if ("arrayValue" in value) return (value.arrayValue.values || []).map(plain);
  if ("mapValue" in value) return fields(value.mapValue.fields);
  return Object.values(value)[0];
}
const fields = (map = {}) => Object.fromEntries(Object.entries(map).map(([key, value]) => [key, plain(value)]));
async function readJson(url, options) {
  const response = await fetch(url, { credentials: "omit", cache: "no-store", ...options });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}
function priceLabel(product) {
  const prices = (product.variants?.length ? product.variants : [product])
    .map((variant) => Number(variant.priceTWD ?? variant.priceTW ?? variant.price ?? product.price)).filter((price) => price > 0);
  if (!prices.length) return "";
  const min = Math.min(...prices);
  return `NT$${min.toLocaleString("en-US")}${min === Math.max(...prices) ? "" : " 起"}`;
}
async function showStars() {
  const query = { structuredQuery: {
    from: [{ collectionId: "shopProducts" }],
    select: { fields: ["name", "variants", "store", "price"].map((fieldPath) => ({ fieldPath })) },
    where: { fieldFilter: { field: { fieldPath: "active" }, op: "EQUAL", value: { booleanValue: true } } },
  } };
  const [defaults, settings, rows] = await Promise.all([
    import(`${SELECT_URL}store/catalog.js`),
    readJson(`${DB_URL}/shopSettings/public?mask.fieldPaths=storefront.stars`),
    readJson(`${DB_URL}:runQuery`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(query) }),
  ]);
  const slugs = new Map(Object.entries(defaults.PRODUCTS).map(([slug, item]) => [item.fid, slug]));
  const products = new Map();
  for (const row of rows) {
    if (!row.document) continue;
    const id = row.document.name.split("/").pop();
    const product = fields(row.document.fields);
    if (!product.store?.hidden) products.set(product.store?.slug || slugs.get(id) || id, product);
  }
  const saved = fields(settings.fields).storefront?.stars;
  const cards = (saved?.length ? saved : defaults.STARS).flatMap((star) => {
    const product = products.get(star.slug);
    const preset = defaults.PRODUCTS[star.slug] || {};
    const source = product && (product.store?.slides?.[0] || preset.slides?.[0]?.src || product.store?.cardImage || preset.cardImg);
    if (!source) return [];
    const card = el("a", "star");
    card.href = `${SELECT_URL}#${encodeURIComponent(star.slug)}`;
    const image = el("img");
    image.src = new URL(source, SELECT_URL).href;
    image.alt = "";
    image.loading = "lazy";
    const text = el("span");
    text.append(el("small", "", star.rank || ""), el("b", "", product.store?.name || preset.name || product.name), el("small", "", star.why || ""), el("em", "", priceLabel(product)));
    card.append(image, text);
    return [card];
  });
  if (!cards.length) return;
  const car = $("stars");
  car.querySelector(".track").replaceChildren(...cards);
  car.hidden = false;
  setupCarousel(car);
}

/* 分享與 QR Code */
let toastTimer = 0;
function toast(message) {
  const box = $("toast");
  box.textContent = message;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 2600);
}
$("share").addEventListener("click", async () => {
  try {
    if (navigator.share) return await navigator.share({ title: "77waxing × 77select", url: PAGE_URL });
    await navigator.clipboard.writeText(PAGE_URL);
    toast("已複製這一頁的網址");
  } catch (error) {
    if (error?.name !== "AbortError") $("qrbox").showModal(); // 有些 App 內建瀏覽器不能分享或複製，改顯示 QR Code。
  }
});
$("qr").addEventListener("click", () => $("qrbox").showModal());
$("qrbox").addEventListener("click", (event) => { if (event.target === $("qrbox")) $("qrbox").close(); });

document.querySelectorAll("[data-car]").forEach(setupCarousel);
showPrices();
showStars().catch((error) => console.error("link page select products load failed", error));
