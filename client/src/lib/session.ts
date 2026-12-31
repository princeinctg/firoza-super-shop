// King privacy fix: one customer's device data must never show to the next
// customer on the same phone/browser. Logout and account change clear every
// user-specific key (cart, wishlist, buy-now, last order, coupon, notification
// seen-marker). Theme/language/consent are device preferences, kept.
const USER_KEYS = [
  "firoza-cart", "firoza-wishlist", "firoza-buynow", "firoza-last-order",
  "firoza-pending-coupon", "firoza-notifications-last-seen",
  "firoza-notifications-first-seen", "firoza-notifications-guest-state",
];

export function currentUserId(): string {
  try {
    const u = JSON.parse(localStorage.getItem("firoza-user") || "null");
    return String(u?._id || u?.id || "");
  } catch { return ""; }
}

export function clearUserData() {
  try {
    for (const k of USER_KEYS) { localStorage.removeItem(k); sessionStorage.removeItem(k); }
    // Audit bug 8: the 24h offline GET cache can hold this account's data —
    // logout/account change must clear it too, not just cart/wishlist keys.
    const cacheKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith("firoza-offline-cache-v1:")) cacheKeys.push(k);
    }
    for (const k of cacheKeys) localStorage.removeItem(k);
    window.dispatchEvent(new Event("firoza-cart"));
    window.dispatchEvent(new Event("firoza-wishlist"));
  } catch {}
}

// Sign out / expired session: token, user AND all user-specific data go.
export function clearSession() {
  try {
    localStorage.removeItem("firoza-token");
    localStorage.removeItem("firoza-refresh-token");
    localStorage.removeItem("firoza-user");
  } catch {}
  clearUserData();
  try { window.dispatchEvent(new Event("firoza-user")); } catch {}
}

// Sign in / sign up / Google: if a different account was on this device,
// its cart/wishlist/last-order must not carry over. Same account re-login
// (or first login after guest browsing) keeps the cart.
export function setSession(tokenValue: string, user: any, refreshValue?: string) {
  const prevId = currentUserId();
  const nextId = String(user?._id || user?.id || "");
  if (prevId && nextId && prevId !== nextId) clearUserData();
  // A last-order saved by anyone else (or unscoped legacy) never survives login.
  try {
    const saved = JSON.parse(localStorage.getItem("firoza-last-order") || "{}");
    if (saved?.orderNumber && String(saved.userId || "") !== nextId) {
      localStorage.removeItem("firoza-last-order");
      sessionStorage.removeItem("firoza-last-order");
    }
  } catch {}
  try {
    localStorage.setItem("firoza-token", tokenValue);
    if (refreshValue) localStorage.setItem("firoza-refresh-token", refreshValue);
    localStorage.setItem("firoza-user", JSON.stringify(user));
    window.dispatchEvent(new Event("firoza-user"));
  } catch {}
}

// Last-order ref is scoped to its owner; Orders page auto-tracking only
// uses it when it belongs to the currently signed-in customer.
export function saveLastOrder(orderNumber: string, phone: string) {
  try {
    localStorage.setItem("firoza-last-order",
      JSON.stringify({ orderNumber, phone, userId: currentUserId() }));
  } catch {}
}

export function readOwnLastOrder(): { orderNumber: string; phone: string } | null {
  try {
    const saved = JSON.parse(
      localStorage.getItem("firoza-last-order") ||
      sessionStorage.getItem("firoza-last-order") || "{}");
    if (!saved?.orderNumber || !saved?.phone) return null;
    const me = currentUserId();
    if (!me || String(saved.userId || "") !== me) {
      // Someone else's (or legacy unscoped) order ref: drop it, never show.
      localStorage.removeItem("firoza-last-order");
      sessionStorage.removeItem("firoza-last-order");
      return null;
    }
    return { orderNumber: saved.orderNumber, phone: saved.phone };
  } catch { return null; }
}
