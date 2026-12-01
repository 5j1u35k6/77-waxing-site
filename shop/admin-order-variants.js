import { operationErrorText } from "../assets/interface-copy.js?v=20261026-audit1";
import { getApps } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { addDoc, collection, doc, getDoc, getFirestore, runTransaction, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";

import { bundleParts, giftPointCheck } from "./store/pricing.js?v=20261201-bundle1";

const ADMIN_APP_NAME = "77waxing-shop-admin";
const DEFAULT_EMAIL_URL = "https://script.google.com/macros/s/AKfycbx6iC26KXbHWYte5XhLGNRMmG16Yydx2vPHDxYpmp4rmWn3plk__6Qwwr7Y09hLptTW/exec";
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const int = (value) => Math.max(0, Math.round(Number(value) || 0));
const $ = (selector, root = document) => root.querySelector(selector);

async function waitForAdminApp() {
  for (let i = 0; i < 160; i += 1) {
    const app = getApps().find((candidate) => candidate.name === ADMIN_APP_NAME);
    if (app) return app;
    await sleep(50);
  }
  throw new Error("77select admin Firebase app did not initialize in time.");
}

function flash(message, type = "ok") {
  if (type === "error") message = operationErrorText(message, "目前無法儲存變更，請確認管理員登入狀態與網路後再試。");
  const el = $("#admin-message");
  if (!el) return;
  el.textContent = message;
  el.style.color = type === "error" ? "#a64b43" : "#55745b";
  clearTimeout(flash.timer);
  flash.timer = setTimeout(() => { el.textContent = ""; }, 4200);
}

function normalizeVariants(product = {}) {
  if (Array.isArray(product.variants) && product.variants.length) {
    return product.variants.map((variant, index) => ({
      ...variant,
      id: String(variant.id || `variant-${index + 1}`),
      name: String(variant.name || variant.label || `規格 ${index + 1}`),
      capacity: String(variant.capacity || variant.size || ""),
      priceTWD: int(variant.priceTWD ?? variant.priceTW ?? variant.price ?? product.price ?? 0),
      priceHKD: int(variant.priceHKD ?? variant.priceHK ?? product.priceHKD ?? 0),
      stock: int(variant.stock ?? 0),
      bulkMinQty: int(variant.bulkMinQty ?? variant.quantityDiscountMin ?? 0),
      bulkPriceTWD: int(variant.bulkPriceTWD ?? variant.quantityDiscountTWD ?? 0),
      bulkPriceHKD: int(variant.bulkPriceHKD ?? variant.quantityDiscountHKD ?? 0),
    }));
  }
  return [];
}

// 交易裡一次讀進來的商品：{ ref, data, variants, legacyStock }。
async function loadProducts(tx, db, productMap, ids, { required = true } = {}) {
  const fresh = [...new Set(ids.filter((id) => id && !productMap.has(id)))];
  const snapshots = await Promise.all(fresh.map((productId) => tx.get(doc(db, "shopProducts", productId))));
  fresh.forEach((productId, index) => {
    const snap = snapshots[index];
    if (!snap.exists()) { if (required) throw new Error(`商品 ${productId} 不存在。`); return; }
    const data = snap.data();
    productMap.set(productId, { ref: doc(db, "shopProducts", productId), data, variants: normalizeVariants(data), legacyStock: int(data.stock) });
  });
}

// 扣（或加回）某個單品規格的庫存；delta 為負數表示扣庫存。
function adjustStock(productMap, productId, variantId, delta, { strict = true, label = "" } = {}) {
  const entry = productMap.get(String(productId || ""));
  if (!entry) { if (strict) throw new Error(`商品「${label || productId}」不存在。`); return; }
  const name = entry.data.name || label || "商品";
  const variant = variantId && entry.variants.length ? entry.variants.find((row) => row.id === variantId) : null;
  if (variantId && entry.variants.length && !variant) { if (strict) throw new Error(`商品「${name}」的指定規格已不存在。`); return; }
  if (variant) {
    if (strict && variant.stock + delta < 0) throw new Error(`「${name}｜${variant.name}${variant.capacity ? ` ${variant.capacity}` : ""}」庫存不足，目前 ${variant.stock} 件${label ? `（${label}）` : ""}。`);
    variant.stock = Math.max(0, variant.stock + delta);
  } else {
    if (strict && entry.legacyStock + delta < 0) throw new Error(`商品「${name}」庫存不足，目前 ${entry.legacyStock} 件${label ? `（${label}）` : ""}。`);
    entry.legacyStock = Math.max(0, entry.legacyStock + delta);
  }
}

function writeStock(tx, productMap) {
  for (const entry of productMap.values()) {
    if (entry.variants.length) {
      const stock = entry.variants.reduce((sum, variant) => sum + int(variant.stock), 0);
      tx.update(entry.ref, { variants: entry.variants, stock, updatedAt: serverTimestamp() });
    } else {
      tx.update(entry.ref, { stock: entry.legacyStock, updatedAt: serverTimestamp() });
    }
  }
}

function basePrice(variant, item, product) {
  if (!variant) return int(item.region === "HK" ? (product.priceHKD ?? product.price ?? 0) : (product.price ?? 0));
  return item.region === "HK" ? int(variant.priceHKD) : int(variant.priceTWD);
}

function itemPrice(variant, item, product, quantity) {
  const regular = basePrice(variant, item, product);
  if (!variant) return regular;
  const threshold = int(variant.bulkMinQty);
  const bulk = item.region === "HK" ? int(variant.bulkPriceHKD) : int(variant.bulkPriceTWD);
  if (threshold >= 2 && int(quantity) >= threshold && bulk > 0 && bulk <= regular) return bulk;
  return regular;
}

function productImage(product, variantId = "") {
  const media = Array.isArray(product.media) ? product.media
    .map((row, index) => ({
      url: String(row?.url || row?.dataUrl || row?.imageUrl || ""),
      variantId: String(row?.variantId || ""),
      sortOrder: Number.isFinite(Number(row?.sortOrder)) ? Number(row.sortOrder) : index,
    }))
    .filter((row) => row.url)
    .sort((a, b) => a.sortOrder - b.sortOrder) : [];
  if (media.length) {
    const shared = media.filter((row) => !row.variantId);
    const specific = media.filter((row) => row.variantId === variantId);
    return [...shared, ...specific][0]?.url || media[0].url;
  }
  return product.imageUrl || "";
}

function checkedPromotionTotal(order, finalItems, shopSettings) {
  const original = Array.isArray(order.items) ? order.items : [];
  const summary = original[0]?.promotionSummary;
  const invalid = () => { throw new Error("此訂單的商品價格或促銷內容已變更，請先與客人確認後再接單。"); };
  if (!summary || !Array.isArray(summary.adjustments) || !Array.isArray(summary.gifts)) return invalid();
  if (finalItems.some((item, index) => Number(original[index]?.unitPrice) !== item.unitPrice)) return invalid();
  const regularItems = finalItems.filter(item => !item.isGift);
  if (!regularItems.length) return invalid();
  const subtotal = regularItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const available = regularItems.map(item => ({ item, remaining: item.quantity }));
  const expectedAdjustments = [];
  const expectedGifts = [];
  const code = regularItems[0].region;
  if (finalItems.some(item => item.region !== code)) return invalid();
  const amount = (promo, tw, hk) => int(promo.discount?.[code === "HK" ? hk : tw]);
  const promotions = Array.isArray(shopSettings?.promotions) ? shopSettings.promotions : [];
  for (const [index, promo] of promotions.entries()) {
    if (!promo || promo.active === false) continue;
    const type = promo.promotionType;
    const groups = Array.isArray(promo.groups) ? promo.groups : [];
    const any = type === "any_qty_bundle";
    if (any ? !groups[0]?.items?.length || int(groups[0].minQty) < 2 : groups.length < 2 || groups.slice(0, 2).some(group => !group?.items?.length)) continue;
    if (!["any_qty_bundle", "bundle_price", "percent_off", "amount_off", "gift"].includes(type)) continue;
    let setCount = 0, regularTotal = 0, discountTotal = 0;
    while (true) {
      const picked = [];
      let complete = true;
      for (const group of (any ? groups.slice(0, 1) : groups.slice(0, 2))) {
        for (let count = 0; count < Math.max(any ? 2 : 1, int(group.minQty || 1)); count += 1) {
          const eligible = available.filter(entry => entry.remaining > 0 && group.items.some(item =>
            String(item.productId || "") === entry.item.productId && String(item.variantId || "default") === String(entry.item.variantId || "default")));
          const best = eligible.reduce((best, entry) => !best || entry.item.unitPrice > best.item.unitPrice ? entry : best, null);
          if (!best) { complete = false; break; }
          best.remaining -= 1;
          picked.push(best);
        }
        if (!complete) break;
      }
      const regular = picked.reduce((sum, entry) => sum + entry.item.unitPrice, 0);
      let discount = 0;
      if (any || type === "bundle_price") {
        const price = amount(promo, "bundlePriceTWD", "bundlePriceHKD");
        discount = price > 0 ? Math.max(0, regular - price) : 0;
      } else if (type === "percent_off") {
        discount = Math.round(regular * Math.min(99, Math.max(1, int(promo.discount?.percentOff))) / 100);
      } else if (type === "amount_off") discount = Math.min(regular, amount(promo, "amountTWD", "amountHKD"));
      if (!complete || (type !== "gift" && discount <= 0)) {
        picked.forEach(entry => { entry.remaining += 1; });
        break;
      }
      setCount += 1;
      regularTotal += regular;
      discountTotal += discount;
    }
    const id = String(promo.id || `promo-${index + 1}`);
    if (discountTotal > 0) expectedAdjustments.push({ id, type, setCount, amount: discountTotal, regularTotal });
    if (type === "gift" && promo.gift && setCount > 0) expectedGifts.push({
      promotionId: id, productId: String(promo.gift.productId || ""),
      variantId: String(promo.gift.variantId || "default"), quantity: Math.max(1, int(promo.gift.quantity || 1)) * setCount,
    });
  }
  const adjustmentKey = rows => JSON.stringify(rows.map(row => [row.id, row.type, Number(row.setCount), Number(row.amount), Number(row.regularTotal)]));
  const giftKey = rows => JSON.stringify(rows.map(row => [row.promotionId, row.productId, String(row.variantId || "default"), Number(row.quantity)]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
  const discount = Math.min(subtotal, expectedAdjustments.reduce((sum, row) => sum + row.amount, 0));
  const giftItems = finalItems.filter(item => item.isGift && item.giftSource !== "points");
  if (adjustmentKey(summary.adjustments) !== adjustmentKey(expectedAdjustments)
      || giftKey(summary.gifts) !== giftKey(expectedGifts) || giftKey(giftItems) !== giftKey(expectedGifts)
      || Number(summary.subtotalBeforePromotions) !== subtotal || Number(summary.discountTotal) !== discount
      || Number(order.subtotal) !== subtotal - discount || Number(order.total) !== subtotal - discount + int(order.shippingFee)) return invalid();
  finalItems[0].promotionSummary = summary;
  return subtotal - discount;
}

async function audit(db, auth, action, targetId, detail = "") {
  const user = auth.currentUser;
  if (!user) return;
  await addDoc(collection(db, "shopAuditLogs"), {
    adminUid: user.uid,
    adminEmail: user.email || null,
    action,
    targetId,
    detail: String(detail || "").slice(0, 1000),
    createdAt: serverTimestamp(),
  }).catch(console.warn);
}

async function dispatchShopEmail(db, auth, orderId) {
  try {
    const user = auth.currentUser;
    if (!user) return;
    const [settingsSnap,idToken] = await Promise.all([getDoc(doc(db, "shopSettings", "public")).catch(() => null),user.getIdToken()]);
    const url = String(settingsSnap?.data?.()?.appsScriptEmailUrl || DEFAULT_EMAIL_URL).trim() || DEFAULT_EMAIL_URL;
    await fetch(url, {
      method: "POST",
      mode: "no-cors",
      cache: "no-store",
      keepalive: true,
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ kind: "shop_order", orderId, idToken }),
    }).catch(() => {});
  } catch (error) {
    console.warn("77select order email dispatch failed", error);
  }
}

async function confirmVariantOrder(db, orderId) {
  const orderRef = doc(db, "shopOrders", orderId);
  await runTransaction(db, async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists()) throw new Error("找不到訂單。");
    const order = orderSnap.data();
    if (order.status !== "pending") throw new Error("只有待確認訂單可以確認。");
    const items = Array.isArray(order.items) ? order.items : [];
    if (!items.length) throw new Error("訂單沒有商品內容。");
    const hasPromotion = Boolean(items[0]?.promotionSummary || items.some(item => item.isGift && item.giftSource !== "points"));
    const hasPointGifts = items.some(item => item.isGift && item.giftSource === "points");
    const promotionSettings = hasPromotion || hasPointGifts ? await tx.get(doc(db, "shopSettings", "public")) : null;

    const productMap = new Map();
    await loadProducts(tx, db, productMap, items.map((item) => String(item.productId || "")));
    // 組合商品：再讀進組合裡的單品（例如 5 分鐘出門系列 → 前導穩膚水、水光防曬、C粉 試用瓶）。
    const partsOf = (item) => {
      const entry = productMap.get(String(item.productId || ""));
      if (!entry || item.isGift) return [];
      return bundleParts(entry.data, String(item.variantId || "default"))
        .filter((part) => !(part.productId === String(item.productId) && part.variantId === String(item.variantId || "default")));
    };
    await loadProducts(tx, db, productMap, items.flatMap((item) => partsOf(item).map((part) => part.productId)));

    let subtotal = 0;
    const finalItems = [];
    for (const item of items) {
      // 贈品點數換的贈品（例如眼唇精萃）可能沒有對應商品，只記錄名稱、不扣庫存。
      if (item.isGift && item.giftSource === "points" && !item.productId) {
        finalItems.push({
          productId: "", variantId: null, name: String(item.name || "贈品"), variantName: String(item.variantName || "贈品"), capacity: String(item.capacity || ""),
          region: item.region || "TW", currency: item.currency || "TWD", quantity: Math.max(1, int(item.quantity)), listUnitPrice: 0, unitPrice: 0,
          discountApplied: true, bulkMinQty: 0, imageUrl: "", isGift: true, giftSource: "points", giftPoints: int(item.giftPoints), giftId: String(item.giftId || ""),
        });
        continue;
      }
      const entry = productMap.get(String(item.productId || ""));
      if (!entry) throw new Error(`商品「${item.name || item.productId}」不存在。`);
      const product = entry.data;
      if (!product.active) throw new Error(`商品「${product.name}」目前已下架。`);
      const quantity = Math.max(1, int(item.quantity));

      let variant = null;
      if (item.variantId && entry.variants.length) variant = entry.variants.find((row) => row.id === item.variantId) || null;
      if (item.variantId && !variant && (entry.variants.length || item.variantId !== "default")) throw new Error(`商品「${product.name}」的指定規格已不存在。`);

      // 組合：不扣組合本身，改扣裡面每個單品（含贈送的試用瓶），並把扣了什麼記在訂單上，取消時照著加回。
      const parts = partsOf(item);
      const components = parts.map((part) => {
        const partEntry = productMap.get(part.productId);
        const partVariant = partEntry?.variants.find((row) => row.id === part.variantId);
        return {
          productId: part.productId, variantId: part.variantId, qty: part.qty,
          name: [partEntry?.data?.name, partVariant ? [partVariant.name, partVariant.capacity].filter(Boolean).join(" ") : ""].filter(Boolean).join("｜"),
        };
      });
      if (components.length) {
        for (const part of components) adjustStock(productMap, part.productId, part.variantId, -part.qty * quantity, { label: `${product.name} 組合內容` });
      } else if (variant) {
        if (variant.stock < quantity) throw new Error(`「${product.name}｜${variant.name}${variant.capacity ? ` ${variant.capacity}` : ""}」庫存不足，目前 ${variant.stock} 件。`);
        variant.stock -= quantity;
      } else {
        if (entry.legacyStock < quantity) throw new Error(`商品「${product.name}」庫存不足，目前 ${entry.legacyStock} 件。`);
        entry.legacyStock -= quantity;
      }

      const listUnitPrice = basePrice(variant, item, product);
      const unitPrice = item.isGift ? 0 : itemPrice(variant, item, product, quantity);
      subtotal += unitPrice * quantity;
      finalItems.push({
        productId: String(item.productId || ""),
        variantId: variant?.id || item.variantId || null,
        name: product.name || item.name || "商品",
        variantName: variant?.name || item.variantName || "",
        capacity: variant?.capacity || item.capacity || "",
        region: item.region || "TW",
        currency: item.currency || (item.region === "HK" ? "HKD" : "TWD"),
        quantity,
        listUnitPrice,
        unitPrice,
        discountApplied: unitPrice < listUnitPrice,
        bulkMinQty: variant?.bulkMinQty || 0,
        imageUrl: productImage(product, variant?.id || item.variantId || ""),
        ...(item.isGift ? { isGift: true, promotionId: item.promotionId || "", promotionTitle: item.promotionTitle || "" } : {}),
        ...(item.isGift && item.giftSource === "points" ? { giftSource: "points", giftPoints: int(item.giftPoints), giftId: String(item.giftId || "") } : {}),
        ...(item.bundleGift ? { bundleGift: String(item.bundleGift) } : {}),
        ...(components.length ? { components } : {}),
      });
    }

    if (hasPointGifts) {
      const shop = promotionSettings?.exists() ? promotionSettings.data() : {};
      const promoApplied = Boolean(items[0]?.promotionSummary?.adjustments?.length);
      const check = giftPointCheck(finalItems, new Map([...productMap].map(([id, entry]) => [id, entry.data])), shop.storefront?.pointPrice, promoApplied);
      if (!check.ok) throw new Error(`這筆訂單選的贈品共 ${check.used} 點，超過可用的 ${check.earned} 點，請先和客人確認贈品後再接單。`);
    }

    if (hasPromotion) subtotal = checkedPromotionTotal(order, finalItems, promotionSettings?.exists() ? promotionSettings.data() : {});

    writeStock(tx, productMap);

    const shippingFee = int(order.shippingFee);
    tx.update(orderRef, {
      items: finalItems,
      subtotal,
      total: subtotal + shippingFee,
      status: "confirmed",
      inventoryCommitted: true,
      cancellationReason: null,
      updatedAt: serverTimestamp(),
    });
  });
}

async function cancelVariantOrder(db, orderId, reason) {
  const cleanReason = String(reason || "").trim();
  if (!cleanReason) throw new Error("取消訂單時必須填寫原因。");
  const orderRef = doc(db, "shopOrders", orderId);
  await runTransaction(db, async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists()) throw new Error("找不到訂單。");
    const order = orderSnap.data();
    if (["completed", "cancelled"].includes(order.status)) throw new Error("此訂單目前不可取消。");
    const items = Array.isArray(order.items) ? order.items : [];

    if (order.inventoryCommitted) {
      // 接單時扣了組合裡的單品，就照訂單上記錄的組合內容加回單品；舊訂單（沒有記錄）照舊加回組合本身。
      const partsOf = (item) => (Array.isArray(item.components) ? item.components : []).filter((part) => part?.productId);
      const productMap = new Map();
      await loadProducts(tx, db, productMap, items.flatMap((item) => {
        const parts = partsOf(item);
        return parts.length ? parts.map((part) => String(part.productId)) : [String(item.productId || "")];
      }), { required: false });

      for (const item of items) {
        const quantity = Math.max(1, int(item.quantity));
        const parts = partsOf(item);
        if (parts.length) {
          for (const part of parts) adjustStock(productMap, String(part.productId), String(part.variantId || ""), Math.max(1, int(part.qty)) * quantity, { strict: false });
          continue;
        }
        const entry = productMap.get(String(item.productId || ""));
        if (!entry) continue;
        const variant = item.variantId && entry.variants.length ? entry.variants.find((row) => row.id === item.variantId) : null;
        if (variant) variant.stock += quantity;
        else entry.legacyStock += quantity;
      }

      writeStock(tx, productMap);
    }

    tx.update(orderRef, {
      status: "cancelled",
      inventoryCommitted: false,
      cancellationReason: cleanReason.slice(0, 500),
      updatedAt: serverTimestamp(),
    });
  });
}

function polishOrderUi() {
  const actionLabels = {
    confirm: "已接單",
    packing: "處理中",
    ready: "已準備完成・待取貨",
    cancel: "已取消",
  };
  document.querySelectorAll("[data-order][data-action]").forEach((button) => {
    if (button.disabled) return;
    const label = actionLabels[button.dataset.action];
    if (label && button.textContent.trim() !== label) button.textContent = label;
  });

  const statusLabels = {
    "待確認": "待接單",
    "已確認": "已接單",
    "備貨中": "處理中",
    "待自取": "已準備完成・待取貨",
  };
  document.querySelectorAll(".admin-table .status").forEach((status) => {
    const next = statusLabels[status.textContent.trim()];
    if (next) status.textContent = next;
  });
}

const app = await waitForAdminApp();
const auth = getAuth(app);
const db = getFirestore(app);

document.addEventListener("click", async (event) => {
  const button = event.target.closest?.("[data-order][data-action]");
  if (!button) return;
  const action = button.dataset.action;
  if (action !== "confirm" && action !== "cancel") return;

  event.preventDefault();
  event.stopImmediatePropagation();
  if (button.disabled) return;

  let cancellationReason = "";
  if (action === "cancel") {
    const input = window.prompt("請輸入取消原因（客人會在訂單頁看到，Email 通知也會使用這段文字）：", "");
    if (input === null) return;
    cancellationReason = input.trim();
    if (!cancellationReason) {
      flash("取消訂單時必須填寫原因。", "error");
      return;
    }
  }

  button.disabled = true;
  const original = button.textContent;
  button.textContent = action === "confirm" ? "接單中…" : "取消中…";

  try {
    if (action === "confirm") await confirmVariantOrder(db, button.dataset.order);
    else await cancelVariantOrder(db, button.dataset.order, cancellationReason);
    await Promise.all([
      audit(db, auth, `order_${action}_variants`, button.dataset.order, cancellationReason),
      dispatchShopEmail(db, auth, button.dataset.order),
    ]);
    flash(action === "confirm" ? "訂單已接單，規格庫存與數量優惠已重新核對。" : "訂單已取消，原因已儲存並同步給客人。 ");
  } catch (error) {
    console.error("77select variant order action failed", error);
    flash(error?.message || "更新訂單失敗。", "error");
  } finally {
    if (button.isConnected) {
      button.disabled = false;
      button.textContent = original;
      polishOrderUi();
    }
  }
}, true);

let polishScheduled = false;
const polishObserver = new MutationObserver(() => {
  if (polishScheduled) return;
  polishScheduled = true;
  requestAnimationFrame(() => {
    polishScheduled = false;
    polishOrderUi();
  });
});
polishObserver.observe(document.documentElement, { childList: true, subtree: true });
polishOrderUi();
