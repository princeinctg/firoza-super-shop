"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard, Package, ShoppingBag, Layers, LogOut, Menu, X,
  Moon, Sun, Bell, AlarmClock, Check, Users, Settings, Search, BarChart3, UserCog, ShieldCheck,
} from "lucide-react";
import { api, taka, pickServerMessage, logoutCurrentDevice, ensureStaffSessionFresh, fmtDate, fmtDateTime } from "@/lib/api";
import ColorIcon, { iconKindForHref, type ColorIconKind } from "@/components/ColorIcon";
import AppIcon from "@/components/AppIcon";
import { useLang, LangToggle, type TFunc, type TKey } from "@/lib/i18n";
import {
  playOrderAlarm, startOrderAlarm, stopOrderAlarm, stopAllAlarms, isOrderAlarmRinging, playReminderBeep, playReminderAlarm, playSecurityAlarm, playInfoBeep, playCancelSound, playPaymentSound, playReturnSound, playBugAlarm, categoryForNotification, NOTIF_CATEGORY_META, notifCategoryLabel, notifLabelFor, isCriminalNotification, type NotifCategory, playBeep, playProductAddAlarm, playStockOutAlarm, playCrimeAlarm, unlockAudio, isAudioUnlocked,
  notifyBrowser, refreshAlarmSound, claimEventSound, type ToastPayload,
} from "@/lib/alerts";
import { ensurePushSubscription } from "@/lib/push";
import NotificationPermissionBanner from "@/components/NotificationPermissionBanner";
import { enqueueSecurityReport, startSecurityQueueFlusher, markPendingInterrupt, clearPendingInterrupt } from "@/lib/securityQueue";
import { startCallQueueFlusher } from "@/lib/callQueue";
import {
  fetchReminders, dueAt, intervalMs, loadLocalReminders, saveLocalReminders,
  stockReminderMinutes, stockReminderEnabled,
} from "@/lib/reminders";
import { optimizedImage, compressUpload } from "@/lib/image";

export const Reveal = ({ children, delay = 0, className }: any) => (
  <div className={`firoza-reveal ${className || ""}`} style={delay ? { animationDelay: `${delay}s` } : undefined}>{children}</div>
);

const NAV: [TKey, string, any][] = [
  ["nav.products", "/products", Package],
  ["nav.orders", "/orders", ShoppingBag],
  ["nav.customers", "/customers", Users],
  ["nav.ledger", "/ledger", ShoppingBag],
  ["nav.categories", "/categories", Layers],
  ["nav.reminders", "/reminders", AlarmClock],
  ["nav.marketing", "/marketing", BarChart3],
  ["nav.support", "/support", Users],
  ["nav.reviews", "/reviews", Users],
  ["nav.devices", "/devices", ShieldCheck],
];

// ---- notification shape (tolerant of server field naming) -------------------
interface Notif {
  id: string; type: string; title: string; message: string;
  isRead: boolean; createdAt?: string; productName?: string;
  orderNumber?: string; total?: number; href: string; resolved?: boolean; category: NotifCategory;
}
function normalizeNotif(n: any, t: TFunc): Notif {
  const type = String(n.type || n.kind || n.category || "").toLowerCase();
  const meta = n.meta || n.data || n.metadata || {};
  const productName = n.productName || n.product?.name || meta.productName || meta.product?.name ||
    // Server stock titles carry a coloured-circle emoji prefix, e.g. "Stock শেষ: {name}"
    (type.includes("stock") && n.title?.includes(":")
      ? n.title.split(":").slice(1).join(":").replace(/\s*\(\d+[^)]*\)\s*$/, "").trim() || undefined
      : undefined);
  const orderNumber = n.orderNumber || n.order?.orderNumber || meta.orderNumber || meta.order?.orderNumber;
  const total = n.total ?? n.order?.total ?? meta.total ?? meta.order?.total;
  const isOrder = type.includes("order");
  const isStock = type.includes("stock");
  return {
    id: String(n._id || n.id),
    type,
    category: categoryForNotification(type, n.category),
    title: isStock ? (isStockOutType(type) ? t("notif.stockOutTitle") : t("notif.stockWarning"))
      : pickServerMessage(n.title || "") || (isOrder ? t("notif.newOrder") : t("notif.title")),
    message: pickServerMessage(n.message || n.body || n.description || ""),
    isRead: !!(n.resolvedAt || meta.alarmState === "accepted" || meta.alarmState === "cancelled")
      || (n.isRead ?? n.read ?? !!n.readAt),
    resolved: !!(n.resolvedAt || meta.alarmState === "accepted" || meta.alarmState === "cancelled"),
    createdAt: n.createdAt,
    productName,
    orderNumber,
    total: total != null ? Number(total) : undefined,
    href: (() => { const raw = String(n.link || n.href || "");
      // Audit fix: only operator-panel routes are valid here — server
      // links like /operators, /security, /settings 404 in this panel.
      const OPERATOR_ROUTES = ["/", "/categories", "/coupon-abuse", "/customers",
        "/ledger", "/marketing", "/orders", "/products", "/reminders",
        "/reviews", "/support"];
      if (/^\/(?![/\\])[^\s\\]*$/.test(raw)) {
        const clean = raw.split("?")[0].replace(/\/+$/, "") || "/";
        if (OPERATOR_ROUTES.some(r => clean === r || (r !== "/" && clean.startsWith(r + "/"))))
          return raw;
        if (clean === "/inventory") return "/products";
        if (clean === "/returns") return "/support";
        // /operators /security /settings /statement /coupons /profile
        // /activity /operator etc. have no operator page: go home.
        return "/";
      }
      if (type.includes("security") || type.includes("operator-call")) return "/";
      if (type.includes("reminder")) return "/reminders";
      if (type.includes("review")) return "/reviews";
      if (type.includes("return") || type.includes("payment") || type.includes("cancel")) return orderNumber ? `/orders?search=${encodeURIComponent(orderNumber)}` : "/orders";
      if (type.includes("complaint") || type.includes("support")) return "/support";
      if (type.includes("registration")) return "/customers";
      if (isOrder || type.includes("payment")) return orderNumber ? `/orders?search=${encodeURIComponent(orderNumber)}` : "/orders";
      if (isStock) return "/products";
      return "/"; })(),
  };
}
const isStockType = (t: string) => t.includes("stock");
const isStockOutType = (t: string) => t.includes("stock-out") || t.includes("out-of-stock") || t.includes("out_of_stock");

interface Toast extends ToastPayload { id: number }


// ---- global admin search: product / order / customer from any page --------
function GlobalSearch({ onNavigate, compact = false }: { onNavigate: (href: string) => void; compact?: boolean }) {
  const { t, lang } = useLang();
  const bn = lang !== "en";
  const L = (b: string, e: string) => (bn ? b : e);
  const [q, setQ] = useState("");
  const [res, setRes] = useState<any>(null);
  const [openDrop, setOpenDrop] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState(false);
  const searchSeq = useRef(0);
  const searchCache = useRef(new Map<string, any>());
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { searchSeq.current++; setRes(null); setOpenDrop(false); setSearching(false); setSearchErr(false); return; }
    const key = term.toLowerCase();
    const cached = searchCache.current?.get(key);
    if (cached) { searchSeq.current++; setRes(cached); setOpenDrop(true); setSearching(false); setSearchErr(false); return; }
    const seq = ++searchSeq.current;
    setSearching(true); setSearchErr(false); setOpenDrop(true);
    const id = setTimeout(() => {
      api("/api/admin/search?q=" + encodeURIComponent(term))
        .then(d => {
          searchCache.current.set(key, d.data);
          if (searchSeq.current === seq) { setRes(d.data); setOpenDrop(true); setSearching(false); }
        })
        .catch(() => { if (searchSeq.current === seq) { setRes(null); setSearching(false); setSearchErr(true); } });
    }, 120);
    return () => clearTimeout(id);
  }, [q]);
  const go = (href: string) => {
    setOpenDrop(false); setQ(""); onNavigate(href);
    // King 2026-12-26: already on /products hole page remount hoy na, tai
    // search result tap-e edit khulto na. Event diye prottek tap-e kholo;
    // onno page theke ashle products page mount-e URL theke khulbe.
    try {
      const u = new URL(href, window.location.origin);
      const id = u.searchParams.get("edit");
      if (u.pathname === "/products" && id)
        window.dispatchEvent(new CustomEvent("firoza-edit-product",
          { detail: { id, name: u.searchParams.get("search") || "", key: id + "|" + Date.now() } }));
    } catch {}
  };
  const row = "w-full text-left px-3 py-2.5 hover:bg-purple-50 border-b last:border-0 block";
  return (
    <div className={`relative ${compact ? "" : "mb-4"}`}>
      <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
      <input value={q} onChange={e => setQ(e.target.value)} onFocus={() => res && setOpenDrop(true)}
        onKeyDown={e => { if (e.key === "Escape") setOpenDrop(false); }} aria-label={bn ? "খুঁজুন" : "Search"}
        placeholder={bn ? "প্রোডাক্ট / অর্ডার / কাস্টমার খুঁজুন…" : "Search product / order / customer…"}
        className="w-full border-2 border-purple-200 rounded-full pl-9 pr-9 py-2.5 text-sm outline-none focus:border-purple-500 bg-white min-w-0" />
      {searching && <span aria-hidden="true" className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin rounded-full border-2 border-purple-200 border-t-purple-600" />}
      {openDrop && (searching || searchErr) && !res && (
        <div className="absolute z-50 left-0 right-0 top-full mt-1 bg-white rounded-2xl shadow-xl border w-full">
          <p role="status" className="p-4 text-center text-sm text-slate-500">{searching
            ? (bn ? "খুঁজছি…" : "Searching…")
            : (bn ? "খোঁজা যায়নি — ইন্টারনেট দেখে আবার লিখুন" : "Search failed — check internet and type again")}</p>
        </div>
      )}
      {openDrop && res && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpenDrop(false)} />
          <div aria-busy={searching} className={`absolute z-50 left-0 right-0 top-full mt-1 bg-white rounded-2xl shadow-xl border max-h-[65vh] overflow-y-auto w-full ${searching ? "opacity-60" : ""}`}>
            {res.products?.length > 0 && <p className="flex items-center gap-1.5 px-3 pt-2.5 text-[11px] font-black text-slate-400"><AppIcon kind="package" size={13} /> {bn ? "প্রোডাক্ট — চাপলেই এডিট" : "PRODUCTS — tap to edit"}</p>}
            {res.products?.map((x: any) => (
              <button key={x.id} className={row} onClick={() => go(`/products?edit=${x.id}&search=${encodeURIComponent(x.name)}`)}>
                <span className="flex items-center gap-2 min-w-0">
                  {x.image ? <img decoding="async" loading="lazy" src={optimizedImage(x.image, 192)} alt="" className="w-9 h-9 rounded-lg object-cover border shrink-0" /> : <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-purple-50 text-purple-400"><AppIcon kind="package" size={18} /></span>}
                  <span className="min-w-0 flex-1">
                    <b className="block text-sm break-words">{x.name}</b>
                    <span className="block text-xs text-slate-500">{taka(x.effectivePrice)}{x.discountPrice ? ` (${L("আগে", "was")} ${taka(x.price)})` : ""} • {L("মজুদ", "Stock")} {x.availableStock}{x.sku ? ` • ${x.sku}` : ""}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-black text-purple-700 shrink-0"><AppIcon kind="edit" size={13} /> {bn ? "ঠিক করুন" : "Edit"}</span>
                </span>
              </button>
            ))}
            {res.orders?.length > 0 && <p className="flex items-center gap-1.5 px-3 pt-2.5 text-[11px] font-black text-slate-400"><AppIcon kind="bag" size={13} /> {bn ? "অর্ডার" : "ORDERS"}</p>}
            {res.orders?.map((x: any) => (
              <button key={x.id} className={row} onClick={() => go(`/orders?search=${encodeURIComponent(x.orderNumber)}`)}>
                <b className="text-sm">{x.orderNumber}</b>
                <span className="block text-xs text-slate-500">{x.customer} {x.phone} • {taka(x.total)} • {["Pending","Confirmed","Processing","Packed","Shipped","Delivered","Cancelled","ReturnRequested","Returned","Refunded"].includes(x.status) ? t(`status.${x.status}` as TKey) : x.status} • {["Paid","Due","Unpaid","Pending","Failed","Refunded"].includes(x.paymentStatus) ? t(`pay.${x.paymentStatus}` as TKey) : x.paymentStatus}</span>
              </button>
            ))}
            {res.customers?.length > 0 && <p className="flex items-center gap-1.5 px-3 pt-2.5 text-[11px] font-black text-slate-400"><AppIcon kind="users" size={13} /> {bn ? "কাস্টমার" : "CUSTOMERS"}</p>}
            {res.customers?.map((x: any) => (
              <button key={x.id} className={row} onClick={() => go(`/customers/${x.id}`)}>
                <b className="text-sm">{x.name}</b>
                <span className="block text-xs text-slate-500">{x.phone} {x.email}</span>
              </button>
            ))}
            {!res.products?.length && !res.orders?.length && !res.customers?.length &&
              <p className="p-4 text-center text-sm text-slate-400">{bn ? "কিছু পাওয়া যায়নি" : "Nothing found"}</p>}
          </div>
        </>
      )}
    </div>
  );
}

export default function Shell({ children }: { children: React.ReactNode }) {
  const { t, lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const path = usePathname();
  const isGoogleCallback = path === "/auth/google/callback";
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [me, setMe] = useState<any>(null);
  useEffect(() => {
    if (path === "/login" || isGoogleCallback || !localStorage.getItem("firoza-admin-token")) return;
    api("/api/auth/me").then(d => { setMe(d.user); try { localStorage.setItem("firoza-admin-role", d.user.role); } catch {} }).catch(() => {});
  }, [path]);
  async function uploadMyPic(file: File) {
    if (!file.type.startsWith("image/") || file.size > 4 * 1024 * 1024) {
      pushToast({ kind: "info", title: L("শুধু ৪MB-এর কম ছবি দিন", "Image only, under 4MB"), body: "" });
      return;
    }
    const dataUrl: string = await compressUpload(file, 384, 180_000);
    try {
      const d = await api("/api/auth/profile/picture", { method: "POST", body: JSON.stringify({ dataUrl }) });
      setMe(d.user);
      pushToast({ kind: "info", title: L("প্রোফাইল ছবি আপডেট হয়েছে", "Profile picture updated"), body: "" });
    } catch (e: any) { pushToast({ kind: "info", title: e.message, body: "" }); }
  }
  const [notifs, setNotifs] = useState<Notif[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [bellShake, setBellShake] = useState(0);
  const [alarmRinging, setAlarmRinging] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [alarmInfo, setAlarmInfo] = useState("");
  const [pendingOrders, setPendingOrders] = useState<any[]>([]);
  const [pendingBannerDismissed, setPendingBannerDismissed] = useState("");
  const [accepting, setAccepting] = useState(false);
  const [privacyBlur, setPrivacyBlur] = useState(false);
  const [privacyClock, setPrivacyClock] = useState("");

  const seenIds = useRef<Set<string>>(new Set());
  const firstPoll = useRef(true);
  // King refresh-sound definitive fix: pending IDs seen in THIS page session.
  // First successful pending fetch seeds the set silently; only an ID that
  // appears later (genuinely new order while page open) may ring. No clock
  // comparison (phone/server clock skew re-rang old orders) and no
  // localStorage dependence (blocked storage re-rang on option tap).
  const seenPendingIds = useRef<Set<string> | null>(null);
  const ringingForFreshOrder = useRef(false);
  const pollInFlight = useRef(false);
  const reminderInFlight = useRef(false);
  // Definitive refresh rule: anything that already existed at page load
  // can NEVER alert on this load — no sound, toast or browser notification —
  // no matter poll races / storage / language re-renders / the 50-item
  // notification window shifting. Baseline = newest server createdAt seen
  // in the first successful fetch (server clock, so phone clock skew cannot
  // re-ring old items); only items created after that baseline may alert.
  const baselineNotifAt = useRef<number | null>(null);
  const baselinePendingAt = useRef<number | null>(null);
  const firstReminderCheck = useRef(true);
  const localReadIds = useRef<Set<string>>(new Set());
  const notifsRef = useRef<Notif[]>([]);
  const lastStockToastAt = useRef<number>(Date.now()); // refresh: earliest stock re-alert = load + interval
  const firedAt = useRef<Map<string, number>>(new Map());
  const toastSeq = useRef(0);

  const pushToast = useCallback((t: ToastPayload) => {
    const id = ++toastSeq.current;
    // Stack polish: identical toast already showing = refresh it in place
    // (no duplicate pile-up); cap the stack at 3 so it can never cover
    // the phone screen. Persistent (ttl:0) order/security toasts stay.
    setToasts(prev => {
      const dup = prev.find(x => x.kind === t.kind && x.title === t.title
        && (x.body || "") === (t.body || "") && (x.href || "") === (t.href || ""));
      if (dup) return prev.map(x => x.id === dup.id ? { ...t, id } : x);
      return [...prev.slice(-2), { ...t, id }];
    });
    const ttl = t.ttl ?? (t.kind === "order" ? 20000 : 12000);
    if (ttl > 0) setTimeout(() => setToasts(prev => prev.filter(x => x.id !== id)), ttl);
  }, []);

  useEffect(() => {
    const onAlarm = (e: Event) => setAlarmRinging(!!(e as CustomEvent).detail?.ringing);
    const onAudio = (e: Event) => setAudioUnlocked(!!(e as CustomEvent).detail?.unlocked);
    setAudioUnlocked(isAudioUnlocked());
    window.addEventListener("firoza-order-alarm", onAlarm);
    window.addEventListener("firoza-audio-state", onAudio);
    return () => { window.removeEventListener("firoza-order-alarm", onAlarm); window.removeEventListener("firoza-audio-state", onAudio); };
  }, []);

  // toast events from any page (reminders page, products page, …)
  useEffect(() => {
    const onToast = (e: Event) => pushToast((e as CustomEvent<ToastPayload>).detail);
    window.addEventListener("firoza-toast", onToast);
    return () => window.removeEventListener("firoza-toast", onToast);
  }, [pushToast]);

  // ---- theme ---------------------------------------------------------------
  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
    refreshAlarmSound().catch(() => {}); // custom alarm choice from server
    // Screen-off alerts: if permission was granted before, silently
    // re-register/re-sync push on every load (expired subs stop push).
    ensurePushSubscription().catch(() => {});
    // King persistent login: rotate before the 1h access token dies,
    // on a timer and whenever the app/tab comes back to foreground.
    const keepAlive = () => { void ensureStaffSessionFresh().catch(() => {}); };
    keepAlive();
    const t = setInterval(keepAlive, 5 * 60_000);
    const onVis = () => { if (!document.hidden) keepAlive(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", keepAlive);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", keepAlive); };
  }, []);
  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try { localStorage.setItem("firoza-theme", next ? "dark" : "light"); } catch {}
  };

  // ---- auth guard ------------------------------------------------------------
  useEffect(() => {
    // King 2026-12-28 bar-bar logout: refresh token alive = logged in.
    if (path !== "/login" && !isGoogleCallback && !localStorage.getItem("firoza-admin-token")
        && !localStorage.getItem("firoza-admin-refresh-token")) router.push("/login");
    if (path !== "/login" && !isGoogleCallback) void ensureStaffSessionFresh().then(o => {
      if (o === "invalid" || o === "none") router.push("/login?expired=1");
    });
    // Operator typing a blocked URL goes back to Orders (server also blocks).
    try {
      const role = localStorage.getItem("firoza-admin-role");
      if (path !== "/login" && role && role !== "operator") router.push("/login");
    } catch {}
  }, [path, router]);

  // ---- operator persistent session (King) ----------------------------------
  // No idle logout: operator stays logged in across app/device restarts via
  // rotating refresh session. Manual logout revokes THIS device only.
  const secureLogout = useCallback(async () => {
    await logoutCurrentDevice();
    router.push("/login");
  }, [router]);
  // Offline security-alert queue flusher (King): queued screenshot alerts
  // are sent on load / back-online / visible until admin server confirms.
  useEffect(() => startSecurityQueueFlusher(), []);
  useEffect(() => startCallQueueFlusher(), []);

  // ---- operator privacy deterrent (King) -----------------------------------
  // A website cannot truly stop a phone screenshot or a photo taken with
  // another phone. Closest real protection on customer/ledger pages for
  // operators: (1) repeating watermark with operator name/email/time so any
  // photo is traceable, (2) blur when window loses focus / tab hidden,
  // (3) PrintScreen, Ctrl/Cmd+P, Ctrl/Cmd+S and print are blocked/blurred
  // and reported to admin (web notification + push + email, server-side).
  // King (2026-12-22, latest correction): watermark + black screen +
  // screenshot alert ONLY on Customers, Customer Ledger, Orders and
  // Marketing. Every other operator page (home/products/categories/
  // reminders) is free — no watermark. The alert names the webpage.
  const OPERATOR_PROTECTED = ["/customers", "/ledger", "/orders", "/marketing"];
  const normalizedPath = path === "/" ? "/" : path.replace(/\/+$/, "");
  const operatorSensitive = (me?.role === "operator"
    || (typeof window !== "undefined" && localStorage.getItem("firoza-admin-role") === "operator"))
    && OPERATOR_PROTECTED.some(p => normalizedPath === p || normalizedPath.startsWith(p + "/"));
  const pageName = (() => {
    const names: [string, string, string][] = [
      ["/orders", "অর্ডার", "Orders"], ["/customers", "কাস্টমার", "Customers"],
      ["/ledger", "কাস্টমার হিসাব", "Customer Ledger"], ["/marketing", "মার্কেটিং", "Marketing"],
      ["/products", "প্রোডাক্ট", "Products"], ["/categories", "ক্যাটাগরি", "Categories"],
      ["/reminders", "নোটিফিকেশন", "Notification"],
    ];
    if (path === "/") return L("অপারেটর হোম", "Operator Home");
    const hit = names.find(([p]) => path === p || path.startsWith(p + "/"));
    return hit ? L(hit[1], hit[2]) : path;
  })();
  const lastSecurityReport = useRef(0);
  useEffect(() => {
    if (!operatorSensitive) { setPrivacyBlur(false); return; }
    const tick = () => setPrivacyClock(fmtDateTime(new Date(), true));
    tick(); const clock = setInterval(tick, 30_000);
    const report = (event: string) => {
      const now = Date.now();
      if (now - lastSecurityReport.current < 20_000) return;
      lastSecurityReport.current = now;
      // Offline queue: persisted first, retried until server confirms —
      // internet off / sleeping server no longer loses the alert (King).
      enqueueSecurityReport(event, path, now);
    };
    // King (2026-12-22): operator phone screenshot alert/email was NOT
    // reaching admin. Root cause: Android screenshot fires no keyboard/
    // print event in a web page, and blur/visibility were deliberately
    // not reported (refresh used to email admin — King complained).
    // Best-effort detection now: a sudden blur/hidden on a high-security
    // page followed by a quick return (screenshot toolbar / capture
    // overlay pattern) is reported; refresh/navigation fires pagehide
    // first and cancels, so refresh never reports. Long absence (screen
    // lock / app switch) is not reported — content is black meanwhile.
    let interruptedAt = 0;
    let leaving = false;
    const interruptStart = () => { if (!interruptedAt) { interruptedAt = Date.now(); markPendingInterrupt(path); } };
    const interruptEnd = () => {
      if (!interruptedAt || leaving) { interruptedAt = 0; return; }
      const awayMs = Date.now() - interruptedAt;
      const startedAt = interruptedAt;
      interruptedAt = 0;
      clearPendingInterrupt();
      // Screenshot toolbar may stay up a while (share/edit) — 30s window.
      if (awayMs >= 100 && awayMs <= 30_000) { lastSecurityReport.current = 0; enqueueSecurityReport("blur", path, startedAt); }
    };
    let offTimer: any = null;
    const blackOn = (event?: string, holdMs = 0) => {
      if (offTimer) clearTimeout(offTimer);
      setPrivacyBlur(true);
      if (event) report(event);
      if (holdMs) offTimer = setTimeout(() => { if (!document.hidden && document.hasFocus()) setPrivacyBlur(false); }, holdMs);
    };
    const blurOn = () => { interruptStart(); blackOn(); };
    const blurOff = () => { interruptEnd(); if (offTimer) clearTimeout(offTimer); offTimer = setTimeout(() => setPrivacyBlur(false), 1200); };
    const onVis = () => { if (document.hidden) { interruptStart(); blackOn(); } else blurOff(); };
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const shotKey = e.key === "PrintScreen"
        || ((e.metaKey || e.ctrlKey) && e.shiftKey && ["s", "3", "4", "5"].includes(k))
        || (e.altKey && e.key === "PrintScreen");
      if (shotKey) { e.preventDefault(); blackOn("printscreen", 3000); return; }
      if ((e.ctrlKey || e.metaKey) && ["p", "s", "u"].includes(k)) {
        e.preventDefault(); blackOn(k === "p" ? "print" : "save", 3000); return;
      }
      if (e.key === "F12" || ((e.ctrlKey || e.metaKey) && e.shiftKey && ["i", "j", "c"].includes(k))) {
        e.preventDefault(); blackOn("devtools", 3000);
      }
    };
    const onCopy = (e: Event) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      e.preventDefault(); report("copy");
    };
    const onDrag = (e: Event) => e.preventDefault();
    const onMouseLeave = () => blackOn();
    const onMouseEnter = () => blurOff();
    const onPageHide = () => { leaving = true; interruptedAt = 0; clearPendingInterrupt(); blackOn(); }; // refresh/navigation must not report a crime
    const onBeforePrint = () => { setPrivacyBlur(true); report("print"); };
    const onAfterPrint = () => setPrivacyBlur(false);
    const onContext = (e: Event) => { e.preventDefault(); report("contextmenu"); };
    window.addEventListener("blur", blurOn);
    window.addEventListener("focus", blurOff);
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("mouseleave", onMouseLeave);
    document.addEventListener("mouseenter", onMouseEnter);
    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    document.addEventListener("dragstart", onDrag);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("keyup", onKey);
    window.addEventListener("keydown", onKey);
    window.addEventListener("beforeprint", onBeforePrint);
    window.addEventListener("afterprint", onAfterPrint);
    document.addEventListener("contextmenu", onContext);
    return () => {
      clearInterval(clock);
      if (offTimer) clearTimeout(offTimer);
      window.removeEventListener("blur", blurOn);
      window.removeEventListener("focus", blurOff);
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("mouseleave", onMouseLeave);
      document.removeEventListener("mouseenter", onMouseEnter);
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
      document.removeEventListener("dragstart", onDrag);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("beforeprint", onBeforePrint);
      window.removeEventListener("afterprint", onAfterPrint);
      document.removeEventListener("contextmenu", onContext);
    };
  }, [operatorSensitive, path]);

  // ---- sound + push auto-enable on tap (King) ------------------------------
  // Header/sidebar শব্দ/Push buttons removed — controls live in Settings +
  // Reminders only. Chrome keeps AudioContext suspended until a gesture, so
  // ANY tap/click/key auto-unlocks sound (restarting a silent alarm loud),
  // and the first tap also auto-asks push permission once per session.
  useEffect(() => {
    const autoEnable = () => {
      // Silent audio unlock only. Push permission is asked ONLY from the
      // explicit AlertControls button — auto-asking on the first tap after
      // a refresh popped a permission alert on every option click (King).
      if (!isAudioUnlocked()) unlockAudio(true).then(ok => { // silent: refresh/tap must not blip
        if (ok) {
          try { localStorage.setItem("firoza-sound-enabled", "1"); } catch {}
          if (isOrderAlarmRinging() && ringingForFreshOrder.current) { stopOrderAlarm(); startOrderAlarm(); }
        }
      }).catch(() => {});
    };
    window.addEventListener("pointerdown", autoEnable);
    window.addEventListener("touchend", autoEnable);
    window.addEventListener("keydown", autoEnable);
    const onVis = () => { if (!document.hidden && !isAudioUnlocked()) unlockAudio(true).catch(() => {}); }; // silent
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("pointerdown", autoEnable);
      window.removeEventListener("touchend", autoEnable);
      window.removeEventListener("keydown", autoEnable);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [pushToast, lang]);

  // ---- stock-out auto re-toast -------------------------------------------------
  const checkStockReminder = useCallback(() => {
    if (!stockReminderEnabled()) return; // King: off korle ar bajbe na
    const unreadStock = notifsRef.current.filter(n => isStockType(n.type) && !n.isRead);
    const now = Date.now();
    if (unreadStock.length === 0) { lastStockToastAt.current = now; return; }
    if (now - lastStockToastAt.current >= stockReminderMinutes() * 60_000) {
      lastStockToastAt.current = now;
      const outNames = unreadStock.filter(n => isStockOutType(n.type)).map(n => n.productName).filter(Boolean).slice(0, 5).join(", ");
      const names = unreadStock.map(n => n.productName).filter(Boolean).slice(0, 5).join(", ");
      const body = outNames
        ? t("notif.stockOutBody", { names: outNames })
        : names
          ? t("notif.stockLowList", { names }) + (unreadStock.length > 5 ? t("notif.andMore", { count: unreadStock.length - 5 }) : "")
          : t("notif.stockUnread", { count: unreadStock.length });
      if (outNames) playStockOutAlarm(outNames); else playProductAddAlarm(names || undefined);
      pushToast({ kind: "stock", title: outNames ? t("notif.stockOutTitle") : t("notif.stockReminder"), body, href: "/products" });
      notifyBrowser(outNames ? t("notif.stockOutTitle") : t("notif.stockReminderBrowser"), body, "/products", "stock");
    }
  }, [pushToast, t]);

  // ---- notification polling (every 20s) -----------------------------------------
  const pollNotifications = useCallback(async () => {
    if (!localStorage.getItem("firoza-admin-token")) return;
    if (pollInFlight.current) return; // concurrent polls caused refresh re-ring
    pollInFlight.current = true;
    try { await pollNotificationsInner(); } finally { pollInFlight.current = false; }
  }, [pushToast, checkStockReminder, t]);
  const pollNotificationsInner = useCallback(async () => {
    let list: Notif[] = [];
    let notifsOk = false;
    try {
      const d = await api("/api/notifications");
      const arr = Array.isArray(d?.data) ? d.data : Array.isArray(d) ? d : d?.data?.notifications || [];
      list = arr.map((n: any) => normalizeNotif(n, t)).map((n: Notif) =>
        localReadIds.current.has(n.id) ? { ...n, isRead: true } : n);
      notifsOk = true;
    } catch {
      list = notifsRef.current; // notifications down: still check pending orders below so alarm rings
    }
    const fresh = list.filter(n => !seenIds.current.has(n.id));
    list.forEach(n => seenIds.current.add(n.id));
    notifsRef.current = list;
    setNotifs(list);
    // King: one staff accepts -> other staff alarm/toast off for that order.
    const resolvedOrders = new Set(list.filter((n: any) => n.resolved && n.orderNumber).map((n: any) => n.orderNumber));
    if (resolvedOrders.size) setToasts(prev => prev.filter(t => !(t.kind === "order" && t.orderNumber && resolvedOrders.has(t.orderNumber))));
    checkStockReminder();
    // King: ring keeps ringing until order is accepted/confirmed, BUT a
    // page refresh must not re-ring for orders that already alarmed on this
    // device. Remember alarmed pending order IDs in localStorage: only a
    // pending order never alarmed before starts the sound. The banner still
    // shows for any pending order (below), so nothing is hidden — refresh
    // just stays silent for old pending orders.
    try {
      const od = await api("/api/admin/orders?status=Pending");
      const pending = Array.isArray(od?.data) ? od.data : [];
      setPendingOrders(pending);
      const KEY = "firoza-alarmed-order-ids";
      let alarmedIds = new Set<string>();
      try { alarmedIds = new Set(JSON.parse(localStorage.getItem(KEY) || "[]")); } catch {}
      const pendingIds = pending.map((o: any) => String(o._id));
      // prune IDs no longer pending (accepted/cancelled) so storage stays small
      alarmedIds = new Set(Array.from(alarmedIds).filter(id => pendingIds.includes(id)));
      const isFirstPendingFetch = seenPendingIds.current === null;
      if (isFirstPendingFetch) {
        seenPendingIds.current = new Set(pendingIds);
        baselinePendingAt.current = pending.reduce((m: number, o: any) =>
          Math.max(m, Date.parse(o.createdAt || "") || 0), 0);
      }
      const freshPending = isFirstPendingFetch ? []
        : pending.filter((o: any) => !seenPendingIds.current!.has(String(o._id))
            && (Date.parse(o.createdAt || "") || 0) > (baselinePendingAt.current ?? 0));
      pendingIds.forEach((id: string) => seenPendingIds.current!.add(id));
      if (pending.length > 0) {
        setAlarmInfo(pending.map((o: any) =>
          `${o.orderNumber} • ${o.guestName || o.address?.fullName || ""} • ${taka(o.total)}`).join("  |  "));
      }
      if (isFirstPendingFetch) {
        // Refresh of an already-alarmed order stays silent (King), BUT an
        // order that arrived while admin was closed/backgrounded and was
        // never alarmed on this device must ring when admin opens — that
        // was King's "order dile alarm pai na". Recent (<=60 min) +
        // never-alarmed only, so old pending orders never storm on load.
        const recentUnalarmed = pending.filter((o: any) => {
          const age = Date.now() - (Date.parse(o.createdAt || "") || 0);
          return !alarmedIds.has(String(o._id)) && age >= -5 * 60_000 && age <= 60 * 60_000;
        });
        pending.forEach((o: any) => alarmedIds.add(String(o._id)));
        if (recentUnalarmed.length > 0) {
          ringingForFreshOrder.current = true;
          if (!isOrderAlarmRinging()) startOrderAlarm();
        } else {
          ringingForFreshOrder.current = false;
          stopOrderAlarm();
        }
      } else if (freshPending.length > 0) {
        freshPending.forEach((o: any) => alarmedIds.add(String(o._id)));
        ringingForFreshOrder.current = true;
        if (!isOrderAlarmRinging()) startOrderAlarm();
      } else if (pending.length === 0) {
        ringingForFreshOrder.current = false;
        stopOrderAlarm();
      }
      try { localStorage.setItem(KEY, JSON.stringify(Array.from(alarmedIds))); } catch {}
    } catch {}
    // King refresh-sound fix: baseline is consumed ONLY by a successful
    // notifications fetch. If the first fetch failed (cold server), the old
    // code consumed firstPoll anyway, so every old unread stock/order
    // notification arrived "fresh" on the next poll / option tap and rang.
    if (firstPoll.current) {
      if (notifsOk) {
        firstPoll.current = false;
        baselineNotifAt.current = list.reduce((m, n) =>
          Math.max(m, Date.parse(n.createdAt || "") || 0), 0);
      }
      return; // no alarm storm on load
    }
    // Refresh rule: an old notification surfacing later (50-item window
    // shifting, cold-server race) must never toast/ring — only items
    // created after the load baseline alert.
    const freshUnread = fresh.filter(n => !n.isRead
      && (Date.parse(n.createdAt || "") || 0) > (baselineNotifAt.current ?? 0));
    if (freshUnread.length === 0) return;
    setBellShake(s => s + 1);
    // King double-sound fix: ek batch-e ekta-i sound (highest priority),
    // baki gula sudhu toast. Eki order er order/cancel/activity eksathe
    // ashle-o ek sound — claimEventSound 60s dedupe kore.
    let sounded = false;
    const priority = (n: Notif) => n.category === "security" ? 0
      : n.type === "new-order" || n.type === "order-assigned" ? 1
      : n.category === "cancel" ? 2 : n.category === "return" ? 3
      : isStockType(n.type) ? 4 : n.category === "bug" ? 5
      : n.category === "reminder" ? 6 : n.category === "payment" ? 7 : 8;
    const batch = freshUnread.slice(0, 5).sort((a, b) => priority(a) - priority(b));
    const claim = (n: Notif) => {
      if (sounded) return false;
      const key = n.orderNumber ? `order:${n.orderNumber}:${priority(n) <= 2 ? "order-event" : n.type}` : `notif:${n.id}`;
      if (!claimEventSound(key)) return false;
      sounded = true; return true;
    };
    batch.forEach(n => {
      if (n.category === "security") {
        const crime = isCriminalNotification(n.type, n.title);
        if (claim(n)) { if (crime) playCrimeAlarm(); else playSecurityAlarm(); }
        const title = crime ? "🚨 ক্রিমিনাল পাওয়া গেছে!" : `🚨 ${n.title}`;
        pushToast({ kind: "security", title, body: n.message || n.title, href: "/", ttl: 0 });
        notifyBrowser(title, n.message || n.title, "/", "security");
      } else if (n.category === "payment" || n.category === "return" || n.category === "cancel") {
        // Separate categories: payment = soft info bell, return = return
        // voice, cancel = Soft Descending + cancel voice. None of them
        // may ring the Royal new-order alarm.
        if (n.category === "cancel") { ringingForFreshOrder.current = false; stopOrderAlarm(); }
        if (claim(n)) {
          if (n.category === "cancel") playCancelSound();
          else if (n.category === "return") playReturnSound();
          else playPaymentSound();
        }
        pushToast({ kind: n.category, title: n.category === "cancel" ? "❌ " + n.title : n.title, body: n.message || n.title, href: n.href, orderNumber: n.orderNumber });
        notifyBrowser(n.title, n.message || n.title, n.href, n.category);
      } else if (n.type.includes("order")) {
        // Sound is handled by the pending-order check above (only for orders
        // never alarmed on this device) — ringing here too would re-ring on
        // refresh/old orders. Toast + browser notification still fire.
        const bits = [
          n.orderNumber ? t("notif.orderNo", { number: n.orderNumber }) : "",
          n.total != null ? taka(n.total) : "",
          n.message,
        ].filter(Boolean).join(" • ");
        setAlarmInfo(bits || n.title);
        const isCancel = n.type.includes("cancel");
        const isNewOrder = n.type === "new-order" || n.type === "order-assigned" || n.type === "order";
        if (isCancel) {
          // Cancel-e repeat new-order alarm na (King: 2 sound eksathe) —
          // ringing alarm bondho + ekta matro beep.
          ringingForFreshOrder.current = false;
          stopOrderAlarm();
          if (claim(n)) playCancelSound();
        } else if (isNewOrder) {
          // Backup: pending fetch fail holeo fresh order ring korbe.
          ringingForFreshOrder.current = true;
          if (claim(n) && !isOrderAlarmRinging()) startOrderAlarm();
        } else if (claim(n)) playInfoBeep(); // status/refund: ek beep
        pushToast({ kind: "order", title: n.type.includes("cancel") ? "❌ " + n.title : isNewOrder ? "🛒 " + t("notif.newOrderArrived") : n.title, body: bits || n.title, href: "/orders", ttl: n.type.includes("cancel") ? undefined : 0, orderNumber: n.orderNumber });
        notifyBrowser(isNewOrder ? "🛒 " + t("notif.newOrderBrowser") : n.title, bits || n.title, "/orders", isNewOrder ? "order" : "info");
      } else if (isStockType(n.type)) {
        const body = n.productName
          ? `${n.productName}${n.message ? " — " + n.message : ""}`
          : n.message || n.title;
        const out = isStockOutType(n.type);
        if (claim(n)) {
          if (out) playStockOutAlarm(n.productName || undefined);
          else playProductAddAlarm(n.productName || undefined);
        }
        const title = out ? t("notif.stockOutTitle") : n.title;
        const outBody = out && n.productName ? t("notif.stockOutBody", { names: n.productName }) : body;
        pushToast({ kind: "stock", title, body: outBody, href: "/products" });
        notifyBrowser("📦 " + title, outBody, "/products", "stock");
      } else if (n.category === "bug") {
        if (claim(n)) playBugAlarm();
      } else if (n.category === "reminder") {
        if (claim(n)) playReminderAlarm(n.title);
        pushToast({ kind: "reminder", title: `⏰ ${n.title}`, body: n.message, href: "/reminders" });
        notifyBrowser(`⏰ ${n.title}`, n.message || "পণ্য যুক্ত করতে হবে", "/reminders", "reminder");
      } else {
        if (claim(n)) playInfoBeep();
        pushToast({ kind: "info", title: n.title, body: n.message, href: n.href });
        notifyBrowser(n.title, n.message, n.href, "info");
      }
    });
  }, [pushToast, checkStockReminder, t]);

  useEffect(() => {
    if (path === "/login" || isGoogleCallback) return;
    pollNotifications();
    // Poll even when tab is backgrounded (browser may throttle, but skipping
    // hid new orders until return — King got no alarm). Also poll instantly
    // when admin comes back to the tab.
    const t = setInterval(() => { pollNotifications(); }, 10_000);
    const onVis = () => { if (!document.hidden) pollNotifications(); };
    const onSwMsg = (e: MessageEvent) => { if (e.data?.type === "firoza-stop-alarm") stopAllAlarms(); if (e.data?.type === "firoza-order-resolved") { stopAllAlarms(); pollNotifications(); } };
    try { navigator.serviceWorker?.addEventListener("message", onSwMsg); } catch {}
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onVis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("focus", onVis);
      try { navigator.serviceWorker?.removeEventListener("message", onSwMsg); } catch {} };
  }, [path, pollNotifications]);

  const markRead = useCallback((id: string, isRead = true) => {
    if (isRead) localReadIds.current.add(id); else localReadIds.current.delete(id);
    const prevList = notifsRef.current;
    setNotifs(prev => {
      const next = prev.map(n => (n.id === id ? { ...n, isRead } : n));
      notifsRef.current = next;
      return next;
    });
    api(`/api/notifications/${id}/read`, { method: "PATCH", body: JSON.stringify({ isRead }) })
      .catch(() => { notifsRef.current = prevList; setNotifs(prevList); });
  }, []);
  const deleteNotif = useCallback((id: string) => {
    const prevList = notifsRef.current;
    const next = prevList.filter(n => n.id !== id);
    notifsRef.current = next; setNotifs(next);
    api(`/api/notifications/${id}`, { method: "DELETE" })
      .catch(() => { notifsRef.current = prevList; setNotifs(prevList); });
  }, []);
  const markAllRead = useCallback(() => {
    const prevList = notifsRef.current;
    prevList.forEach(n => localReadIds.current.add(n.id));
    const next = prevList.map(n => ({ ...n, isRead: true }));
    notifsRef.current = next; setNotifs(next);
    api("/api/notifications/read-all", { method: "POST" })
      .catch(() => { notifsRef.current = prevList; setNotifs(prevList); });
  }, []);

  // ---- reminders timer (check every 30s) -----------------------------------------
  const checkReminders = useCallback(async () => {
    if (!localStorage.getItem("firoza-admin-token")) return;
    if (reminderInFlight.current) return;
    reminderInFlight.current = true;
    try { await checkRemindersInner(); } finally { reminderInFlight.current = false; }
  }, [pushToast, checkStockReminder, t]);
  const checkRemindersInner = useCallback(async () => {
    checkStockReminder();
    const { reminders } = await fetchReminders();
    const now = Date.now();
    if (firstReminderCheck.current) {
      // Refresh/load: don't ring reminders already due; start their clock now.
      firstReminderCheck.current = false;
      reminders.forEach(r => firedAt.current.set(r.id, now));
      return;
    }
    // A reminder ID first seen later (server was cold on first check, so it
    // only appears now) is also seeded silently — it was due before this
    // page load, so refresh must not ring it. It rings after its interval.
    let seededNew = false;
    for (const r of reminders) if (!firedAt.current.has(r.id)) { firedAt.current.set(r.id, now); seededNew = true; }
    if (seededNew && reminders.every(r => firedAt.current?.get(r.id) === now)) return;
    for (const r of reminders) {
      if (!r.isActive) continue;
      const localFired = firedAt.current?.get(r.id) || 0;
      const due = Math.max(dueAt(r), localFired ? localFired + intervalMs(r) : 0);
      if (now < due) continue;
      firedAt.current.set(r.id, now);
      if (/product|stock|প্রোডাক্ট|পণ্য|মজুদ/i.test(`${r.title} ${r.message}`)) playProductAddAlarm();
      else playReminderAlarm(r.title);
      pushToast({ kind: "reminder", title: `⏰ ${r.title}`, body: r.message || undefined, href: "/reminders" });
      notifyBrowser(`⏰ ${r.title}`, r.message || "পণ্য যুক্ত করতে হবে", "/reminders", "reminder");
      if (r.local) {
        saveLocalReminders(loadLocalReminders().map(x =>
          x.id === r.id ? { ...x, lastFiredAt: new Date(now).toISOString(), nextFireAt: null } : x));
      }
      // Server reminders fire server-side (screen-off push scheduler);
      // calling /fire here too would double-push. Local toast only.
    }
  }, [pushToast, checkStockReminder, t]);

  useEffect(() => {
    if (path === "/login" || isGoogleCallback) return;
    checkReminders();
    const t = setInterval(() => { if (!document.hidden) checkReminders(); }, 30_000);
    const onChanged = () => checkReminders();
    window.addEventListener("firoza-reminders-changed", onChanged);
    return () => { clearInterval(t); window.removeEventListener("firoza-reminders-changed", onChanged); };
  }, [path, checkReminders]);

  // Hooks must run on EVERY render incl. /login — this badge effect was
  // below the /login early return, so signing in changed the hook count
  // and React crashed with error #310 (King screenshot 2026-12-26).
  const unread = notifs.filter(n => !n.isRead).length;
  useEffect(() => { try { const nav: any = navigator;
    if (unread > 0) nav.setAppBadge?.(unread); else nav.clearAppBadge?.(); } catch {} }, [unread]);

  if (path === "/login") return (
    <>
      <div className="fixed top-[124px] right-3 z-50"><LangToggle /></div>
      {children}
    </>
  );

  const acceptPendingOrders = async () => {
    setAccepting(true);
    try {
      for (const o of pendingOrders)
        await api(`/api/admin/orders/${o._id}/status`, { method: "PATCH", body: JSON.stringify({ status: "Confirmed" }) });
      ringingForFreshOrder.current = false;
      stopOrderAlarm();
      try { localStorage.removeItem("firoza-alarmed-order-ids"); } catch {}
      setPendingOrders([]);
      notifsRef.current.filter(n => n.type.includes("order") && !n.isRead).forEach(n => markRead(n.id));
      pushToast({ kind: "info", title: L("অর্ডার গ্রহণ/নিশ্চিত হয়েছে — অ্যালার্ম বন্ধ", "Order accepted/confirmed — alarm off"), href: "/orders" });
      router.push("/orders");
    } catch (e: any) {
      pushToast({ kind: "info", title: e.message });
    } finally { setAccepting(false); }
  };

  const themeBtn = (withLabel: boolean) => (
    <button onClick={toggleTheme} aria-label={t("shell.toggleTheme")} title={dark ? t("shell.lightMode") : t("shell.darkMode")}
      className={`flex items-center gap-3 rounded-xl font-medium hover:bg-purple-50 shrink-0 ${withLabel ? "w-full px-3 py-2.5" : "min-h-11 min-w-11 justify-center px-2 py-2"}`}>
      {dark ? <Sun size={18} /> : <Moon size={18} />}
      {withLabel && (dark ? t("shell.lightMode") : t("shell.darkMode"))}
    </button>
  );

  const bell = (align: "left" | "right") => (
    <BellDropdown notifs={notifs} unread={unread} align={align} shakeKey={bellShake}
      onMarkRead={markRead} onMarkAll={markAllRead} onDelete={deleteNotif}
      onNavigate={(href) => { setOpen(false); router.push(href); }} />
  );

  const side = (
    <div className="p-4 flex flex-col min-h-full">
      <div className="flex items-start justify-between gap-2 mb-6">
        <div className="flex items-center gap-2.5 leading-none">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-purple-50 shadow-sm"><ColorIcon kind="orders" size={36} /></span>
          <span><span className="text-2xl font-black grad-text">FIROZA</span>
          <span className="block text-[10px] tracking-[0.2em] font-bold text-slate-500">{t("shell.tagline")}</span></span>
        </div>
        {bell("left")}
      </div>
      <GlobalSearch onNavigate={(href) => { setOpen(false); router.push(href); }} />
      <nav aria-label={L("প্রধান মেনু", "Main menu")} className="space-y-1">
        {(() => { let role = ""; try { role = localStorage.getItem("firoza-admin-role") || ""; } catch {}
          return role === "operator" ? (
            <Link href="/" onClick={() => setOpen(false)} aria-current={path === "/" ? "page" : undefined}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-xl font-black ${path === "/" ? "grad text-white shadow" : "bg-purple-50 text-purple-800"}`}>
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-purple-700 shadow-sm"><AppIcon kind="briefcase" size={18} /></span> {L("অপারেটর প্যানেল", "Operator Panel")}
            </Link>) : null; })()}
        {NAV.filter(([, href]) => {
          // King: operator power = everything except Dashboard/Statement/Settings/Coupons.
          let role = ""; try { role = localStorage.getItem("firoza-admin-role") || ""; } catch {}
          return true;
        }).map(([labelKey, href, Icon]) => (
          <Link key={href} href={href} onClick={() => setOpen(false)} aria-current={(path === href || (href !== "/" && path.startsWith(href + "/"))) ? "page" : undefined}
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl font-medium ${(path === href || (href !== "/" && path.startsWith(href + "/"))) ? "grad text-white shadow" : "hover:bg-purple-50"}`}>
            <span className="grid place-items-center w-9 h-9 rounded-xl bg-white shadow-sm shrink-0"><ColorIcon kind={iconKindForHref(href)} size={30} /></span> {t(labelKey)}
            {href === "/orders" && unread > 0 && (
              <span className="ml-auto bg-red-500 text-white text-[11px] font-black px-2 py-0.5 rounded-full">{unread}</span>
            )}
          </Link>
        ))}
        <Link href="/coupon-abuse" onClick={() => setOpen(false)} aria-current={path.startsWith("/coupon-abuse") ? "page" : undefined}
          className={`flex items-center gap-3 px-3 py-2.5 rounded-xl font-medium ${path.startsWith("/coupon-abuse") ? "grad text-white shadow" : "hover:bg-purple-50"}`}>
          <span className="grid place-items-center w-9 h-9 rounded-xl bg-white shadow-sm shrink-0"><ColorIcon kind="coupons" size={30} /></span> {L("কুপন অপব্যবহার", "Coupon Abuse")}
        </Link>
      </nav>
      <div className="mt-auto pt-6 space-y-2">
        {me && (
          <label className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-purple-50 cursor-pointer" title={L("প্রোফাইল ছবি বদলাতে চাপুন", "Tap to change profile picture")}>
            {me.avatar
              ? <img decoding="async" loading="lazy" src={optimizedImage(me.avatar, 192)} alt="" className="w-10 h-10 shrink-0 rounded-full object-cover" />
              : <span className="w-10 h-10 shrink-0 rounded-full grad text-white font-black flex items-center justify-center">{String(me.name || "A")[0]?.toUpperCase()}</span>}
            <span className="min-w-0">
              <b className="block truncate text-sm">{me.name}</b>
              <span className="flex items-center gap-1 text-[11px] text-slate-500 truncate">{me.role === "operator" ? L("অপারেটর", "Operator") : me.role} • <span className="truncate">{me.email}</span> <AppIcon kind="camera" size={12} /></span>
            </span>
            <input type="file" accept="image/*" className="sr-only absolute opacity-0 pointer-events-none" onChange={e => { const f = e.target.files?.[0]; if (f) uploadMyPic(f); e.target.value = ""; }} />
          </label>
        )}
        <button type="button" disabled aria-disabled="true"
          title={L("অপারেটর নিজের পাসওয়ার্ড বদলাতে পারবে না — অ্যাডমিন বদলাবে", "Operators cannot change their own password — admin controls it")}
          className="flex items-center gap-3 px-3 py-2.5 rounded-xl font-medium w-full text-slate-400 cursor-not-allowed">
          <AppIcon kind="lock" size={17} /> {L("পাসওয়ার্ড (অ্যাডমিন বদলাবে)", "Password (admin only)")}
        </button>
        <LangToggle full />
        {themeBtn(true)}
        <button onClick={() => { void secureLogout(); }}
          className="flex items-center gap-3 px-3 py-2.5 rounded-xl font-medium text-red-600 hover:bg-red-50 w-full"><LogOut size={18} /> {t("nav.logout")}</button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[240px_minmax(0,1fr)] overflow-x-clip">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-[100] focus:rounded-full focus:bg-purple-700 focus:px-4 focus:py-2.5 focus:font-black focus:text-white">{L("মূল অংশে যান", "Skip to main content")}</a>
      <aside className="hidden lg:block bg-white shadow-sm sticky top-0 h-screen overflow-y-auto">{side}</aside>
      <div className="min-w-0">
        <header className="lg:hidden sticky top-0 z-50 bg-white shadow-md px-3 sm:px-4 h-[116px] transform-gpu">
          <div className="h-[60px] flex items-center gap-1 sm:gap-2">
            <button onClick={() => setOpen(!open)} aria-label={t("shell.menu")} aria-expanded={open} className="grid min-h-11 min-w-11 shrink-0 place-items-center p-2 -ml-1 rounded-full hover:bg-purple-50 active:bg-purple-100">{open ? <X /> : <Menu />}</button>
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-purple-50 shadow-sm"><ColorIcon kind="orders" size={30} /></span><b className="grad-text text-base sm:text-xl whitespace-nowrap truncate min-w-0">{L("FIROZA অপারেটর", "FIROZA OPERATOR")}</b>
            <div className="ml-auto flex items-center gap-0.5 sm:gap-1 shrink-0">
              <LangToggle />
              {bell("right")}
              {themeBtn(false)}
            </div>
          </div>
          <div className="h-[56px] pb-2">
            <GlobalSearch compact onNavigate={(href) => { setOpen(false); router.push(href); }} />
          </div>
        </header>
      <NotificationPermissionBanner />
        {open && <div className="lg:hidden fixed inset-x-0 top-[116px] bottom-[calc(64px+env(safe-area-inset-bottom))] z-40 bg-white shadow-xl overflow-y-auto">{side}</div>}
        <main id="main-content" tabIndex={-1} className={`p-3 sm:p-5 lg:p-7 pb-28 lg:pb-7 max-w-[1400px] mx-auto w-full min-w-0 ${operatorSensitive ? "operator-sensitive select-none" : ""} ${privacyBlur ? "blur-2xl brightness-0 saturate-0" : ""}`}>{children}</main>
      </div>

      {operatorSensitive && (
        <div aria-hidden data-operator-watermark="customers-ledger-orders-marketing-only" className="fixed inset-0 z-[65] pointer-events-none overflow-hidden print:hidden">
          {/* King: ONLY one watermark, roaming all over the screen
              (corners, side middles, centre). */}
          <span className="firoza-wm-corner firoza-wm-top absolute left-2 top-2 z-10 rounded-md bg-purple-950/40 text-white/90 px-1.5 py-0.5 text-[8px] sm:text-[9px] font-semibold leading-tight break-all shadow-sm text-left">
            <AppIcon kind="lock" size={9} className="inline-block align-[-1px]" /> {me?.name || "Operator"} • <AppIcon kind="file" size={9} className="inline-block align-[-1px]" /> {pageName}<br />ID: {String(me?.id || me?._id || "").slice(-8).toUpperCase()} • {me?.email || ""}<br />{privacyClock}
          </span>
          {privacyBlur && (
            <div className="fixed inset-0 z-[999] bg-black grid place-items-center p-6">
              {/* King: black screen hole watermark RED hobe — one big red
                  watermark (name + ID + email + time) on the black screen,
                  so a capture of the black screen still identifies who. */}
              <div className="text-center max-w-full">
                <p className="inline-block rounded-2xl border-2 border-red-600/70 bg-red-950/40 px-5 py-4 text-red-500 font-black leading-relaxed break-all shadow-[0_0_40px_rgba(220,38,38,0.35)]">
                  <span className="flex items-center justify-center gap-2 text-2xl sm:text-3xl"><AppIcon kind="lock" size={26} /> {me?.name || "Operator"}</span>
                  <span className="mt-1 flex items-center justify-center gap-2 text-lg sm:text-xl"><AppIcon kind="file" size={20} /> {pageName} ({path})</span>
                  <span className="block text-base sm:text-lg mt-1">ID: {String(me?.id || me?._id || "").slice(-8).toUpperCase()} • {me?.email || ""}</span>
                  <span className="block text-sm sm:text-base mt-1">{privacyClock}</span>
                </p>
                <p className="text-red-500 text-center font-black text-lg leading-relaxed mt-5">
                  <span className="inline-flex items-center gap-2"><AppIcon kind="siren" size={20} /> {L("গোপন তথ্য — স্ক্রিনশট/প্রিন্টের চেষ্টা অ্যাডমিনকে জানানো হবে", "Private info — screenshot/print attempts are reported to admin")}</span>
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Pending-order banner: sound rings only for orders never alarmed on
          this device; after a refresh old pending orders show silently. */}
      {(alarmRinging || (pendingOrders.length > 0 && pendingBannerDismissed !== pendingOrders.map((o: any) => o._id).join(","))) && (
        <div role="alert" className="fixed z-[70] top-[124px] left-3 right-3 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-[520px] max-w-full">
          <div className={`bg-red-600 text-white rounded-3xl shadow-2xl p-4 ${alarmRinging ? "animate-pulse" : ""}`}>
            <p className="flex items-center gap-2 font-black text-lg leading-snug"><AppIcon kind="bellRing" size={21} /> {t("notif.newOrderArrived")}</p>
            {alarmInfo && <p className="text-sm mt-1 break-words">{alarmInfo}</p>}
            <div className="flex flex-wrap gap-2 mt-3">
              {!audioUnlocked && (
                <button onClick={async () => { const ok = await unlockAudio(false); setAudioUnlocked(ok); try { localStorage.setItem("firoza-sound-enabled", "1"); } catch {} if (ok && pendingOrders.length > 0) { ringingForFreshOrder.current = true; stopOrderAlarm(); startOrderAlarm(); } }}
                  className="inline-flex items-center gap-2 bg-yellow-300 text-red-800 font-black px-5 py-2.5 rounded-full animate-pulse">
                  <AppIcon kind="volume" size={16} /> {L("শব্দ চালু করুন — জোরে অ্যালার্ম বাজবে", "Enable sound — loud alarm will ring")}
                </button>
              )}
              <button disabled={accepting} onClick={acceptPendingOrders}
                className="inline-flex items-center gap-2 bg-white text-red-700 font-black px-5 py-2.5 rounded-full disabled:opacity-50">
                <AppIcon kind="checkCircle" size={16} /> {accepting ? L("গ্রহণ হচ্ছে…", "Accepting…") : L(`অর্ডার গ্রহণ/নিশ্চিত করুন (${pendingOrders.length}) — অ্যালার্ম বন্ধ হবে`, `Accept/Confirm order (${pendingOrders.length}) — alarm will stop`)}
              </button>
              <button onClick={() => router.push("/orders")}
                className="inline-flex items-center gap-2 bg-red-800 text-white font-black px-5 py-2.5 rounded-full border-2 border-white/60">
                <AppIcon kind="bag" size={16} /> {t("shell.view")}{alarmRinging ? L(" (অ্যালার্ম বাজতেই থাকবে)", " (alarm keeps ringing)") : ""}
              </button>
              {!alarmRinging && <button onClick={() => setPendingBannerDismissed(pendingOrders.map((o: any) => o._id).join(","))}
                className="inline-flex items-center gap-2 bg-white/20 text-white font-black px-4 py-2.5 rounded-full">{L("বন্ধ করুন", "Dismiss")}</button>}
            </div>
          </div>
        </div>
      )}


      {/* King: operator user-friendly — big mobile bottom quick nav, same as
          admin, so daily jobs are one thumb-tap away. */}
      <nav aria-label={L("দ্রুত মেনু", "Quick menu")}
        className="lg:hidden fixed bottom-0 inset-x-0 z-[55] bg-white transform-gpu will-change-transform border-t shadow-[0_-6px_24px_rgba(109,40,217,0.14)] print:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div className="grid grid-cols-5">
          {([
            ["home", L("হোম", "Home"), "/", 0],
            ["orders", L("অর্ডার", "Orders"), "/orders", pendingOrders.length],
            ["products", L("প্রোডাক্ট", "Products"), "/products", 0],
            ["customers", L("কাস্টমার", "Customers"), "/customers", 0],
          ] as [ColorIconKind, string, string, number][]).map(([icon, label, href, badge]) => {
            const active = href === "/" ? path === "/" : path.startsWith(href);
            return (
              <Link key={href} href={href} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined}
                className={`relative flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-black ${active ? "text-purple-700" : "text-slate-500"}`}>
                <ColorIcon kind={icon} size={30} className={active ? "scale-110" : "opacity-90"} />
                {label}
                {badge > 0 && <span className="absolute top-1 right-[22%] bg-red-500 text-white text-[10px] font-black min-w-[18px] h-[18px] px-1 rounded-full grid place-items-center animate-pulse">{badge > 99 ? "99+" : badge}</span>}
                {active && <span className="absolute top-0 h-1 w-10 rounded-full grad" />}
              </Link>
            );
          })}
          <button onClick={() => setOpen(o => !o)} aria-expanded={open}
            className={`relative flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-black ${open ? "text-purple-700" : "text-slate-500"}`}>
            <ColorIcon kind="menu" size={30} className={open ? "scale-110" : "opacity-90"} />
            {L("সব মেনু", "Menu")}
            {unread > 0 && <span className="absolute top-1 right-[22%] bg-red-500 text-white text-[10px] font-black min-w-[18px] h-[18px] px-1 rounded-full grid place-items-center">{unread > 99 ? "99+" : unread}</span>}
          </button>
        </div>
      </nav>

      {/* in-app toasts */}
      <div aria-live="polite" className="fixed z-[60] bottom-24 lg:bottom-4 right-4 left-4 sm:left-auto sm:w-96 space-y-2 pointer-events-none max-h-[55vh] overflow-y-auto overscroll-contain">
        {toasts.map(toast => (
          <div key={toast.id} onClick={() => stopAllAlarms()}
            className={`toast-in pointer-events-auto bg-white rounded-2xl shadow-xl border-l-8 p-3 flex gap-2.5 items-start ${
              toast.kind === "bug" ? "border-orange-600 bg-orange-50" : toast.kind === "security" ? "border-red-600 bg-red-50" : toast.kind === "order" ? "border-pink-500" : toast.kind === "payment" ? "border-emerald-500" : toast.kind === "return" ? "border-rose-500" : toast.kind === "cancel" ? "border-slate-500" : toast.kind === "reminder" ? "border-blue-500" : toast.kind === "stock" ? "border-amber-500" : "border-purple-500"}`}>
            <div className="min-w-0 flex-1">
              <p className="font-black leading-snug break-words">{toast.title}</p>
              {toast.body && <p className="text-sm text-slate-600 mt-0.5 break-words line-clamp-3">{toast.body}</p>}
              {toast.href && (
                <Link href={toast.href} onClick={() => { stopAllAlarms(); setToasts(prev => prev.filter(x => x.id !== toast.id)); }}
                  className="mt-1.5 inline-flex items-center gap-1 text-sm font-black text-purple-700">{t("shell.view")} <AppIcon kind="next" size={14} /></Link>
              )}
            </div>
            <button aria-label={t("shell.dismiss")} onClick={() => { stopAllAlarms(); setToasts(prev => prev.filter(x => x.id !== toast.id)); }}
              className="-mr-1 -mt-1 grid min-h-10 min-w-10 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-purple-50"><X size={16} /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

function BellDropdown({ notifs, unread, align, shakeKey, onMarkRead, onMarkAll, onDelete, onNavigate }: {
  notifs: Notif[]; unread: number; align: "left" | "right"; shakeKey: number;
  onMarkRead: (id: string, isRead?: boolean) => void; onMarkAll: () => void;
  onDelete: (id: string) => void; onNavigate: (href: string) => void;
}) {
  const { t, lang } = useLang();
  const [openDrop, setOpenDrop] = useState(false);
  const [visible, setVisible] = useState(30);
  useEffect(() => {
    if (!openDrop) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpenDrop(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [openDrop]);
  return (
    <div className="relative">
      <button onClick={() => setOpenDrop(o => !o)} aria-label={t("notif.title")} aria-expanded={openDrop} aria-haspopup="true"
        className="relative grid min-h-11 min-w-11 place-items-center p-2 rounded-xl hover:bg-purple-50 shrink-0">
        <span key={shakeKey} className={shakeKey ? "bell-shake inline-block" : "inline-block"}>
          <Bell size={20} />
        </span>
        {unread > 0 && (
          <span className="absolute -top-0.5 -right-0.5 bg-red-500 text-white text-[10px] font-black min-w-[18px] h-[18px] px-1 rounded-full grid place-items-center">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
      {openDrop && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpenDrop(false)} />
          {/* fixed (not absolute): at 360px the header bell is not at the screen
              edge, and the sidebar copy would be clipped by the aside scroll area */}
          <div className={`fixed z-[58] left-3 right-3 max-h-[calc(100dvh-9rem)] flex flex-col top-[7.5rem] sm:left-auto sm:right-4 sm:w-80 bg-white rounded-2xl shadow-xl border overflow-hidden ${align === "left" ? "lg:left-[15.5rem] lg:right-auto lg:top-4" : ""}`}>
            <div className="flex items-center gap-2 px-4 py-3 border-b">
              <b>{t("notif.title")}</b>
              {unread > 0 && <span className="bg-red-500 text-white text-[11px] font-black px-2 py-0.5 rounded-full">{t("notif.new", { count: unread })}</span>}
              {unread > 0 && (
                <button onClick={onMarkAll} className="ml-auto text-xs font-bold text-purple-700 flex items-center gap-1">
                  <Check size={13} /> {t("notif.markAllRead")}
                </button>
              )}
            </div>
            <div className="overflow-y-auto min-h-0">
              {notifs.length === 0 && <p className="p-5 text-center text-sm text-slate-400">{t("notif.empty")}</p>}
              {notifs.slice(0, visible).map(n => (
                <div key={n.id}
                  className={`w-full px-4 py-3 border-b last:border-0 hover:bg-purple-50 ${n.isRead ? "opacity-60" : ""}`}>
                  <span className="flex items-start gap-2">
                    <button type="button" onClick={() => { onMarkRead(n.id); setOpenDrop(false); onNavigate(n.href); }}
                      className="flex min-w-0 flex-1 items-start gap-2 text-left">
                    <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-purple-50 text-purple-600">
                      <AppIcon kind={n.type.includes("order") ? "bellRing" : isStockType(n.type) ? "warning" : "bell"} size={16} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`inline-block text-[11px] font-black px-2 py-0.5 rounded-full mb-1 ${NOTIF_CATEGORY_META[n.category].bg} ${NOTIF_CATEGORY_META[n.category].color}`}>{notifLabelFor(n.type, n.title, n.category, lang !== "en")}</span>
                      <span className={`block text-sm leading-snug ${n.isRead ? "" : "font-black"}`}>{n.title}</span>
                      {(n.productName || n.message) && (
                        <span className="block text-xs text-slate-500 mt-0.5 break-words">
                          {n.productName ? `${n.productName}${n.message ? " — " : ""}` : ""}{n.message}
                        </span>
                      )}
                      {n.createdAt && (
                        <span className="block text-[11px] text-slate-400 mt-0.5">
                          {fmtDateTime(n.createdAt)}
                        </span>
                      )}
                    </span>
                    </button>
                    <span className="flex flex-col items-center gap-1 shrink-0">
                      {!n.isRead && <span className="w-2.5 h-2.5 rounded-full bg-red-500 mt-1.5" />}
                      <button type="button" aria-label={n.isRead ? (lang === "en" ? "Mark unread" : "অপঠিত করুন") : (lang === "en" ? "Mark read" : "পঠিত করুন")}
                        onClick={(e) => { e.stopPropagation(); onMarkRead(n.id, !n.isRead); }}
                        className="grid min-h-9 min-w-9 place-items-center px-1.5 py-0.5 rounded-lg bg-purple-50 text-purple-700 font-bold"><AppIcon kind={n.isRead ? "undo" : "check"} size={12} /></button>
                      <button type="button" aria-label={lang === "en" ? "Delete notification" : "বিজ্ঞপ্তি মুছুন"}
                        onClick={(e) => { e.stopPropagation(); onDelete(n.id); }}
                        className="grid min-h-9 min-w-9 place-items-center px-1.5 py-0.5 rounded-lg bg-red-50 text-red-600 font-bold"><AppIcon kind="x" size={12} /></button>
                    </span>
                  </span>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-3 px-4 py-2.5 border-t text-xs font-bold">
              {notifs.length > visible && (
                <button onClick={() => setVisible(v => v + 30)} className="text-purple-700">
                  {lang === "en" ? "Show more" : "আরো দেখুন"} ({notifs.length - visible})
                </button>)}
              <button onClick={() => { setOpenDrop(false); onNavigate("/support"); }} className="inline-flex items-center gap-1 text-purple-700">
                <AppIcon kind="support" size={14} /> {lang === "en" ? "Support" : "অভিযোগ"}
              </button>
              <button onClick={() => { setOpenDrop(false); onNavigate("/reminders"); }} className="ml-auto inline-flex items-center gap-1 text-purple-700">
                <AppIcon kind="settings" size={14} /> {lang === "en" ? "Alert settings" : "অ্যালার্ট সেটিংস"}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
