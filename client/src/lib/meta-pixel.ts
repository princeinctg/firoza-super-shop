// Meta Pixel (Customer website only) — King 2027-01-01.
// Pixel ID is public (it ships in page source), not a secret:
// NEXT_PUBLIC_META_PIXEL_ID overrides the default below; set it to
// "off" in the host dashboard to disable the pixel entirely.
// Existing consent rule preserved: no marketing consent = no pixel
// script, no events. Consent is the banner / checkout marketing tick
// stored under CONSENT_KEY.
export const META_PIXEL_CONSENT_KEY = "firoza-marketing-consent"; // "yes" | "no"
export const META_PIXEL_CONSENT_EVENT = "firoza-marketing-consent-change";

const DEFAULT_PIXEL_ID = "1170743159004870";
const ENV_PIXEL_ID = (process.env.NEXT_PUBLIC_META_PIXEL_ID || "").trim();

export const META_PIXEL_ID: string =
  /^(off|none|disabled|0)$/i.test(ENV_PIXEL_ID)
    ? ""
    : ENV_PIXEL_ID.replace(/[^\d]/g, "") || DEFAULT_PIXEL_ID;

declare global {
  interface Window { fbq?: any; _fbq?: any }
}

export function hasMetaPixelConsent(): boolean {
  try {
    return typeof window !== "undefined" &&
      localStorage.getItem(META_PIXEL_CONSENT_KEY) === "yes";
  } catch { return false; }
}

export function setMetaPixelConsent(granted: boolean) {
  try {
    localStorage.setItem(META_PIXEL_CONSENT_KEY, granted ? "yes" : "no");
  } catch {}
  try { window.dispatchEvent(new Event(META_PIXEL_CONSENT_EVENT)); } catch {}
}

let initializedFor = "";

// Loads fbevents.js into <head> and inits once. Safe on SSR, without
// consent, without a pixel ID, and on repeat calls.
export function loadMetaPixel(): boolean {
  if (typeof window === "undefined" || !META_PIXEL_ID || !hasMetaPixelConsent()) return false;
  try {
    if (!window.fbq) {
      const n: any = (window.fbq = function (...args: any[]) {
        if (n.callMethod) n.callMethod(...args); else n.queue.push(args);
      });
      if (!window._fbq) window._fbq = n;
      n.push = n; n.loaded = true; n.version = "2.0"; n.queue = [];
    }
    if (!document.querySelector('script[src*="connect.facebook.net"][src*="fbevents.js"]')) {
      const s = document.createElement("script");
      s.async = true;
      s.src = "https://connect.facebook.net/en_US/fbevents.js";
      document.head.appendChild(s);
    }
    if (initializedFor !== META_PIXEL_ID) {
      window.fbq("init", META_PIXEL_ID);
      initializedFor = META_PIXEL_ID;
    }
    return true;
  } catch { return false; }
}

// Queues one standard event. Returns false (fires nothing) on SSR,
// no pixel ID, or no marketing consent.
export function trackMeta(event: string, params?: Record<string, any>, eventID?: string): boolean {
  if (!loadMetaPixel() || typeof window === "undefined" || !window.fbq) return false;
  try {
    if (eventID) window.fbq("track", event, params || {}, { eventID });
    else window.fbq("track", event, params || {});
    return true;
  } catch { return false; }
}

const num = (v: any) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
};
const priceOf = (p: any) => num(p?.effectivePrice ?? p?.price);

// Standard commerce params for one product (ViewContent / AddToCart).
export function metaProductParams(p: any, quantity = 1): Record<string, any> {
  const qty = Math.max(1, Math.floor(Number(quantity)) || 1);
  const price = priceOf(p);
  const id = String(p?._id || p?.id || "");
  return {
    content_ids: id ? [id] : [],
    content_name: p?.name || undefined,
    content_type: "product",
    ...(p?.category?.name ? { content_category: p.category.name } : {}),
    contents: id ? [{ id, quantity: qty, item_price: price }] : [],
    num_items: qty,
    value: price * qty,
    currency: "BDT",
  };
}

// Standard commerce params for a cart / checkout item list.
export function metaCartParams(items: any[], value?: number): Record<string, any> {
  const list = (Array.isArray(items) ? items : []).filter(i => i && (i._id || i.id));
  const contents = list.map(i => ({
    id: String(i._id || i.id),
    quantity: Math.max(1, Math.floor(Number(i.quantity)) || 1),
    item_price: priceOf(i),
  }));
  return {
    content_ids: contents.map(c => c.id),
    content_type: "product",
    contents,
    num_items: contents.reduce((s, c) => s + c.quantity, 0),
    value: value !== undefined ? num(value)
      : contents.reduce((s, c) => s + c.item_price * c.quantity, 0),
    currency: "BDT",
  };
}

// Purchase: ONLY for a real, server-confirmed order. Deduped per order
// number (localStorage + Meta eventID), so a retry / re-render /
// idempotent replay of the same order never fires twice. An order
// without an order number or a real total fires nothing.
export function trackMetaPurchase(order: any): boolean {
  const orderId = String(order?.orderNumber || order?._id || order?.id || "").trim();
  const total = Number(order?.total);
  if (!orderId || !Number.isFinite(total) || total < 0) return false;
  if (typeof window === "undefined" || !META_PIXEL_ID || !hasMetaPixelConsent()) return false;
  const dedupeKey = `firoza-pixel-purchase-${orderId}`;
  try {
    if (localStorage.getItem(dedupeKey)) return false;
    localStorage.setItem(dedupeKey, "1");
  } catch {}
  const items = (Array.isArray(order?.items) ? order.items : []).map((x: any) => ({
    _id: x?.productId || x?.product?._id || x?.product || x?._id || x?.id,
    price: x?.price,
    quantity: x?.quantity,
  }));
  const fired = trackMeta("Purchase", {
    ...metaCartParams(items, total),
    order_id: orderId,
  }, `purchase-${orderId}`);
  if (!fired) { try { localStorage.removeItem(dedupeKey); } catch {} }
  return fired;
}
