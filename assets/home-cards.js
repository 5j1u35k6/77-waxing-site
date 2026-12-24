// 首頁「服務項目」卡片：分類、順序、時間跟著後台「服務管理」（services/catalog-main），
// 介紹文字在後台按「首頁介紹」修改，存在 services/home-cards（店家 2026-12-24）。
export const HOME_CARDS_DOC_ID = "home-cards";
export const DEFAULT_DURATION_LABEL = "約 90 分鐘"; // 後台沒填時間時的預設文字，不當成實際時間顯示。

// 後台另外建立、內容跟右邊那一類相同的分類。兩個都開放時算重複，首頁只顯示右邊那一類；
// 右邊那一類刪除或關閉後，就由它接手同一張首頁卡片。
export const EXTRA_CATEGORY_TABS = {
  "cat-mu5773d2-br28n": "skin", // 臉部保養
  "cat-mu9lwcd4-6dpw8": "face", // 臉部放鬆
  "cat-muc3atzf-uiczz": "bust", // 身體放鬆
};

export const isDuplicate = (key, categories) => categories.some((category) => category.key === EXTRA_CATEGORY_TABS[key] && category.enabled !== false);

export const INTIMATE_CARD = "intimate"; // 只在首頁介紹，沒有價目分類。
const LINE_URL = "https://line.me/R/ti/p/@517qsogs";

// 店家還沒在後台改過時的介紹文字。時間不寫在這裡，由後台項目自動帶入。
const DEFAULT_TEXTS = {
  wax: {
    en: "WAXING", title: "熱蠟", summary: "國際熱蠟品牌，低溫、低感手法，女士、男士都可以做。",
    who: "想讓肌膚乾淨光滑、不想天天自己處理的人，女士、男士都可以。",
    what: "使用國際熱蠟品牌，以低溫、低感手法進行，依部位預約，從腋下、手腳到私密處都可以做。結束後會告訴你回家怎麼照顧，讓毛髮更順利長出來，減少內生毛的現象。",
  },
  skin: {
    summary: "專業級水飛梭、低感手工清粉刺，搭配客製化的肌膚保養。",
    who: "有粉刺、顆粒困擾，膚色暗沉、乾燥，或想讓肌膚好好被照顧的人。",
    what: "新式的肌膚管理：先用專業級水飛梭深層清潔，再以低感手法手工清粉刺，最後依你的膚況搭配客製化的保養。每一次都會先看你的皮膚，再決定怎麼做。",
  },
  face: {
    summary: "放鬆臉部緊繃，表情更柔和。",
    who: "臉部容易緊繃、常不自覺咬緊牙，或想好好放鬆一下的人。",
    what: "臉部清潔、手技放鬆、肩頸放鬆、臉部鬆筋，最後到頭皮放鬆。也可以搭配清粉刺一起做。",
  },
  bust: {
    summary: "胸部放鬆、腹部緊實，可以分開做，也可以一起做。",
    who: "想放鬆上半身、肩頸容易緊繃；產後、體重變化較大後，或比較在意腹部線條與保養的人。",
    what: "胸部放鬆：從胸部延伸到肩頸、手部。腹部緊實：腹部按摩搭配保養手法。也可以選胸腹全方位放鬆，一次完整照顧上半身。",
  },
  [INTIMATE_CARD]: {
    en: "INTIMATE", title: "私密保養", summary: "私密肌膚的溫和保養，乾淨、舒適。",
    who: "想讓私密肌膚保持乾淨、舒適，或熱蠟後想多照顧一下的人。",
    what: "依你的肌膚狀態，用溫和的手法和保養品照顧私密肌膚。細節可以先 LINE 聊聊，我們會依你的需要安排。",
  },
};
const TEXT_FIELDS = ["title", "summary", "who", "what"];

// 後台資料還沒載入（或載入失敗）時先顯示的分類。
export const FALLBACK_CATEGORIES = [
  ["women", "女士熱蠟", ""], ["men", "男士熱蠟", ""], ["skin", "肌膚管理", "SKIN CARE"], ["face", "臉部鬆筋", "FACE RELAX"], ["cat-muc3atzf-uiczz", "身體放鬆", "Body Relaxation"],
].map(([key, name, en]) => ({ key, name, en, groups: null }));

const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const lines = (value) => esc(value).replace(/\r?\n/g, "<br>");

// 女士、男士熱蠟在首頁共用一張「熱蠟」卡片。
export const homeCardId = (categoryKey) => (["women", "men"].includes(categoryKey) ? "wax" : EXTRA_CATEGORY_TABS[categoryKey] || categoryKey);

function defaultTexts(id, category) {
  const texts = { en: category?.en || "", title: category?.name || "", summary: category?.intro || "", who: "", what: "", ...DEFAULT_TEXTS[id] };
  // 「身體保養」在首頁叫「胸腹保養」；後台改了分類名稱就用新名稱。
  if (id === "bust" && texts.title === "身體保養") texts.title = "胸腹保養";
  return texts;
}

// 後台存過的文字優先；清空的欄位就是不顯示。
export function cardTexts(id, category, saved = {}) {
  const texts = defaultTexts(id, category);
  for (const field of TEXT_FIELDS) if (typeof saved[id]?.[field] === "string") texts[field] = saved[id][field];
  return texts;
}

// 只存改過的欄位，沒改的（例如標題）繼續跟著分類名稱走。
export function changedTexts(id, category, values) {
  const defaults = defaultTexts(id, category);
  return Object.fromEntries(TEXT_FIELDS.map((field) => [field, String(values[field] || "").replace(/\r\n/g, "\n").trim()]).filter(([field, value]) => value !== defaults[field]));
}

const cardTimes = (categories) => categories.flatMap((category) => (category.groups || [])
  .filter((group) => group.kind !== "addon")
  .flatMap((group) => group.items.filter((item) => item.durationLabel && item.durationLabel !== DEFAULT_DURATION_LABEL)));

function priceLinks(id, categories) {
  if (id === INTIMATE_CARD) return `<a href="${LINE_URL}">LINE 聊聊 →</a>`;
  return categories.filter((category) => !category.groups || category.groups.some((group) => group.items.length))
    .map((category) => `<a href="#services" data-price="${esc(category.key)}">${id === "wax" ? `看${category.key === "women" ? "女士" : "男士"}價目` : "看這項的價目"} →</a>`).join("");
}

// categories 是公開的分類（已去掉沒開放的分類與項目），順序就是首頁順序。
export function homeCardsMarkup(categories, saved = {}) {
  const cards = new Map();
  for (const category of categories) {
    if (isDuplicate(category.key, categories)) continue;
    const id = homeCardId(category.key);
    cards.set(id, [...(cards.get(id) || []), category]);
  }
  // 之後若在後台新增同名分類，就用那個分類，不重複顯示。
  const intimate = cardTexts(INTIMATE_CARD, null, saved);
  if (!categories.some((category) => category.name === intimate.title)) cards.set(INTIMATE_CARD, []);

  return [...cards].map(([id, members]) => {
    const texts = cardTexts(id, members[0], saved);
    const times = cardTimes(members);
    const block = (title, html) => (html ? `<h4>${title}</h4><p>${html}</p>` : "");
    return `<details class="svc" data-card="${esc(id)}"><summary><small>${esc(texts.en)}</small><b>${esc(texts.title)}</b><p>${lines(texts.summary)}</p><span class="svc-more">了解更多</span></summary><div class="svc-x">${block("適合誰", lines(texts.who))}${block("做些什麼", lines(texts.what))}${block("大約多久", times.map((item) => `${esc(item.name)}：${esc(item.durationLabel)}`).join("<br>"))}<div class="svc-go">${priceLinks(id, members)}</div></div></details>`;
  }).join("");
}
