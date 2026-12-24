// 首頁「看價目」視窗：直接讀後台「服務管理」的資料（services/catalog-main），
// 後台改價格、新增或刪除項目，首頁就跟著變。首頁不另外存一份價目（店家 2026-12-24）。
const EN_NAMES = { women: "Women wax", men: "Men wax", skin: "Skin care", face: "Face relax", bust: "Body relax" };
const DEFAULT_DURATION_LABEL = "約 90 分鐘"; // 後台沒填時間時的預設文字，不當成實際時間顯示。
const LINE_URL = "https://line.me/R/ti/p/@517qsogs";

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// 後台可能填「1699」「$1699」「$1,699」或「視範圍」，首頁統一成 $1,699；文字照原樣顯示。
export function priceText(label) {
  const text = String(label || "").trim().replace(/\d{4,}/g, (digits) => Number(digits).toLocaleString("en-US"));
  return /^\d/.test(text) ? `$${text}` : text;
}

function itemMarkup(item) {
  const time = item.durationLabel === DEFAULT_DURATION_LABEL ? "" : item.durationLabel;
  const name = `${esc(item.name)}${time ? `<i>${esc(time)}</i>` : ""}`;
  const price = `<em>${esc(priceText(item.priceLabel))}</em>`;
  // 提醒類的說明（例如「敏感肌不適用」）直接顯示，一般說明點開才看。
  if (item.description && !/不適用/.test(item.description)) return `<details class="pc-r pc-d"><summary><b>${name}<span class="pc-i">說明</span></b>${price}</summary><p>${esc(item.description)}</p></details>`;
  return `<div class="pc-r"><b>${name}</b>${price}${item.description ? `<p class="warn">${esc(item.description)}</p>` : ""}</div>`;
}

export function categoryMarkup(category) {
  const groups = category.groups.filter((group) => group.items.length);
  const title = `${esc(category.name)}${["women", "men"].includes(category.key) ? "價目" : ""}`;
  const body = groups.map((group) => `<div class="pc-g"><h4>${esc(group.priceTitle)}${group.desc ? `<small>${esc(group.desc)}</small>` : ""}</h4>${group.items.map(itemMarkup).join("")}</div>`).join("");
  return `<article class="pc-card"><h3>${title}</h3><p class="pc-en">${esc(EN_NAMES[category.key] || category.en)}</p>${body || messageMarkup("目前沒有開放中的項目。")}${category.notes.map((note) => `<p class="pc-x">${esc(note)}</p>`).join("")}</article>`;
}

const messageMarkup = (text) => `<p class="pc-x" role="status">${text}</p>`;

let loading = null;
function loadPrices() {
  loading ||= import("./service-catalog-store.js?v=20261209-dur0b")
    .then(async ({ loadCatalog, publicCatalog }) => publicCatalog(await loadCatalog()))
    .catch((error) => { loading = null; throw error; });
  return loading;
}

function mount() {
  const dialog = document.getElementById("pm");
  const body = document.getElementById("pmBody");
  const services = document.getElementById("svc");
  if (!dialog || !body || !services) return;
  let lastFocus = null;
  let openKey = "";

  const show = (html) => { body.innerHTML = html; body.scrollTop = 0; };
  const open = async (key) => {
    lastFocus = document.activeElement;
    openKey = key;
    show(`<article class="pc-card">${messageMarkup("正在載入最新價目…")}</article>`);
    dialog.hidden = false;
    document.body.classList.add("lock");
    dialog.querySelector(".pm-back").focus();
    let html;
    try {
      const category = (await loadPrices()).find((entry) => entry.key === key);
      html = category ? categoryMarkup(category) : `<article class="pc-card">${messageMarkup("這個分類目前沒有開放。")}</article>`;
    } catch (error) {
      console.error("home prices load failed", error);
      html = `<article class="pc-card">${messageMarkup(`價目暫時載入不了，請稍後再試，或<a href="${LINE_URL}">用 LINE 問 77</a>。`)}</article>`;
    }
    if (!dialog.hidden && openKey === key) show(html);
  };
  const close = () => {
    dialog.hidden = true;
    document.body.classList.remove("lock");
    lastFocus?.focus?.();
  };

  services.addEventListener("click", (event) => {
    const link = event.target.closest("a[data-price]");
    if (!link) return;
    event.preventDefault();
    open(link.dataset.price);
  });
  dialog.querySelectorAll("[data-pm-close]").forEach((button) => button.addEventListener("click", close));
  addEventListener("keydown", (event) => { if (event.key === "Escape" && !dialog.hidden) close(); });

  // 快捲到服務區時先載入，點開就能直接看到價目。
  if (!("IntersectionObserver" in window)) return;
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    loadPrices().catch(() => {});
  }, { rootMargin: "600px" });
  observer.observe(services);
}

mount();
