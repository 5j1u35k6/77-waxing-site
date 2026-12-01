// 77select 新版前台的預設內容。
// 價格、庫存、上下架以 Firestore shopProducts 為準；這裡只提供版面文字、圖片與搭配建議的預設值。
// 後台「前台內容」可以覆寫這些設定（商品的 store 欄位與 shopSettings/public.storefront）。

export const IMG = (name) => `store/img/${name}.webp`;

// slug → 預設內容。fid 為目前正式 Firestore 商品 id；variants 的 fv 為 Firestore 規格 id。
// 沒有 fid 的商品（組合、水光防曬）需要在後台「前台內容 → 建立新版商品」後才能下單。
export const PRODUCTS = {
  "c-powder": {
    fid: "AXapdIaYgZ7ASxpyXWcS", name: "超激光白皙C粉", catLabel: "臉部保養", cats: ["face"],
    tags: ["淨白透亮", "保濕緊緻", "早晚可用"], badge: "淨白透亮・早晚可用", sort: 10,
    slides: [{ src: IMG("c-powder") }, { src: IMG("cp-texture"), cover: true }, { src: IMG("c-powder-trial") }],
    variants: [
      { fv: "345b4883-0722-4e2d-9da8-d8934573791c", spec: "正裝｜8g × 2", price: 1380, points: 1, img: IMG("c-powder"), slide: 0 },
      { fv: "6c71db18-82d7-46db-a914-bc1d35712c74", spec: "試用瓶｜2g", price: 380, points: 0, img: IMG("c-powder-trial"), slide: 2 },
    ],
  },
  toner: {
    fid: "3eQ74nOjUbFWiTDubK8O", name: "前導穩膚水", catLabel: "臉部保養", cats: ["face"],
    tags: ["微脂囊技術", "長效保濕", "妝前打底"], badge: "長效保濕・妝前打底", hot: "🔥 熱銷 No.1", sort: 40,
    slides: [{ src: IMG("toner") }, { src: IMG("toner-mood2"), cover: true }, { src: IMG("toner-trial"), small: true }],
    variants: [
      { fv: "213f9fd2-94d1-4fe8-b46f-edacd94f782b", spec: "正裝｜120ml", price: 1380, points: 1, img: IMG("toner"), slide: 0 },
      { fv: "f108987f-293c-4638-84aa-e79ee67efc92", spec: "小瓶｜30ml", price: 380, points: 0, img: IMG("toner-trial"), slide: 2 },
    ],
  },
  wash: {
    fid: "IyCPwy6CUiNP1rPYKFKt", name: "氨基酸溫和洗", catLabel: "臉部・身體", cats: ["face", "body"],
    tags: ["微脂囊技術", "溫和不乾澀", "0–99 歲可用"], badge: "微脂囊・溫和不乾澀", sort: 30,
    slides: [{ src: IMG("wash") }, { src: IMG("wash-trial"), small: true }],
    variants: [
      { fv: "3fd347b8-d1fd-4027-941d-e0e8ed1e5e6c", spec: "正裝｜400ml", price: 1380, points: 1, img: IMG("wash"), slide: 0 },
      { fv: "a092187d-4b86-4d3f-8ba3-771cdf2ce978", spec: "試用｜50ml", price: 280, points: 0, img: IMG("wash-trial"), slide: 1 },
    ],
  },
  gel: {
    fid: "hWeTbAHDag8PqGgjKdhD", name: "修護凝膠", catLabel: "臉部・身體", cats: ["face", "body"],
    tags: ["修護首選", "清爽凝膠", "0–99 歲可用"], badge: "修護首選・0–99 歲可用", hot: "👍 77 最推薦", sort: 60,
    slides: [{ src: IMG("gel") }, { src: IMG("gel-big") }, { src: IMG("gel-trial"), small: true }],
    variants: [
      { fv: "1192dc57-5b64-4274-abb4-81aa1683305b", spec: "正裝｜30ml", price: 1380, points: 1, img: IMG("gel"), slide: 0 },
      { fv: "c8680e7f-6ab5-4886-9c1c-06d496e59749", spec: "大瓶｜120ml", price: 4140, points: 3, img: IMG("gel-big"), slide: 1 },
      { fv: "664f8019-d686-4d6e-a341-60831eaacce2", spec: "試用｜5ml", price: 280, points: 0, img: IMG("gel-trial"), slide: 2 },
    ],
  },
  milk: {
    fid: "mVIvpwUxKqE7pZbCrqcj", name: "無香滋潤乳", catLabel: "臉部・身體", cats: ["face", "body"],
    tags: ["深層保濕", "微脂囊技術", "0–99 歲可用"], badge: "深層保濕・0–99 歲可用", sort: 70,
    slides: [{ src: IMG("milk") }, { src: IMG("milk-trial"), small: true }],
    variants: [
      { fv: "f49af1e4-7746-4412-9b3c-f95d5c1517af", spec: "正裝｜400ml", price: 1380, points: 1, img: IMG("milk"), slide: 0 },
      { fv: "ce3c586e-256d-4f14-a39f-594ac418eae3", spec: "試用｜50ml", price: 280, points: 0, img: IMG("milk-trial"), slide: 1 },
    ],
  },
  lotion: {
    fid: "5hdTQOxlbHsZ4vqJtPgN", name: "香氛美白乳液", catLabel: "身體", cats: ["body"],
    tags: ["微脂囊技術", "兩種香味", "不黏膩好吸收"], badge: "微脂囊・香香不黏膩", hot: "💗 77 私心愛用", sort: 100,
    slides: [{ src: IMG("lotus") }, { src: IMG("musk") }, { src: IMG("lotion-20"), small: true }],
    variants: [
      { fv: "7d44234b-d639-4cc6-ba4c-41f1d4e12124", spec: "水蓮花｜500ml", price: 1380, points: 1, img: IMG("lotus"), slide: 0 },
      { fv: "a98bfc89-e933-4a8b-b08e-7e0c1874bc7e", spec: "白麝香｜500ml", price: 1380, points: 1, img: IMG("musk"), slide: 1 },
      { fv: "b828fe8d-ce95-4e1b-9cbb-0791b3d7606d", spec: "水蓮花｜20ml", price: 120, points: 0, img: IMG("lotion-20"), slide: 2 },
      { fv: "e8cc3b6f-ea40-4c4d-abdc-9db098db89bd", spec: "白麝香｜20ml", price: 120, points: 0, img: IMG("lotion-20"), slide: 2 },
    ],
  },
  brightoil: {
    fid: "Ta56PuszjugHevsmVJFA", name: "亮白油", catLabel: "臉部・身體", cats: ["face", "body"],
    tags: ["清爽不油膩", "超好推", "全身都能用"], badge: "顛覆油的印象・超清爽", hot: "💗 77 私心愛用", sort: 90,
    slides: [{ src: IMG("brightoil") }, { src: IMG("brightoil-trial"), small: true }],
    variants: [
      { fv: "508a0b27-8b67-4786-b42d-751242728fa3", spec: "正裝｜120ml", price: 1380, points: 1, img: IMG("brightoil"), slide: 0 },
      { fv: "02d7b9ee-e400-4a1f-8555-e79beb9432c8", spec: "小瓶｜15ml", price: 380, points: 0, img: IMG("brightoil-trial"), slide: 1 },
    ],
  },
  oil: {
    fid: "AHZlpxLifX5PLZ4xXogl", name: "毛孔淨化潔膚油", catLabel: "臉部保養", cats: ["face", "body"],
    tags: ["卸防曬也能洗", "顆粒肌適用", "洗後不乾澀"], badge: "卸防曬・顆粒肌適用", sort: 20,
    slides: [{ src: IMG("oil") }, { src: IMG("oil-trial"), small: true }],
    variants: [
      { fv: "d9ee4997-39c4-4d09-a192-1f8df8eee9e6", spec: "正裝｜300ml", price: 1380, points: 1, img: IMG("oil"), slide: 0 },
      { fv: "cd2b8a0f-dd22-489d-bc68-6c1df35beb63", spec: "小瓶｜30ml", price: 380, points: 0, img: IMG("oil-trial"), slide: 1 },
    ],
  },
  serum: {
    fid: "BGQAB29zzyUnkFxM4FjC", name: "水光緊緻精華液", catLabel: "臉部保養", cats: ["face"],
    tags: ["水感好推開", "緊緻撫紋", "25+ 必備"], badge: "水感好推・緊緻撫紋", sort: 50,
    slides: [{ src: IMG("serum") }, { src: IMG("serum-trial"), small: true }],
    variants: [
      { fv: "8d42fd6b-2092-40b5-8933-8e4cbfbf1f0b", spec: "正裝｜30ml", price: 1380, points: 1, img: IMG("serum"), slide: 0 },
      { fv: "94638a4b-2a33-4e50-8ddd-0159d4cdbb6d", spec: "小瓶｜10ml", price: 680, points: 0, img: IMG("serum-trial"), slide: 1 },
    ],
  },
  sunscreen: {
    name: "水光防曬", catLabel: "臉部保養", cats: ["face"],
    tags: ["韓國 Rxpért", "SPF50+", "水感超好推開"], badge: "怕油膩最愛・SPF50+", hot: "👍 77 最推薦", sort: 80,
    cardImg: IMG("sun"), cardCover: true, cardTop: true,
    slides: [{ src: IMG("sun"), cover: true, top: true }, { src: IMG("sun-sachet"), small: true }],
    variants: [
      { key: "sn-full", spec: "正裝｜55ml", price: 1500, points: 1, img: IMG("sun-set"), pairImg: IMG("sun-tube2"), slide: 0 },
      { key: "sn-trial", spec: "試用包｜1g", price: 68, points: 0, img: IMG("sun-sachet"), slide: 1 },
    ],
  },
  "set-5min": {
    name: "5 分鐘出門系列", catLabel: "明星組合", cats: ["set"], bundle: true, sort: 200,
    tags: ["前導穩膚水＋水光防曬", "送 C粉 試用瓶"], badge: "送 C粉 試用瓶", gift: "C粉 試用瓶", original: 3260,
    slides: [{ src: IMG("set-5min") }, { src: IMG("sun-tube2") }, { src: IMG("toner") }, { src: IMG("c-powder-trial"), small: true }],
    variants: [{ key: "set-5min", spec: "前導穩膚水＋水光防曬", price: 2880, points: 0, img: IMG("set-5min"), slide: 0, parts: [["toner", 0], ["sunscreen", 0], ["c-powder", 1]] }],
  },
  "set-25": {
    name: "25+ 進階保養組合", catLabel: "明星組合", cats: ["set"], bundle: true, sort: 210,
    tags: ["前導穩膚水＋水光緊緻精華液", "送 C粉 試用瓶"], badge: "送 C粉 試用瓶", gift: "C粉 試用瓶", original: 3140,
    slides: [{ src: IMG("set-25") }, { src: IMG("toner") }, { src: IMG("serum") }, { src: IMG("c-powder-trial"), small: true }],
    variants: [{ key: "set-25", spec: "前導穩膚水＋精華液", price: 2760, points: 0, img: IMG("set-25"), slide: 0, parts: [["toner", 0], ["serum", 0], ["c-powder", 1]] }],
  },
  "set-oily": {
    name: "油肌系列", catLabel: "明星組合", cats: ["set"], bundle: true, sort: 220,
    tags: ["潔膚油＋修護凝膠", "送前導穩膚水 30ml"], badge: "送前導穩膚水 30ml", gift: "前導穩膚水 30ml", original: 3140,
    slides: [{ src: IMG("set-oily") }, { src: IMG("oil") }, { src: IMG("gel") }, { src: IMG("toner-trial"), small: true }],
    variants: [{ key: "set-oily", spec: "潔膚油＋修護凝膠", price: 2760, points: 0, img: IMG("set-oily"), slide: 0, parts: [["oil", 0], ["gel", 0], ["toner", 1]] }],
  },
  "set-sens": {
    name: "敏弱肌系列", catLabel: "明星組合", cats: ["set"], bundle: true, sort: 230,
    tags: ["前導穩膚水＋修護凝膠", "送潔膚露 50ml"], badge: "送潔膚露 50ml", gift: "潔膚露 50ml", original: 3040,
    slides: [{ src: IMG("set-sens") }, { src: IMG("toner") }, { src: IMG("gel") }, { src: IMG("wash-trial"), small: true }],
    variants: [{ key: "set-sens", spec: "穩膚水＋修護凝膠", price: 2760, points: 0, img: IMG("set-sens"), slide: 0, parts: [["toner", 0], ["gel", 0], ["wash", 1]] }],
  },
  "set-polish": {
    name: "身體拋光組合", catLabel: "明星組合", cats: ["set"], bundle: true, sort: 240,
    tags: ["亮白油＋香氛美白乳液", "送潔膚油小瓶"], badge: "送潔膚油小瓶", gift: "潔膚油小瓶 30ml", original: 3140,
    slides: [{ src: IMG("set-polish") }, { src: IMG("set-polish-musk") }, { src: IMG("brightoil") }, { src: IMG("oil-trial"), small: true }],
    variants: [
      { key: "set-polish-lotus", spec: "水蓮花・清爽", price: 2760, points: 0, img: IMG("set-polish"), slide: 0, parts: [["brightoil", 0], ["lotion", 0], ["oil", 1]] },
      { key: "set-polish-musk", spec: "白麝香・滋潤", price: 2760, points: 0, img: IMG("set-polish-musk"), slide: 1, parts: [["brightoil", 0], ["lotion", 1], ["oil", 1]] },
    ],
  },
};

// 組合的 parts：[單品 slug, 規格 index, 數量(預設 1)]，賣出組合時改扣這些單品的庫存（含贈送的試用瓶）。
// 後台「前台編輯」第一次載入時會把這些預設寫進組合商品的 store.components，之後以後台設定為準。

// 每個商品頁「搭配一起用」：[slug, 規格 index, 說明]
export const PAIRS = {
  lotion: [["brightoil", 0, "加幾滴亮白油一起擦，身體更亮、更滋潤（也可以直接買身體拋光組合）"], ["oil", 0, "洗澡時用潔膚油按摩，洗完再擦乳液，摸起來更滑"]],
  brightoil: [["lotion", 1, "想要滋潤一點選白麝香，和亮白油一起擦，擦完不黏膩"], ["lotion", 0, "想要清爽一點選水蓮花，和亮白油一起擦，擦完不黏膩"], ["milk", 0, "身體很乾、會脫屑時，混無香滋潤乳一起擦"]],
  milk: [["brightoil", 0, "混 1–2 滴亮白油，乾的地方更滋潤"], ["gel", 0, "先擦修護凝膠再接滋潤乳，保濕更持久"]],
  "c-powder": [["toner", 0, "先上前導穩膚水打底，再擦 C粉"]],
  toner: [["sunscreen", 0, "穩膚水打底再擦防曬，更服貼，5 分鐘就能出門（5 分鐘出門系列）"], ["serum", 0, "穩膚水之後接精華液，緊緻撫紋（25+ 進階保養組合）"]],
  serum: [["toner", 0, "先上前導穩膚水打底，精華液更好推（25+ 進階保養組合）"]],
  sunscreen: [["toner", 0, "擦防曬前先上穩膚水，更服貼（5 分鐘出門系列）"]],
  "set-5min": [["serum", 0, "晚上再加一瓶精華液，緊緻撫紋"]],
  "set-25": [["sunscreen", 0, "早上最後一步擦水光防曬，保養更完整"]],
  "set-oily": [["sunscreen", 0, "早上最後一步擦水光防曬，清爽不厚重"]],
  "set-sens": [["milk", 0, "肌膚比較乾、需要更多保濕時，再加一瓶無香滋潤乳"]],
  "set-polish": [["milk", 0, "身體特別乾、會脫屑時，加一瓶無香滋潤乳"]],
  wash: [["gel", 0, "溫和清潔後擦修護凝膠，讓肌膚狀態穩定（敏弱肌系列）"], ["milk", 0, "洗完接無香滋潤乳，把水分留住"]],
  oil: [["gel", 0, "潔膚油清潔、修護凝膠保濕，在意顆粒感就這樣用（油肌系列）"], ["lotion", 0, "只想保養身體：洗澡用潔膚油，洗完擦香氛美白乳液"]],
  gel: [["wash", 0, "搭配溫和的潔膚露清潔，肌膚狀態更穩定（敏弱肌系列）"], ["milk", 0, "凝膠之後接無香滋潤乳，保濕更持久"]],
};

// 購物車沒有搭配建議時的預設推薦
export const UPSELL_DEFAULT = [["sunscreen", 0, "每天出門最後一步，怕油膩的人最愛"], ["toner", 0, "熱銷 No.1，所有膚質的第一步"], ["gel", 0, "77 最推薦，0–99 歲都能用"]];

export const STARS = [
  { slug: "set-5min", rank: "明星組合・早上趕時間", why: "前導穩膚水＋水光防曬，送 C粉 試用瓶" },
  { slug: "set-25", rank: "25+ 進階", why: "前導穩膚水＋精華液，送 C粉 試用瓶" },
  { slug: "set-oily", rank: "油肌・顆粒感", why: "潔膚油＋修護凝膠，送前導穩膚水 30ml" },
  { slug: "set-sens", rank: "敏弱肌", why: "前導穩膚水＋修護凝膠，送潔膚露 50ml" },
  { slug: "set-polish", rank: "身體保養", why: "亮白油＋香氛美白乳液，送潔膚油小瓶" },
];

// 贈品點數：每 1 瓶正裝 = 1 點（組合與試用瓶不算）。slug/v 指向可扣庫存的商品規格；沒有對應商品的贈品只記錄名稱。
export const GIFTS = [
  { id: "g-lotus", points: 1, name: "香氛美白乳液 水蓮花", size: "20ml", img: IMG("lotion-20"), slug: "lotion", v: 2 },
  { id: "g-musk", points: 1, name: "香氛美白乳液 白麝香", size: "20ml", img: IMG("lotion-20"), slug: "lotion", v: 3 },
  { id: "g-bo", points: 2, name: "亮白油", size: "小瓶 15ml", img: IMG("brightoil-trial"), slug: "brightoil", v: 1 },
  { id: "g-oil", points: 2, name: "毛孔淨化潔膚油", size: "小瓶 30ml", img: IMG("oil-trial"), slug: "oil", v: 1 },
  { id: "g-cp", points: 2, name: "超激光白皙C粉", size: "試用瓶 2g", img: IMG("c-powder-trial"), slug: "c-powder", v: 1 },
  { id: "g-tn", points: 2, name: "前導穩膚水", size: "小瓶 30ml", img: IMG("toner-trial"), slug: "toner", v: 1 },
  { id: "g-wash", points: 2, name: "氨基酸溫和洗（潔膚露）", size: "試用條 50ml", img: IMG("wash-trial"), slug: "wash", v: 1 },
  { id: "g-milk", points: 2, name: "無香滋潤乳", size: "試用條 50ml", img: IMG("milk-trial"), slug: "milk", v: 1 },
  { id: "g-gel", points: 2, name: "修護凝膠", size: "試用 5ml", img: IMG("gel-trial"), slug: "gel", v: 2 },
  { id: "g-eye", points: 3, name: "極緻修護眼唇精萃", size: "", img: IMG("eye-lip") },
  { id: "g-sr", points: 4, name: "水光緊緻精華液", size: "小瓶 10ml", img: IMG("serum-trial"), slug: "serum", v: 1 },
];

export const REVIEWS = [
  { name: "LINE 客人", prod: "lotion", text: "我是洗完澡就馬上擦乳液的人，目前一個月用下來很棒！" },
  { name: "LINE 客人", prod: "brightoil", text: "早上用洗臉巾擦完臉，我也是滴一兩滴擦臉，很方便。雖然是油又保濕，但真的很快吸收、不黏膩。" },
  { name: "IG 客人", prod: "set-polish", text: "這兩天使用非常喜歡😍 味道很柔和，乳液和油也都非常好吸收～" },
  { name: "LINE 客人", prod: "set-polish", text: "乳液和油我也很喜歡，皮膚摸起來變很滑嫩，味道還很舒服。" },
  { name: "LINE 客人", prod: "sunscreen", text: "我今天有用防曬了～很好推開欸！有大罐的嗎～" },
  { name: "IG 客人", text: "家人們，誰懂這一櫃的含金量😍 昨天整理櫃子，好開心啊！" },
];
export const REVIEW_PHOTOS = ["rv-cabinet", "rv-p1", "rv-p2", "rv-p3", "rv-p4", "rv-p5"].map(IMG);

export const SETTINGS = {
  lineId: "@517qsogs",
  free711: 1380,
  freeHome: 2000,
  fee711: 60,
  enableHome: false,
  giftsEnabled: true,
  pointPrice: 1380,
};

// 常見問題預設內容（答案可含簡單 HTML 連結）。後台「前台內容 → 常見問題」可整份覆寫。
export const FAQ = [
 {
  "group": "產品怎麼選、怎麼用",
  "q": "我是 ○○ 肌，要買哪一組？",
  "a": "・<b>油肌、臉上有顆粒感</b>：<a href=\"#set-oily\">油肌系列</a><br>・<b>肌膚敏感、容易泛紅緊繃</b>：<a href=\"#set-sens\">敏弱肌系列</a><br>・<b>乾肌、開始在意細紋</b>：<a href=\"#set-25\">25+ 進階保養組合</a>，再加一瓶 <a href=\"#milk\">無香滋潤乳</a><br>・<b>還不確定、想先簡單開始</b>：<a href=\"#set-5min\">5 分鐘出門系列</a><br>也可以先做 <a href=\"#quiz\">肌膚小測驗</a>，或直接 LINE 問 77。"
 },
 {
  "group": "產品怎麼選、怎麼用",
  "q": "擦多久會有感覺？",
  "a": "擦完當下就能感覺到保濕、好推。肌膚大約每 28 天更新一次，每個人的速度不一樣，保養是慢慢累積的，建議至少持續使用一個周期以上，再看看肌膚的變化。"
 },
 {
  "group": "產品怎麼選、怎麼用",
  "q": "C粉 會刺激嗎？早上可以擦嗎？",
  "a": "C粉 用的是穩定型維他命C（維他命C磷酸鎂鹽），質地溫和、不會光敏感，早上晚上都能擦，不用擔心白天擦了反黑。白天保養最後記得擦防曬。"
 },
 {
  "group": "產品怎麼選、怎麼用",
  "q": "防曬要卸嗎？",
  "a": "水光防曬用一般洗面乳就能洗乾淨，不用另外卸。毛孔淨化潔膚油可以洗掉有潤色的防曬；如果有化妝，或用了含蠟的彩妝品，還是要先用卸妝產品。"
 },
 {
  "group": "產品怎麼選、怎麼用",
  "q": "熱蠟除毛後可以擦什麼？",
  "a": "除毛後先擦 <a href=\"#milk\">無香滋潤乳</a>，等 3 天左右肌膚狀態穩定，再換 <a href=\"#lotion\">香氛美白乳液</a>。想加強保濕，可以混幾滴 <a href=\"#brightoil\">亮白油</a>；腋下、私密處等部位想看起來更透亮，可以再加 <a href=\"#c-powder\">C粉</a>。"
 },
 {
  "group": "產品怎麼選、怎麼用",
  "q": "敏感肌、孕婦、男生可以用嗎？",
  "a": "都可以。黑瓶無香系列（氨基酸溫和洗、修護凝膠、無香滋潤乳）0–99 歲都能用，寶寶也可以；77 的產品孕婦都能使用，男生女生都適用。第一次使用，建議先擦在手腕內側試試看；懷孕期間如果擔心，可以先問問你的醫師。"
 },
 {
  "group": "產品怎麼選、怎麼用",
  "q": "可以和其他牌子的保養品一起用嗎？",
  "a": "可以。只有一個小提醒：水光緊緻精華液含藍銅胜肽，建議不要和果酸、水楊酸等酸類，或高濃度左旋C、A醇產品同時疊擦，可以分早晚使用。77 的 C粉 是穩定型維他命C，可以一起用。"
 },
 {
  "group": "產品怎麼選、怎麼用",
  "q": "一瓶可以用多久？保存期限呢？",
  "a": "每個人的用量差很多，要看擦的範圍和次數。以 77 自己為例：香氛美白乳液 500ml 擦手、腳和身體，加亮白油一起用，大約可以用 2–3 個月。<br>未開封保存期限三年，詳細日期請看瓶身；開封後請蓋緊、放在陰涼處，並盡早用完。水光防曬是韓國進口，其他產品都在台灣 GMP 認證工廠製造。"
 },
 {
  "group": "訂購、出貨與贈品",
  "q": "怎麼下單、怎麼付款？",
  "a": "在網站把商品加入購物車、選好贈品，登入會員後填好資料按「送出訂單」就完成了。77 收到後會在 LINE 或 Email 回覆匯款帳號，目前提供銀行匯款；匯款後請回傳帳號末五碼，方便對帳出貨。想要專人服務，也可以直接 <a href=\"https://line.me/R/ti/p/%40517qsogs\" target=\"_blank\" rel=\"noopener\">LINE 聯絡 77</a>。商品寄出前都可以修改或取消訂單。"
 },
 {
  "group": "訂購、出貨與贈品",
  "q": "多久出貨？運費怎麼算？",
  "a": "大部分商品都有現貨，確認收到款項後 3 個工作天內出貨，下午兩點前完成匯款通常當天就能寄出。<br>7-ELEVEN 店到店：滿 NT$1,380 免運，未滿運費 NT$60。<br>宅配：滿 NT$2,000 免運，未滿依實際運費計算，77 會在 LINE 跟你確認。"
 },
 {
  "group": "訂購、出貨與贈品",
  "q": "贈品怎麼送？",
  "a": "買越多送越多：每買 1 瓶正裝累積 1 點，在購物車就能自己選贈品，點數可以自由搭配。1 點可以換一瓶 20ml 香氛美白乳液；2 點可以選一樣小樣；3 點可以選眼唇精萃；4 點可以選水光緊緻精華液 10ml。試用瓶不列入計算。 組合已經是優惠價、也附了贈品，所以不另外累積點數。沒選贈品的話，77 會依你的點數幫你隨機搭配。"
 },
 {
  "group": "售後服務",
  "q": "收到有問題，或想退貨怎麼辦？",
  "a": "收到後 7 天內拍照傳 LINE 給 77，會幫你處理；開封使用後才發現問題，也歡迎隨時問 77。<br>依台灣《消費者保護法》，網路購物享有 7 天猶豫期：從收到商品的隔天起算 7 天內，不需要說明理由就能辦理退貨。退回的商品請連同贈品一起寄回；如果商品已經拆封使用，退款時會依使用狀況扣除減少的價值。"
 }
];
