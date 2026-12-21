export const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";
export const taka = (n: number) => "৳" + Number(n || 0).toLocaleString("en-IN");
export function token() { return typeof window !== "undefined" ? localStorage.getItem("firoza-token") : null; }
// Server messages are bilingual "বাংলা / English": show only the side matching
// the selected language (localStorage "firoza-lang", Bangla by default).
// Messages without Bengali + " / " are returned unchanged.
export function localizeMessage(message: string): string {
  if (!message || !message.includes(" / ") || !/[\u0980-\u09FF]/.test(message)) return message;
  const idx = message.indexOf(" / ");
  let en = false;
  try { en = localStorage.getItem("firoza-lang") === "en"; } catch {}
  return (en ? message.slice(idx + 3) : message.slice(0, idx)).trim() || message;
}
export async function api(path: string, opts: RequestInit = {}) {
  const t = token();
  let r: Response;
  try {
    r = await fetch(API + path, { cache: "no-store",
      ...opts,
      headers: { "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(opts.headers || {}) },
    });
  } catch {
    let en = false;
    try { en = localStorage.getItem("firoza-lang") === "en"; } catch {}
    throw new Error(en ? "Network error — please check your connection and try again." : "নেটওয়ার্কে সমস্যা — সংযোগ যাচাই করে আবার চেষ্টা করুন।");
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
