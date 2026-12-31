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
// King 2026-12-27: AI enhance only via a configured non-Render URL.
// Only the enhance call uses NEXT_PUBLIC_AI_API_URL; blank = main API.
const rawAiApi = (process.env.NEXT_PUBLIC_AI_API_URL || "").trim().replace(/\/+$/, "");
export const AI_API = (/onrender\.com/i.test(rawAiApi) ? "" : rawAiApi) || (API.includes("localhost") ? API : "");
// AI enhance host may sleep; a single health ping
// then an immediate POST hit the waking service and fetch threw
// "Cannot reach the server". Wake properly: ping /api/health until
// it returns real JSON {ok:true} (a wake page is HTML), up to
// ~90s, deduped across callers, remembered for 60s once awake.
let aiWakeInFlight: Promise<boolean> | null = null;
let aiAwakeAt = 0;
export function wakeAiServer(maxMs = 90_000): Promise<boolean> {
  if (!AI_API || AI_API === API) return Promise.resolve(true); // Vercel main API: no wake needed
  if (Date.now() - aiAwakeAt < 60_000) return Promise.resolve(true);
  if (aiWakeInFlight) return aiWakeInFlight;
  aiWakeInFlight = (async () => {
    const deadline = Date.now() + maxMs;
    while (Date.now() < deadline) {
      const timer = timeoutSignal(15_000);
      try {
        const r = await fetch(AI_API + "/api/health", { cache: "no-store", signal: timer.signal });
        const d = await r.json().catch(() => null);
        if (r.ok && d?.ok === true) { aiAwakeAt = Date.now(); return true; }
      } catch { /* still waking / transient: ping again */ }
      finally { timer.done(); }
      await new Promise(res => setTimeout(res, 3_000));
    }
    return false;
  })().finally(() => { aiWakeInFlight = null; });
  return aiWakeInFlight;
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
export const taka = (n: number) => "৳" + Number(n || 0).toLocaleString("en-IN");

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
// King rule: English = ALL English, Bangla = ALL Bangla (default).
// LANG_KEY in lib/i18n.tsx is "firoza-lang".
export function currentLang(): "bn" | "en" {
  try { return localStorage.getItem("firoza-lang") === "bn" ? "bn" : "en"; } catch { return "en"; }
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
    m = m.replace(/^(?:[^\w\u0980-\u09FF]+\s*)?Stock শেষ:/, "Out of stock:")
      .replace(/\((\d+) বাকি\)/, "($1 left)")
      .replace(/ এর stock শেষ হয়ে গেছে। নতুন stock আনুন।$/, "is out of stock. Bring new stock.")
      .replace(/ এর মাত্র (\d+)টি বাকি আছে।$/, " — only $1 left.")
      .replace(/^(?:[^\w\u0980-\u09FF]+\s*)?নতুন প্রোডাক্ট:/, "New product:")
      .replace(/ এখন Firoza Super Shop-এ পাওয়া যাচ্ছে মাত্র (৳[\d,]+) দামে!$/, "is now available at Firoza Super Shop for only $1!")
      .replace(/^(?:[^\w\u0980-\u09FF]+\s*)?অফার:/, "Offer:")
      .replace(/ এখন (৳[\d,]+) \(আগে (৳[\d,]+)\)/, "now $1 (was $2)")
      .replace(/ এখন মাত্র (৳[\d,]+) \(আগে (৳[\d,]+)\)। অফার শেষ হওয়ার আগেই অর্ডার করুন!$/, "now only $1 (was $2). Order before the offer ends!")
      .replace(/ বাতিল হয়েছে$/, "has been cancelled")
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
        (_x, s) => ":" + ({ Pending: "অপেক্ষমাণ", Confirmed: "নিশ্চিত", Processing: "প্রক্রিয়াধীন", Packed: "প্যাক করা হয়েছে", Shipped: "পাঠানো হয়েছে", Delivered: "পৌঁছে গেছে", Cancelled: "বাতিল", Returned: "ফেরত", Refunded: "টাকা ফেরত" } as any)[s])
      .replace(/ — Paid (৳[\d,]+), Due (৳[\d,]+)\. Slip available in My Orders\.$/, " — পরিশোধিত $1, বাকি $2। স্লিপ আমার অর্ডারে পাবেন।")
      .replace(/^(?:[^\w\u0980-\u09FF]+\s*)?Out of stock:/, "স্টক শেষ:")
      .replace(/^(?:[^\w\u0980-\u09FF]+\s*)?Low stock:/, "স্টক কম:");
  }
  return m;
}
export const adminRole = () => { try { return localStorage.getItem("firoza-admin-role") || ""; } catch { return ""; } };

// King 2026-12-26 owner-notification fix: APK permission alone created no
// server subscription, so closed/background app alerts depended on the
// WebView process staying alive (old owner phone kills it). Sync the staff
// session to the native AlertService, which polls notifications in the
// background and refreshes on 401. Web adopts a native-rotated pair before
// refreshing so the two never replay each other's refresh token.
export function syncNativeStaffSession() {
  try {
    const bridge = (window as any).FirozaNative;
    if (!bridge?.syncStaffSession) return false;
    // King 2026-12-28 bar-bar logout root cause: native AlertService
    // rotates the refresh token in the background; on app open the web
    // panel then synced its STALE pair over the newer native pair
    // (push ensure runs on every load), so both sides held a rotated
    // token and refresh dead-ended. Adopt the newer native pair first
    // and never overwrite a different, newer native refresh token.
    if (adoptNativeStaffSession()) return true;
    const access = localStorage.getItem("firoza-admin-token") || "";
    const refresh = localStorage.getItem("firoza-admin-refresh-token") || "";
    const role = localStorage.getItem("firoza-admin-role") || "";
    const userKey = localStorage.getItem("firoza-admin-user-key") || role;
    if (!access && !refresh) return false;
    return bridge.syncStaffSession(access, refresh, role, userKey) === true;
  } catch { return false; }
}
export function adoptNativeStaffSession(): boolean {
  try {
    const bridge = (window as any).FirozaNative;
    if (!bridge?.getStaffSession) return false;
    const native = JSON.parse(bridge.getStaffSession() || "{}");
    const localRefresh = localStorage.getItem("firoza-admin-refresh-token") || "";
    if (!native?.refreshToken || native.refreshToken === localRefresh) return false;
    // Only adopt when native is the newer writer (background refresh),
    // or when the web side has no refresh token left to lose.
    const localUpdated = Number(localStorage.getItem("firoza-admin-session-updated") || 0);
    if (localRefresh && Number(native.updatedAt || 0) < localUpdated) return false;
    if (native.token) localStorage.setItem("firoza-admin-token", native.token);
    localStorage.setItem("firoza-admin-refresh-token", native.refreshToken);
    if (native.role) localStorage.setItem("firoza-admin-role", native.role);
    if (native.userKey) localStorage.setItem("firoza-admin-user-key", native.userKey);
    localStorage.setItem("firoza-admin-session-updated", String(native.updatedAt || Date.now()));
    return true;
  } catch { return false; }
}
export function storeStaffSession(data: any) {
  try {
    if (data?.token) localStorage.setItem("firoza-admin-token", data.token);
    if (data?.refreshToken) localStorage.setItem("firoza-admin-refresh-token", data.refreshToken);
    if (data?.user?.role) localStorage.setItem("firoza-admin-role", data.user.role);
    const userKey = String(data?.user?._id || data?.user?.id || data?.user?.email || data?.user?.role || "");
    // Account change on a shared device: previous staff member's offline
    // customers/orders cache must not survive into the new login.
    const prevUserKey = localStorage.getItem("firoza-admin-user-key") || "";
    if (userKey && prevUserKey && prevUserKey !== userKey) clearOfflineCache();
    if (userKey) localStorage.setItem("firoza-admin-user-key", userKey);
    localStorage.setItem("firoza-admin-session-updated", String(Date.now()));
    syncNativeStaffSession();
    // Cache the verified high-security result so a refresh opens the
    // panel directly instead of a "Checking security…" gate (King).
    if (data?.user?.role === "admin" && typeof data?.user?.security?.highSecurityMet === "boolean")
      localStorage.setItem("firoza-admin-high-security", data.user.security.highSecurityMet ? "ok" : "blocked");
  } catch {}
}
export function clearStaffSession() {
  // Audit bug 8: offline cache holds customers/orders GET data for 24h —
  // logout/session-clear must not leave it on a shared device.
  clearOfflineCache();
  try {
    localStorage.removeItem("firoza-admin-token");
    localStorage.removeItem("firoza-admin-refresh-token");
    localStorage.removeItem("firoza-admin-role");
    localStorage.removeItem("firoza-admin-user-key");
    localStorage.removeItem("firoza-admin-session-updated");
    try { (window as any).FirozaNative?.clearStaffSession?.(); } catch {}
    localStorage.removeItem("firoza-admin-high-security");
  } catch {}
}
export type RefreshOutcome = "ok" | "invalid" | "transient" | "none";
let refreshInFlight: Promise<RefreshOutcome> | null = null;
let bootstrapNoRefresh = false;
// King persistent login: admin/operator never idle-logout; an expired
// access token silently rotates the refresh session. Only manual logout,
// admin revoke, block/password change or refresh expiry ends the login.
// A network error / cold start / 429 / 5xx is TRANSIENT: it must
// never clear the stored refresh token or show "Session expired" (King
// Vercel operator screenshot) — the next attempt can still succeed.
export function refreshStaffSessionDetailed(): Promise<RefreshOutcome> {
  if (refreshInFlight) return refreshInFlight;
  const beforeRt = (() => { try { return localStorage.getItem("firoza-admin-refresh-token") || ""; } catch { return ""; } })();
  const run = async (): Promise<RefreshOutcome> => {
    adoptNativeStaffSession();
    let rt = "", at = "";
    try { rt = localStorage.getItem("firoza-admin-refresh-token") || ""; at = localStorage.getItem("firoza-admin-token") || ""; } catch {}
    if (!rt && !at) return "none";
    const timer = timeoutSignal(25_000);
    try {
      const r = await fetchApi((rt ? "/api/auth/refresh" : "/api/auth/session/bootstrap"), {
        method: "POST", cache: "no-store", signal: timer.signal,
        headers: { "Content-Type": "application/json", ...(rt ? {} : { Authorization: `Bearer ${at}` }) },
        body: JSON.stringify(rt ? { refreshToken: rt } : {}) });
      const data = await r.json().catch(() => null);
      if (r.ok && data?.token) { storeStaffSession(data); return "ok"; }
      // Bootstrap of a legacy access token that already has a session:
      // server returns the user/sessionId but no new pair. The access
      // token is still valid — treat as ok and do not re-bootstrap on
      // every request (no refresh token exists to store).
      if (r.ok && !rt && (data?.sessionId || data?.user)) {
        bootstrapNoRefresh = true;
        if (data?.user?.role) { try { localStorage.setItem("firoza-admin-role", data.user.role); } catch {} }
        return "ok";
      }
      // Another tab rotated first and already stored the new pair.
      // SESSION_ROTATED can arrive before that tab writes localStorage,
      // so wait briefly for the new pair instead of clearing the login.
      for (let i = 0; i < (data?.code === "SESSION_ROTATED" ? 20 : 1); i++) {
        try {
          const now = localStorage.getItem("firoza-admin-refresh-token") || "";
          if (rt && now && now !== rt) return "ok";
        } catch {}
        if (data?.code === "SESSION_ROTATED") await new Promise(res => setTimeout(res, 100));
      }
      // King 2026-12-24: SESSION_ROTATED is not a logout. Another tab
      // may still write the new pair, and the server now honours the
      // old token for 15 min after a lost rotation response — keep the
      // stored session and let the next attempt succeed.
      if (data?.code === "SESSION_ROTATED") return "transient";
      if (r.status === 401 || r.status === 403) return "invalid";
      return "transient"; // 429 / 5xx / non-JSON: keep the session
    } catch { return "transient"; } finally { timer.done(); }
  };
  refreshInFlight = (async () => {
    // Cross-tab lock: two tabs/PWA windows refreshing at once used to
    // replay the same rotating token, which the server treats as reuse
    // and revokes the whole family. Serialize where supported.
    const locks = (typeof navigator !== "undefined" && (navigator as any).locks) || null;
    if (locks?.request) {
      try { return await locks.request("firoza-staff-refresh", run); } catch { return run(); }
    }
    return run();
  })().finally(() => { refreshInFlight = null; });
  // SESSION_ROTATED while native/another tab stored a new pair: retry
  // once with the new token instead of dead-ending as "offline".
  return refreshInFlight.then(async outcome => {
    if (outcome !== "transient") return outcome;
    let nowRt = "";
    try { adoptNativeStaffSession(); nowRt = localStorage.getItem("firoza-admin-refresh-token") || ""; } catch {}
    if (nowRt && beforeRt && nowRt !== beforeRt) return refreshStaffSessionDetailed();
    return outcome;
  });
}
export async function refreshStaffSession(): Promise<boolean> {
  return (await refreshStaffSessionDetailed()) === "ok";
}
// King 2026-12-28: keep staff logged in — proactively rotate before the
// 1h access token expires (Shell calls this on load/focus/interval),
// and recover when only the refresh token survived (access cleared).
export async function ensureStaffSessionFresh(): Promise<RefreshOutcome> {
  try {
    adoptNativeStaffSession();
    const at = localStorage.getItem("firoza-admin-token") || "";
    const rt = localStorage.getItem("firoza-admin-refresh-token") || "";
    if (!at && !rt) return "none";
    let exp = 0;
    try { exp = Number(JSON.parse(atob(at.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).exp || 0) * 1000; } catch {}
    if (at && exp > Date.now() + 10 * 60_000) return "ok";
    return refreshStaffSessionDetailed();
  } catch { return "transient"; }
}
export async function logoutCurrentDevice() {
  // Refresh first: with an expired access token, api() would rotate the
  // session during the logout call and the OLD refresh token in the body
  // would no longer match, leaving the new session alive server-side.
  await refreshStaffSessionDetailed().catch(() => "transient" as RefreshOutcome);
  let rt = "";
  try { rt = localStorage.getItem("firoza-admin-refresh-token") || ""; } catch {}
  await import("./push").then(m => m.unregisterNativeDevice()).catch(() => {});
  await api("/api/auth/logout", { method: "POST", body: JSON.stringify({ refreshToken: rt }) }).catch(() => {});
  clearStaffSession();
}
export const isOperator = () => adminRole() === "operator";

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
  if (!retried && !bootstrapNoRefresh && typeof window !== "undefined" && localStorage.getItem("firoza-admin-token") &&
      !localStorage.getItem("firoza-admin-refresh-token") && !path.startsWith("/api/auth/"))
    await refreshStaffSession().catch(() => false);
  const t = typeof window !== "undefined" ? localStorage.getItem("firoza-admin-token") : null;
  let r!: Response; // assigned in try/retry, fail() throws otherwise
  // King: app hang fix — 25s timeout so a sleeping free server cannot
  // hang the panel forever; one retry for safe GETs only (a POST retry
  // could create an order twice).
  const doFetch = async () => {
    // keepalive audit posts (call tap -> SIM dialer) must not carry an
    // abort timer: Android freezes the page in the dialer and the timer
    // would kill the report before it reaches the server.
    const timer = opts.signal || opts.keepalive ? null : timeoutSignal(25_000);
    try {
      return await fetchApi(path, { cache: "no-store", ...opts,
        ...(opts.signal ? { signal: opts.signal } : timer ? { signal: timer.signal } : {}),
        headers: { "Content-Type": "application/json", ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(opts.headers || {}) } },
        path === "/api/admin/product-image/enhance" ? AI_API : undefined);
    } finally { timer?.done(); }
  };
  const fail = (): never => {
    noteOffline(false); throw new Error(friendlyOfflineMessage());
  };
  const isEnhance = path === "/api/admin/product-image/enhance";
  if (isEnhance) await wakeAiServer();
  try {
    r = await doFetch();
  } catch {
    if (isEnhance) {
      // Woke then dropped (cold-start reset): re-wake and retry once.
      aiAwakeAt = 0;
      await wakeAiServer();
      try { r = await doFetch(); } catch { return fail(); }
    } else if (!opts.method || opts.method === "GET") {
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
    // King bug: a stale/revoked token (8h expiry, operator single-session
    // login on another origin/device, password change) stayed in
    // localStorage, so every page + poll showed "Invalid or expired token"
    // forever. Clear it once and go to login with a friendly note instead.
    const authEndpoint = path.startsWith("/api/auth/login") || path.startsWith("/api/auth/forgot") || path.startsWith("/api/auth/reset") || path.startsWith("/api/auth/refresh");
    if (r.status === 401 && t && !authEndpoint && typeof window !== "undefined") {
      if (!retried && localStorage.getItem("firoza-admin-refresh-token")) {
        const beforeRt = localStorage.getItem("firoza-admin-refresh-token");
        const outcome = await refreshStaffSessionDetailed();
        if (outcome === "ok") return apiOnce(path, opts, true);
        // Another tab / native wrote a NEW pair meanwhile: retry with
        // it instead of clearing a perfectly good login.
        const nowRt = localStorage.getItem("firoza-admin-refresh-token");
        if (nowRt && nowRt !== beforeRt) return apiOnce(path, opts, true);
        if (outcome === "transient") return fail(); // keep session, retry later
      }
      clearStaffSession();
      if (!window.location.pathname.startsWith("/login"))
        window.location.replace("/login?expired=1");
      throw new Error(pick("সেশন শেষ হয়ে গেছে — আবার লগইন করুন", "Session expired — please login again"));
    }
    const err: any = new Error(pickServerMessage(data.message || pick("অনুরোধ ব্যর্থ হয়েছে", "Request failed")));
    err.data = data.data; err.details = data.details; err.code = data.code; err.body = data; err.status = r.status;
    throw err;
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

// Direct-fetch downloads (backup / CSV export) bypass api(): they still get
// the same stale-token treatment instead of a silent "download failed".
export function handleUnauthorized(status: number): boolean {
  if (status !== 401 || typeof window === "undefined") return false;
  // A download 401 may just be an expired access token: rotate in the
  // background so the next attempt works; only clear when refresh is gone.
  if (localStorage.getItem("firoza-admin-refresh-token")) {
    void refreshStaffSessionDetailed().then(outcome => {
      if (outcome === "invalid" || outcome === "none") { clearStaffSession(); if (!window.location.pathname.startsWith("/login")) window.location.replace("/login?expired=1"); }
    });
    return true;
  }
  clearStaffSession();
  if (!window.location.pathname.startsWith("/login"))
    window.location.replace("/login?expired=1");
  return true;
}
