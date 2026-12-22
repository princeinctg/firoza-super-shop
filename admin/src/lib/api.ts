// Env wins; without it (e.g. a fresh Vercel deploy) production must still
// reach the live server — localhost fallback broke admin login on Vercel (King).
export const API = process.env.NEXT_PUBLIC_API_URL ||
  (typeof window !== "undefined" && ["localhost", "127.0.0.1"].includes(window.location.hostname)
    ? "http://localhost:4000"
    : "https://firoza-super-shop-server.onrender.com");
export const taka = (n: number) => "৳" + Number(n || 0).toLocaleString("en-IN");
// King rule: English = ALL English, Bangla = ALL Bangla (default).
// LANG_KEY in lib/i18n.tsx is "firoza-lang".
export function currentLang(): "bn" | "en" {
  try { return localStorage.getItem("firoza-lang") === "en" ? "en" : "bn"; } catch { return "bn"; }
}
export const pick = (bn: string, en: string) => (currentLang() === "en" ? en : bn);
// Server errors arrive bilingual "বাংলা / English" — show only the chosen side.
export function pickServerMessage(msg: string): string {
  return localizeSystemText(msg, currentLang() === "en");
}
// King: EN selected = all English, Bangla selected = all Bangla — including
// stored notification title/message text (known system patterns translated
// for display; product/customer names inside stay as-is).
export function localizeSystemText(message: string, en: boolean): string {
  if (!message) return message;
  const idx = message.indexOf(" / ");
  if (idx > 0 && /[\u0980-\u09FF]/.test(message.slice(0, idx)))
    return (en ? message.slice(idx + 3) : message.slice(0, idx)).trim() || message;
  let m = message;
  if (en) {
    m = m.replace("🔴 Stock শেষ:", "🔴 Out of stock:")
      .replace(/\((\d+) বাকি\)/, "($1 left)")
      .replace(/ এর stock শেষ হয়ে গেছে। নতুন stock আনুন।$/, " is out of stock. Bring new stock.")
      .replace(/ এর মাত্র (\d+)টি বাকি আছে।$/, " — only $1 left.")
      .replace("🆕 নতুন প্রোডাক্ট:", "🆕 New product:")
      .replace(/ এখন Firoza Super Shop-এ পাওয়া যাচ্ছে মাত্র (৳[\d,]+) দামে!$/, " is now available at Firoza Super Shop for only $1!")
      .replace("🔥 অফার:", "🔥 Offer:")
      .replace(/ এখন (৳[\d,]+) \(আগে (৳[\d,]+)\)/, " now $1 (was $2)")
      .replace(/ এখন মাত্র (৳[\d,]+) \(আগে (৳[\d,]+)\)। অফার শেষ হওয়ার আগেই অর্ডার করুন!$/, " now only $1 (was $2). Order before the offer ends!")
      .replace(/ বাতিল হয়েছে$/, " has been cancelled")
      .replace(/ — প্রোডাক্ট শেষ হয়ে গেছে, নতুন স্টক আনুন।$/, " — product finished, bring new stock.")
      .replace(/ — মাত্র (\d+)টি বাকি, প্রোডাক্ট যোগ করুন।$/, " — only $1 left, add product.");
  } else {
    const exact: Record<string, string> = {
      "New order": "নতুন অর্ডার", "Order placed": "অর্ডার দেওয়া হয়েছে",
      "Order cancelled by customer": "কাস্টমার অর্ডার বাতিল করেছেন",
      "Return request": "রিটার্নের অনুরোধ", "Order update": "অর্ডারের খবর",
      "Payment update": "পেমেন্টের খবর",
    };
    if (exact[m]) return exact[m];
    m = m.replace(/^Order (\S+) placed successfully$/, "অর্ডার $1 সফলভাবে দেওয়া হয়েছে")
      .replace(/^Order (\S+) (৳[\d,]+) \(Guest: (.+)\)$/, "অর্ডার $1 $2 (অতিথি: $3)")
      .replace(/^Order (\S+)$/, "অর্ডার $1")
      .replace(/: (Pending|Confirmed|Processing|Packed|Shipped|Delivered|Cancelled|Returned|Refunded)$/,
        (_x, s) => ": " + ({ Pending: "অপেক্ষমাণ", Confirmed: "নিশ্চিত", Processing: "প্রক্রিয়াধীন", Packed: "প্যাক করা হয়েছে", Shipped: "পাঠানো হয়েছে", Delivered: "পৌঁছে গেছে", Cancelled: "বাতিল", Returned: "ফেরত", Refunded: "টাকা ফেরত" } as any)[s])
      .replace(/ — Paid (৳[\d,]+), Due (৳[\d,]+)\. Slip available in My Orders\.$/, " — পরিশোধিত $1, বাকি $2। স্লিপ আমার অর্ডারে পাবেন।")
      .replace("🔴 Out of stock:", "🔴 স্টক শেষ:")
      .replace("🟠 Low stock:", "🟠 স্টক কম:");
  }
  return m;
}
export const adminRole = () => { try { return localStorage.getItem("firoza-admin-role") || ""; } catch { return ""; } };
export const isOperator = () => adminRole() === "operator";
export async function api(path: string, opts: RequestInit = {}) {
  const t = typeof window !== "undefined" ? localStorage.getItem("firoza-admin-token") : null;
  let r: Response;
  // King: app hang fix — 25s timeout so a sleeping free server cannot
  // hang the panel forever; one retry for safe GETs only (a POST retry
  // could create an order twice).
  const doFetch = () => fetch(API + path, { cache: "no-store", ...opts,
    signal: opts.signal ?? AbortSignal.timeout(25_000),
    headers: { "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(opts.headers || {}) } });
  const fail = (): never => {
    throw new Error(pick("⚠️ সার্ভারে পৌঁছানো যাচ্ছে না — ইন্টারনেট দেখে আবার চেষ্টা করুন (সার্ভার জাগতে একটু সময় লাগতে পারে)",
      "⚠️ Cannot reach the server — check your internet and try again (the server may need a moment to wake up)"));
  };
  try {
    r = await doFetch();
  } catch {
    if (!opts.method || opts.method === "GET") {
      await new Promise(res => setTimeout(res, 1500));
      try { r = await doFetch(); } catch { return fail(); }
    } else return fail();
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    // King bug: a stale/revoked token (8h expiry, operator single-session
    // login on another origin/device, password change) stayed in
    // localStorage, so every page + poll showed "Invalid or expired token"
    // forever. Clear it once and go to login with a friendly note instead.
    const authEndpoint = path.startsWith("/api/auth/login") || path.startsWith("/api/auth/forgot") || path.startsWith("/api/auth/reset");
    if (r.status === 401 && t && !authEndpoint && typeof window !== "undefined") {
      try { localStorage.removeItem("firoza-admin-token"); localStorage.removeItem("firoza-admin-role"); } catch {}
      if (!window.location.pathname.startsWith("/login"))
        window.location.replace("/login?expired=1");
      throw new Error(pick("সেশন শেষ হয়ে গেছে — আবার লগইন করুন", "Session expired — please login again"));
    }
    throw new Error(pickServerMessage(data.message || pick("অনুরোধ ব্যর্থ হয়েছে", "Request failed")));
  }
  return data;
}
