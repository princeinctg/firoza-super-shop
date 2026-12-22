// Env wins; without it (e.g. a fresh Vercel deploy) production must still
// reach the live server — localhost fallback broke signup on Vercel (King).
export const API = process.env.NEXT_PUBLIC_API_URL ||
  (typeof window !== "undefined" && ["localhost", "127.0.0.1"].includes(window.location.hostname)
    ? "http://localhost:4000"
    : "https://firoza-super-shop-server.onrender.com");
export const taka = (n: number) => "৳" + Number(n || 0).toLocaleString("en-IN");
export function token() { return typeof window !== "undefined" ? localStorage.getItem("firoza-token") : null; }
// Server messages are bilingual "বাংলা / English": show only the side matching
// the selected language (localStorage "firoza-lang", Bangla by default).
// Messages without Bengali + " / " are returned unchanged.
export function localizeMessage(message: string): string {
  if (!message) return message;
  let en = false;
  try { en = localStorage.getItem("firoza-lang") === "en"; } catch {}
  return localizeSystemText(message, en);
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
export async function api(path: string, opts: RequestInit = {}) {
  const t = token();
  let r: Response;
  // King: app hang fix — a sleeping free server must not hang the app
  // forever: 25s timeout, one retry for safe GETs only (never retry a
  // POST, an order must not be created twice).
  const doFetch = () => fetch(API + path, { cache: "no-store",
    ...opts,
    signal: opts.signal ?? AbortSignal.timeout(25_000),
    headers: { "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(opts.headers || {}) },
  });
  const fail = (): never => {
    let en = false;
    try { en = localStorage.getItem("firoza-lang") === "en"; } catch {}
    throw new Error(en ? "Network error — please check your connection and try again." : "নেটওয়ার্কে সমস্যা — সংযোগ যাচাই করে আবার চেষ্টা করুন।");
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
    let en = false;
    try { en = localStorage.getItem("firoza-lang") === "en"; } catch {}
    throw new Error(data.message ? localizeMessage(data.message) : en ? "Request failed" : "অনুরোধ ব্যর্থ হয়েছে");
  }
  return data;
}
export type Product = any;
// Fallback sample (shown only if API unreachable, so design is visible offline)
export const FALLBACK_CATEGORIES = ["Chocolate & Confectionery","Biscuits & Cookies","Imported Snacks","Chips & Crisps","Beverages","Grocery Essentials","Cosmetics & Beauty","Skin Care","Baby Care","Imported Products"].map((name, i) => ({ _id: "c" + i, name, slug: name.toLowerCase().replace(/[^a-z]+/g, "-"), icon: ["🍫","🍪","🍿","🥔","🥤","🛒","💄","🧴","👶","🌍"][i] }));
export const FALLBACK_PRODUCTS = [
  ["Ferrero Rocher 16 Pcs", 1790, 1250], ["Lindt Lindor 200g", 1190, 890], ["KitKat Chunky", 490, 320],
  ["L'Oréal Revitalift Serum", 2400, 1450], ["Nido Milk Powder 900g", 1600, 1120], ["Maybelline Mascara", 1440, 1150],
  ["CeraVe Cleanser", 1850, 1490], ["Huggies Dry Pants", 1150, 899],
].map(([name, price, discountPrice]: any, i) => ({
  _id: "sample" + i, name, price, discountPrice, effectivePrice: discountPrice,
  discountPercent: Math.round((1 - discountPrice / price) * 100), availableStock: 20,
  packageSize: "", rating: 4.5, reviewCount: 0, images: [], brand: { name: "Firoza" }, category: { name: "Imported" },
}));
