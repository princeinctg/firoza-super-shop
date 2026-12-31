import { reportApiFailure } from "./bug-report";
// Env wins; without it (e.g. a fresh Vercel deploy) production must still
// reach the live server — localhost fallback broke signup on Vercel (King).
// A localhost env copied into Vercel from .env.example is honoured only on a
// localhost page (or local dev SSR), never on a production page; trailing
// slashes are stripped so API + "/api/..." never becomes "//api/...".
const PROD_API = "https://firoza-api-backup.vercel.app";
function resolveApiBase(): string {
  const host = typeof window !== "undefined" ? window.location.hostname : "";
  const isLocalHost = ["localhost", "127.0.0.1", "::1"].includes(host);
  const rawEnv = (process.env.NEXT_PUBLIC_API_URL || "").trim().replace(/\/+$/, "");
  // King 2026-12-27: Render ekdom bad — a stale Render env copied into
  // Vercel must never send the panel back to the suspended host.
  const env = /onrender\.com/i.test(rawEnv) ? "" : rawEnv;
  if (env) {
    const envIsLocal = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(env);
    if (!envIsLocal || isLocalHost ||
        (typeof window === "undefined" && process.env.NODE_ENV !== "production"))
      return env;
  }
  return isLocalHost ? "http://localhost:4000" : PROD_API;
}
export const API = resolveApiBase();

// King 2026-12-27: Vercel only — no fallback host. A stale override
// pointing at the old suspended host is ignored the same way.
export async function fetchApi(path: string, init: RequestInit = {}, baseOverride?: string): Promise<Response> {
  const base = baseOverride && !/onrender\.com/i.test(baseOverride) ? baseOverride : API;
  try {
    const r = await fetch(base + path, init);
    if (r.status >= 500) reportApiFailure(path, r.status); // King: bug hole Admin notification
    return r;
  } catch (e: any) {
    if (e?.name !== "AbortError") reportApiFailure(path, "network");
    throw e;
  }
}
// AbortSignal.timeout is missing on older Android WebViews; without this
// fallback every API call throws there and the app looks dead.
export function timeoutSignal(ms = 25_000): { signal: AbortSignal; done: () => void } {
  if (typeof AbortSignal !== "undefined" &&
      typeof (AbortSignal as any).timeout === "function")
    return { signal: AbortSignal.timeout(ms), done: () => {} };
  const c = new AbortController();
  const id = setTimeout(() => c.abort(), ms);
  return { signal: c.signal, done: () => clearTimeout(id) };
}
export const taka = (n: number) => { const v = Number(n); return "৳" + (Number.isFinite(v) ? v : 0).toLocaleString("en-IN", { maximumFractionDigits: 2 }); };

// King 2026-12-23: sob jaigai date DD-MM-YY (graphs, orders, sob panel).
// Display only — API/input values stay ISO. Asia/Dhaka so date never shifts.
export function fmtDate(v: any): string {
  if (!v) return "";
  const s = String(v);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1].slice(2)}`;
  const d = new Date(v);
  if (isNaN(d.getTime())) return s;
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "2-digit", year: "2-digit" }).formatToParts(d);
  const g = (t: string) => p.find(x => x.type === t)?.value || "";
  return `${g("day")}-${g("month")}-${g("year")}`;
}
export function fmtDateTime(v: any, seconds = false): string {
  if (!v) return "";
  const d = new Date(v);
  if (isNaN(d.getTime())) return fmtDate(v);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit", ...(seconds ? { second: "2-digit" as const } : {}), hour12: true }).format(d).toUpperCase();
  return `${fmtDate(v)}, ${time}`;
}
export const fmtGraphDate = fmtDate;
export function token() { try { return typeof window !== "undefined" ? localStorage.getItem("firoza-token") : null; } catch { return null; } }
export function refreshToken() { try { return typeof window !== "undefined" ? localStorage.getItem("firoza-refresh-token") : null; } catch { return null; } }
export function storeTokens(data: any) {
  try {
    if (data?.token) localStorage.setItem("firoza-token", data.token);
    if (data?.refreshToken) localStorage.setItem("firoza-refresh-token", data.refreshToken);
    if (data?.user) localStorage.setItem("firoza-user", JSON.stringify(data.user));
  } catch {}
}
let refreshInFlight: Promise<"ok" | "revoked" | "error"> | null = null;
// Persistent login: expired access token silently rotates the refresh
// session once; only a revoked/expired refresh session asks for login.
export function refreshSession(): Promise<"ok" | "revoked" | "error"> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const rt = refreshToken();
    const path = rt ? "/api/auth/refresh" : "/api/auth/session/bootstrap";
    const timer = timeoutSignal(25_000);
    try {
      const r = await fetchApi(path, { method: "POST", cache: "no-store", signal: timer.signal,
        headers: { "Content-Type": "application/json", ...(rt ? {} : { Authorization: `Bearer ${token() || ""}` }) },
        body: JSON.stringify(rt ? { refreshToken: rt } : {}) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok || !data?.token) return (r.status === 401 || r.status === 403) ? "revoked" : "error";
      storeTokens(data);
      window.dispatchEvent(new Event("firoza-user"));
      return "ok";
    } catch { return "error"; } finally { timer.done(); }
  })().finally(() => { refreshInFlight = null; });
  return refreshInFlight;
}
// Server messages are bilingual "বাংলা / English": show only the side matching
// the selected language (localStorage "firoza-lang", English by default).
// Messages without Bengali + " / " are returned unchanged.
export function localizeMessage(message: string): string {
  if (!message) return message;
  let en = true;
  try { en = localStorage.getItem("firoza-lang") !== "bn"; } catch {}
  return localizeSystemText(message, en);
}
// King: EN selected = all English, Bangla selected = all Bangla — including
// stored notification title/message text (known system patterns translated
// for display; product/customer names inside stay as-is).
const stripEmoji = (s: string) => s.replace(/^(\s|[\uD83C-\uDBFF][\uDC00-\uDFFF]|[\u2600-\u27BF\uFE0F])+/, "").trim();
export function localizeSystemText(message: string, en: boolean): string {
  if (!message) return message;
  const idx = message.indexOf(" / ");
  if (idx > 0 && /[\u0980-\u09FF]/.test(message.slice(0, idx)))
    return stripEmoji(en ? message.slice(idx + 3) : message.slice(0, idx)) || message;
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
  return stripEmoji(m);
}

// King 2026-12-28 offline: friendly message, auto-retry with backoff,
// last good GET data from cache instead of a blank error screen.
export function friendlyOfflineMessage(): string {
  let bn=false; try { bn=localStorage.getItem("firoza-lang")==="bn"; } catch {}
  return bn ? "ইন্টারনেট নেই বা সার্ভারে পৌঁছানো যাচ্ছে না — সংযোগ ফিরলেই নিজে নিজে আবার চেষ্টা হবে। একটু অপেক্ষা করুন।"
            : "No internet or the server cannot be reached — it will retry automatically when the connection returns. Please wait a moment.";
}
function offlineCacheable(path:string){
  return !/^\/api\/(auth\/|admin\/(ledger|statement|notifications|security|payment)|notifications|orders\/my)/.test(path);
}
function offlineCacheKey(path:string){
  let who="public";
  try { who=localStorage.getItem("firoza-admin-user-key")||localStorage.getItem("firoza-admin-role")||(JSON.parse(localStorage.getItem("firoza-user")||"null")?._id)||"public"; } catch {}
  return "firoza-offline-cache-v1:"+who+":"+path;
}
export function clearOfflineCache(){
  if(typeof window==="undefined") return;
  try{ const keys:string[]=[];
    for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i);
      if(k&&k.startsWith("firoza-offline-cache-v1:")) keys.push(k); }
    for(const k of keys) localStorage.removeItem(k);
  }catch{}
}
export function readOfflineCache(path:string):any|null{
  if(typeof window==="undefined"||!offlineCacheable(path)) return null;
  try{ const c=JSON.parse(localStorage.getItem(offlineCacheKey(path))||"null");
    if(c&&Date.now()-c.at<24*3600*1000) return c.data; }catch{}
  return null;
}
export function writeOfflineCache(path:string,data:any){
  if(typeof window==="undefined"||!offlineCacheable(path)) return;
  try{ const s=JSON.stringify({at:Date.now(),data});
    if(s.length<250000) localStorage.setItem(offlineCacheKey(path),s); }catch{}
}
export function noteOffline(cached:boolean){
  try{ window.dispatchEvent(new CustomEvent("firoza-offline",{detail:{cached}})); }catch{}
}
export async function offlineBackoff(ms:number){
  if(typeof navigator!=="undefined"&&navigator.onLine===false&&typeof window!=="undefined"){
    await new Promise<void>(res=>{ const t=setTimeout(done,Math.max(ms,8000));
      function done(){ clearTimeout(t); window.removeEventListener("online",done); res(); }
      window.addEventListener("online",done); });
  } else await new Promise(res=>setTimeout(res,ms));
}

async function apiOnce(path: string, opts: RequestInit = {}, retried = false): Promise<any> {
  // Legacy token without refresh session: bootstrap persistence once.
  if (!retried && token() && !refreshToken() && !path.startsWith("/api/auth/"))
    await refreshSession().catch(() => "error");
  const t = token();
  let r!: Response; // assigned in try/retry, fail() throws otherwise
  // King: app hang fix — a sleeping free server must not hang the app
  // forever: 25s timeout, one retry for safe GETs only (never retry a
  // POST, an order must not be created twice).
  const doFetch = async () => {
    const timer = opts.signal ? null : timeoutSignal(25_000);
    try {
      return await fetchApi(path, { cache: "no-store", ...opts,
        signal: opts.signal ?? timer!.signal,
        headers: { "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(opts.headers || {}) } });
    } finally { timer?.done(); }
  };
  const fail = (): never => {
    let en = true;
    try { en = localStorage.getItem("firoza-lang") !== "bn"; } catch {}
    noteOffline(false); throw new Error(friendlyOfflineMessage());
  };
  try {
    r = await doFetch();
  } catch {
    if (!opts.method || opts.method === "GET") {
      let ok=false;
      for (const wait of [1500, 4000, 9000]) {
        await offlineBackoff(wait);
        try { r = await doFetch(); ok=true; break; } catch {}
      }
      if (!ok) { const cached=readOfflineCache(path);
        if (cached) { noteOffline(true); return cached; } return fail(); }
    } else return fail();
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    // A stale/revoked token must not stay forever: checkout thought the
    // customer was logged in and every account call failed. Clear token +
    // user (cart stays, so re-login continues the same checkout). Wrong
    // password/OTP on auth endpoints and guest endpoints never clear it.
    if (r.status === 401 && t && typeof window !== "undefined" &&
        !/^\/api\/(auth\/(login|register|forgot-password|reset-password|verify-otp|resend-otp|google|refresh)|guest\/)/.test(path)) {
      const refreshed = !retried && refreshToken() ? await refreshSession() : "revoked";
      if (refreshed === "ok") return apiOnce(path, opts, true);
      if (refreshed === "error")
        // Server unreachable (sleeping free tier): keep the session, the
        // next poll/retry can still succeed. Only revoked clears it.
        throw new Error(localizeMessage(
          "সার্ভারে সংযোগ হয়নি — একটু পরে আবার চেষ্টা করুন / Could not reach the server — please try again shortly"));
      try {
        localStorage.removeItem("firoza-token");
        localStorage.removeItem("firoza-refresh-token");
        localStorage.removeItem("firoza-user");
        clearOfflineCache(); // audit bug 8: no cached account data after expiry
        window.dispatchEvent(new Event("firoza-user"));
      } catch {}
      throw new Error(localizeMessage(
        "সেশন শেষ হয়ে গেছে — আবার লগইন করুন / Session expired — please login again"));
    }
    let en = true;
    try { en = localStorage.getItem("firoza-lang") !== "bn"; } catch {}
    throw new Error(data.message ? localizeMessage(data.message) : en ? "Request failed" : "অনুরোধ ব্যর্থ হয়েছে");
  }
  if (!opts.method || opts.method === "GET") { writeOfflineCache(path, data);
    try { window.dispatchEvent(new Event("firoza-online-data")); } catch {} }
  return data;
}

// Duplicate-submit guard (King): a double-tap / double Enter on a slow
// connection must never create two orders, two OTP emails or two payments.
// An identical non-GET request already in flight returns the same promise
// instead of firing again; once it settles, a deliberate repeat works.
const inFlight = new Map<string, Promise<any>>();
export function api(path: string, opts: RequestInit = {}): Promise<any> {
  const method = (opts.method || "GET").toUpperCase();
  if (method === "GET" || (opts.body != null && typeof opts.body !== "string"))
    return apiOnce(path, opts);
  const key = method + " " + path + " " + (opts.body || "");
  const existing = inFlight?.get(key);
  if (existing) return existing;
  const p = apiOnce(path, opts).finally(() => {
    if (inFlight?.get(key) === p) inFlight.delete(key);
  });
  inFlight.set(key, p);
  return p;
}

export type Product = any;
// Fallback sample (shown only if API unreachable, so design is visible offline)
export const FALLBACK_CATEGORIES = ["Chocolate & Confectionery","Biscuits & Cookies","Imported Snacks","Chips & Crisps","Beverages","Grocery Essentials","Cosmetics & Beauty","Skin Care","Baby Care","Imported Products"].map((name, i) => ({ _id: "c" + i, name, slug: name.toLowerCase().replace(/[^a-z]+/g, "-"), }));
export const FALLBACK_PRODUCTS = [
  ["Ferrero Rocher 16 Pcs", 1790, 1250], ["Lindt Lindor 200g", 1190, 890], ["KitKat Chunky", 490, 320],
  ["L'Oréal Revitalift Serum", 2400, 1450], ["Nido Milk Powder 900g", 1600, 1120], ["Maybelline Mascara", 1440, 1150],
  ["CeraVe Cleanser", 1850, 1490], ["Huggies Dry Pants", 1150, 899],
].map(([name, price, discountPrice]: any, i) => ({
  _id: "sample" + i, name, price, discountPrice, effectivePrice: discountPrice,
  discountPercent: Math.round((1 - discountPrice / price) * 100), availableStock: 20,
  packageSize: "", rating: 0, reviewCount: 0, images: [], brand: { name: "Firoza" }, category: { name: "Imported" },
}));
