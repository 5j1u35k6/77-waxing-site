// 77select 共用計價：前台購物車與後台接單共用，確保兩邊算出的金額、促銷與贈品點數一致。

export const int = (value) => Math.max(0, Math.round(Number(value) || 0));
export const PROMOTION_TYPES = ["bundle_price", "any_qty_bundle", "percent_off", "amount_off", "gift"];
export const DEFAULT_POINT_PRICE = 1380;

export function normalizeVariants(product = {}) {
  if (Array.isArray(product.variants) && product.variants.length) {
    return product.variants.map((variant, index) => ({
      id: String(variant.id || `variant-${index + 1}`),
      name: String(variant.name || variant.label || `規格 ${index + 1}`),
      capacity: String(variant.capacity || variant.size || ""),
      priceTWD: int(variant.priceTWD ?? variant.priceTW ?? variant.price ?? product.price ?? 0),
      priceHKD: int(variant.priceHKD ?? variant.priceHK ?? product.priceHKD ?? 0),
      stock: int(variant.stock ?? product.stock ?? 0),
      bulkMinQty: int(variant.bulkMinQty ?? variant.quantityDiscountMin ?? 0),
      bulkPriceTWD: int(variant.bulkPriceTWD ?? variant.quantityDiscountTWD ?? 0),
      bulkPriceHKD: int(variant.bulkPriceHKD ?? variant.quantityDiscountHKD ?? 0),
    }));
  }
  return [{ id: "default", name: "一般規格", capacity: "", priceTWD: int(product.price || 0), priceHKD: int(product.priceHKD || product.price || 0), stock: int(product.stock || 0), bulkMinQty: 0, bulkPriceTWD: 0, bulkPriceHKD: 0 }];
}

// 台灣前台只用 TWD；多件優惠（例如試用瓶 2 件以上）沿用後台規格設定。
export function unitPriceTWD(variant, qty = 1) {
  const base = int(variant.priceTWD);
  const bulk = int(variant.bulkPriceTWD);
  if (int(variant.bulkMinQty) >= 2 && bulk > 0 && bulk <= base && int(qty) >= int(variant.bulkMinQty)) return bulk;
  return base;
}

// 每個規格可以累積幾點贈品點數：
// 後台「前台內容」設定的 store.giftPoints[規格 id] 優先；
// 組合商品＝裡面每個單品的點數加總（例如含 2 瓶正裝＋1 個試用瓶 → 2 點），需要 productOf(productId) 查單品；
// 組合還沒設定內容時依組合價格換算；其他依價格換算（NT$1,380 = 1 點，試用瓶為 0）。
export function variantGiftPoints(product = {}, variant = {}, pointPrice = DEFAULT_POINT_PRICE, productOf = null) {
  const custom = product.store?.giftPoints?.[variant.id];
  if (custom !== undefined && custom !== null && custom !== "") return int(custom);
  const byPrice = Math.round(int(variant.priceTWD) / Math.max(1, int(pointPrice) || DEFAULT_POINT_PRICE));
  if (!product.store?.bundle) return byPrice;
  const parts = bundleParts(product, variant.id).filter((row) => !(row.productId === product.id && row.variantId === variant.id));
  if (!parts.length || typeof productOf !== "function") return byPrice;
  return parts.reduce((sum, row) => {
    const part = productOf(row.productId);
    if (!part || part.store?.bundle) return sum;
    const partVariant = normalizeVariants(part).find((x) => x.id === row.variantId);
    return partVariant ? sum + variantGiftPoints(part, partVariant, pointPrice) * row.qty : sum;
  }, 0);
}

// 組合商品：store.components[規格 id] = [{ productId, variantId, qty }]。
// 賣出 1 組就扣每個單品 qty 件（含贈送的試用瓶）；組合本身的庫存欄位不再使用。
export function bundleParts(product = {}, variantId = "") {
  const rows = product?.store?.components?.[variantId];
  return (Array.isArray(rows) ? rows : [])
    .map((row) => ({ productId: String(row?.productId || ""), variantId: String(row?.variantId || "default"), qty: Math.max(1, int(row?.qty || 1)) }))
    .filter((row) => row.productId);
}

// 組合還能賣幾組＝每個單品「庫存 ÷ 每組用量」取最小值。stockOf(productId, variantId) 回傳單品庫存。
export function partsStock(parts, stockOf) {
  if (!parts?.length) return null;
  return Math.min(...parts.map((row) => Math.floor(int(stockOf(row.productId, row.variantId)) / Math.max(1, int(row.qty)))));
}

export function normalizePromotions(settings = {}) {
  const source = Array.isArray(settings.promotions) ? settings.promotions : [];
  return source.map((promo, index) => {
    const promotionType = PROMOTION_TYPES.includes(promo?.promotionType) ? promo.promotionType : "bundle_price";
    const groups = (Array.isArray(promo?.groups) ? promo.groups : []).map((group) => ({
      minQty: Math.max(1, int(group?.minQty || 1)),
      items: (Array.isArray(group?.items) ? group.items : [])
        .map((item) => ({ productId: String(item?.productId || ""), variantId: String(item?.variantId || "default") }))
        .filter((item) => item.productId),
    }));
    return {
      id: String(promo?.id || `promo-${index + 1}`),
      title: String(promo?.title || "促銷優惠"),
      active: promo?.active !== false,
      promotionType,
      groups,
      discount: promo?.discount || {},
      gift: promo?.gift || null,
    };
  }).filter((promo) => {
    if (!promo.active) return false;
    if (promo.promotionType === "any_qty_bundle") return promo.groups[0]?.items?.length && int(promo.groups[0].minQty) >= 2;
    return promo.groups.length >= 2 && promo.groups.slice(0, 2).every((group) => group.items.length);
  });
}

const matches = (row, group) => group.items.some((item) => item.productId === row.productId && item.variantId === String(row.variantId || "default"));

function pick(group, available) {
  let best = null;
  for (const entry of available) {
    if (entry.remaining <= 0 || !matches(entry.row, group)) continue;
    if (!best || entry.unitPrice > best.unitPrice) best = entry;
  }
  return best;
}

function runPromotion(promo, available) {
  const any = promo.promotionType === "any_qty_bundle";
  let setCount = 0, regularTotal = 0, discountTotal = 0;
  while (true) {
    const picked = [];
    let complete = true;
    for (const group of (any ? promo.groups.slice(0, 1) : promo.groups.slice(0, 2))) {
      const need = any ? Math.max(2, int(group.minQty || 2)) : Math.max(1, int(group.minQty || 1));
      for (let i = 0; i < need; i += 1) {
        const entry = pick(group, available);
        if (!entry) { complete = false; break; }
        entry.remaining -= 1;
        picked.push(entry);
      }
      if (!complete) break;
    }
    const regular = picked.reduce((sum, entry) => sum + entry.unitPrice, 0);
    let discount = 0;
    if (any || promo.promotionType === "bundle_price") {
      const price = int(promo.discount?.bundlePriceTWD);
      discount = price > 0 ? Math.max(0, regular - price) : 0;
    } else if (promo.promotionType === "percent_off") {
      discount = Math.round(regular * Math.min(99, Math.max(1, int(promo.discount?.percentOff))) / 100);
    } else if (promo.promotionType === "amount_off") {
      discount = Math.min(regular, int(promo.discount?.amountTWD));
    }
    if (!complete || (promo.promotionType !== "gift" && discount <= 0)) {
      picked.forEach((entry) => { entry.remaining += 1; });
      break;
    }
    setCount += 1;
    regularTotal += regular;
    discountTotal += discount;
  }
  return { setCount, regularTotal, discountTotal };
}

// rows: [{ productId, variantId, unitPrice, qty }]
export function promotionPricing(rows, settings = {}) {
  const subtotal = rows.reduce((sum, row) => sum + int(row.unitPrice) * int(row.qty), 0);
  const available = rows.map((row) => ({ row, remaining: int(row.qty), unitPrice: int(row.unitPrice) })).filter((entry) => entry.remaining > 0);
  const adjustments = [];
  const gifts = [];
  for (const promo of normalizePromotions(settings)) {
    const result = runPromotion(promo, available);
    if (result.discountTotal > 0) adjustments.push({ id: promo.id, title: promo.title, type: promo.promotionType, setCount: result.setCount, amount: result.discountTotal, regularTotal: result.regularTotal });
    if (promo.promotionType === "gift" && promo.gift?.productId && result.setCount > 0) {
      gifts.push({
        promotionId: promo.id,
        promotionTitle: promo.title,
        productId: String(promo.gift.productId),
        variantId: String(promo.gift.variantId || "default"),
        name: String(promo.gift.productName || "贈品"),
        variantName: String(promo.gift.variantName || ""),
        capacity: String(promo.gift.capacity || ""),
        quantity: Math.max(1, int(promo.gift.quantity || 1)) * result.setCount,
      });
    }
  }
  const discountTotal = Math.min(subtotal, adjustments.reduce((sum, row) => sum + row.amount, 0));
  return { subtotal, discountTotal, total: subtotal - discountTotal, adjustments, gifts };
}

// 贈品點數檢查（後台接單用）：items 為訂單內容，productMap 為 productId → 商品資料。
// promoApplied：套用了折扣活動的訂單不另外累積贈品點數。
export function giftPointCheck(items = [], productMap = new Map(), pointPrice = DEFAULT_POINT_PRICE, promoApplied = false) {
  let earned = 0;
  let used = 0;
  for (const item of items) {
    if (item.isGift) {
      if (item.giftSource === "points") used += int(item.giftPoints) * Math.max(1, int(item.quantity));
      continue;
    }
    if (promoApplied) continue;
    const product = productMap.get(String(item.productId || ""));
    if (!product) continue;
    const variant = normalizeVariants(product).find((row) => row.id === item.variantId) || normalizeVariants(product)[0];
    earned += variantGiftPoints(product, variant, pointPrice || DEFAULT_POINT_PRICE, (id) => productMap.get(String(id))) * Math.max(1, int(item.quantity));
  }
  return { earned, used, ok: used <= earned };
}
