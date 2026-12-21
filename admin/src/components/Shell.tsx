"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  LayoutDashboard, Package, ShoppingBag, Layers, LogOut, Menu, X,
  Moon, Sun, Bell, AlarmClock, Volume2, Check, Users, Settings, Search, BarChart3,
} from "lucide-react";
import { api, taka } from "@/lib/api";
import { useLang, LangToggle, type TFunc, type TKey } from "@/lib/i18n";
import {
  playOrderAlarm, startOrderAlarm, stopOrderAlarm, isOrderAlarmRinging, playReminderBeep, playBeep, playProductAddAlarm, playStockOutAlarm, unlockAudio, isAudioUnlocked,
  requestNotificationPermission, notifyBrowser, refreshAlarmSound, type ToastPayload,
} from "@/lib/alerts";
import { enablePush, currentPushSubscription, ensurePushSubscription, pushSupported } from "@/lib/push";
import {
  fetchReminders, dueAt, intervalMs, loadLocalReminders, saveLocalReminders,
  stockReminderMinutes,
} from "@/lib/reminders";

export const Reveal = ({ children, delay = 0, className }: any) => (
  <motion.div className={className} initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }}
    viewport={{ once: true, margin: "-40px" }} transition={{ duration: 0.5, delay }}>{children}</motion.div>
);

const NAV: [TKey, string, any][] = [
  ["nav.dashboard", "/", LayoutDashboard],
  ["nav.products", "/products", Package],
  ["nav.orders", "/orders", ShoppingBag],
  ["nav.customers", "/customers", Users],
  ["nav.ledger", "/ledger", ShoppingBag],
  ["nav.statement", "/statement", BarChart3],
  ["nav.categories", "/categories", Layers],
  ["nav.coupons", "/coupons", ShoppingBag],
  ["nav.reminders", "/reminders", AlarmClock],
  ["nav.marketing", "/marketing", BarChart3],
  ["nav.settings", "/settings", Settings],
];

// ---- notification shape (tolerant of server field naming) -------------------
interface Notif {
  id: string; type: string; title: string; message: string;
  isRead: boolean; createdAt?: string; productName?: string;
  orderNumber?: string; total?: number; href: string;
}
function normalizeNotif(n: any, t: TFunc): Notif {
  const type = String(n.type || n.kind || n.category || "").toLowerCase();
  const meta = n.meta || n.data || n.metadata || {};
  const productName = n.productName || n.product?.name || meta.productName || meta.product?.name ||
    // Server stock titles: "🔴 Stock শেষ: {name}" / "🟠 Low stock: {name} ({n} বাকি)"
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
    title: n.title || (isOrder ? t("notif.newOrder") : isStock ? t("notif.stockWarning") : t("notif.title")),
    message: n.message || n.body || n.description || "",
    isRead: n.isRead ?? n.read ?? !!n.readAt,
    createdAt: n.createdAt,
    productName,
    orderNumber,
    total: total != null ? Number(total) : undefined,
    href: n.link || n.href || (isOrder ? "/orders" : isStock ? "/products" : "/"),
  };
}
const isStockType = (t: string) => t.includes("stock");
const isStockOutType = (t: string) => t.includes("stock-out") || t.includes("out-of-stock") || t.includes("out_of_stock");

interface Toast extends ToastPayload { id: number }


// ---- global admin search: product / order / customer from any page --------
function GlobalSearch({ onNavigate }: { onNavigate: (href: string) => void }) {
  const { t } = useLang();
  const bn = (t as any)("nav.products") !== "Products";
  const [q, setQ] = useState("");
  const [res, setRes] = useState<any>(null);
  const [openDrop, setOpenDrop] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) { setRes(null); return; }
    const id = setTimeout(() => {
      api("/api/admin/search?q=" + encodeURIComponent(q.trim()))
        .then(d => { setRes(d.data); setOpenDrop(true); }).catch(() => setRes(null));
    }, 300);
    return () => clearTimeout(id);
  }, [q]);
  const go = (href: string) => { setOpenDrop(false); setQ(""); onNavigate(href); };
  const row = "w-full text-left px-3 py-2.5 hover:bg-purple-50 border-b last:border-0 block";
  return (
    <div className="relative mb-4">
      <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
      <input value={q} onChange={e => setQ(e.target.value)} onFocus={() => res && setOpenDrop(true)}
        placeholder={bn ? "🔍 প্রোডাক্ট / অর্ডার / কাস্টমার খুঁজুন…" : "🔍 Search product / order / customer…"}
        className="w-full border-2 border-purple-200 rounded-full pl-9 pr-3 py-2.5 text-sm outline-none focus:border-purple-500 bg-white min-w-0" />
      {openDrop && res && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpenDrop(false)} />
          <div className="absolute z-50 left-0 right-0 top-full mt-1 bg-white rounded-2xl shadow-xl border max-h-[65vh] overflow-y-auto min-w-[260px]">
            {res.products?.length > 0 && <p className="px-3 pt-2.5 text-[11px] font-black text-slate-400">📦 {bn ? "প্রোডাক্ট — চাপলেই এডিট" : "PRODUCTS — tap to edit"}</p>}
            {res.products?.map((x: any) => (
              <button key={x.id} className={row} onClick={() => go(`/products?edit=${x.id}&search=${encodeURIComponent(x.name)}`)}>
                <span className="flex items-center gap-2 min-w-0">
                  {x.image ? <img src={x.image} alt="" className="w-9 h-9 rounded-lg object-cover border shrink-0" /> : <span className="text-xl shrink-0">📦</span>}
                  <span className="min-w-0 flex-1">
                    <b className="block text-sm break-words">{x.name}</b>
                    <span className="block text-xs text-slate-500">{taka(x.effectivePrice)}{x.discountPrice ? ` (আগে ${taka(x.price)})` : ""} • স্টক {x.availableStock}{x.sku ? ` • ${x.sku}` : ""}</span>
                  </span>
                  <span className="text-xs font-black text-purple-700 shrink-0">✏️ {bn ? "ঠিক করুন" : "Edit"}</span>
                </span>
              </button>
            ))}
            {res.orders?.length > 0 && <p className="px-3 pt-2.5 text-[11px] font-black text-slate-400">🛍️ {bn ? "অর্ডার" : "ORDERS"}</p>}
            {res.orders?.map((x: any) => (
              <button key={x.id} className={row} onClick={() => go(`/orders?search=${encodeURIComponent(x.orderNumber)}`)}>
                <b className="text-sm">{x.orderNumber}</b>
                <span className="block text-xs text-slate-500">{x.customer} {x.phone} • {taka(x.total)} • {x.status} • {x.paymentStatus}</span>
              </button>
            ))}
            {res.customers?.length > 0 && <p className="px-3 pt-2.5 text-[11px] font-black text-slate-400">👥 {bn ? "কাস্টমার" : "CUSTOMERS"}</p>}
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
  const { t } = useLang();
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [pushOn, setPushOn] = useState(false);
  const [notifs, setNotifs] = useState<Notif[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [bellShake, setBellShake] = useState(0);
  const [alarmRinging, setAlarmRinging] = useState(false);
  const [alarmInfo, setAlarmInfo] = useState("");
  const [pendingOrders, setPendingOrders] = useState<any[]>([]);
  const [accepting, setAccepting] = useState(false);

  const seenIds = useRef<Set<string>>(new Set());
  const firstPoll = useRef(true);
  const pollInFlight = useRef(false);
  const reminderInFlight = useRef(false);
  // Definitive refresh rule: an order created before this page load can
  // NEVER ring on this load, no matter poll races / storage / language
  // re-renders. Only orders placed after load ring until accepted.
  const pageLoadedAt = useRef(Date.now());
  const firstReminderCheck = useRef(true);
  const localReadIds = useRef<Set<string>>(new Set());
  const notifsRef = useRef<Notif[]>([]);
  const lastStockToastAt = useRef<number | null>(null);
  const firedAt = useRef<Map<string, number>>(new Map());
  const toastSeq = useRef(0);

  const pushToast = useCallback((t: ToastPayload) => {
    const id = ++toastSeq.current;
    setToasts(prev => [...prev.slice(-4), { ...t, id }]);
    const ttl = t.ttl ?? (t.kind === "order" ? 20000 : 12000);
    if (ttl > 0) setTimeout(() => setToasts(prev => prev.filter(x => x.id !== id)), ttl);
  }, []);

  useEffect(() => {
    const onAlarm = (e: Event) => setAlarmRinging(!!(e as CustomEvent).detail?.ringing);
    window.addEventListener("firoza-order-alarm", onAlarm);
    return () => window.removeEventListener("firoza-order-alarm", onAlarm);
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
    setSoundOn(localStorage.getItem("firoza-sound-enabled") === "1");
    refreshAlarmSound().catch(() => {}); // custom alarm choice from server
    // Screen-off alerts: if permission was granted before, silently
    // re-register/re-sync push on every load (expired subs stop push).
    ensurePushSubscription().then(ok => setPushOn(ok)).catch(() => {
      currentPushSubscription().then(sub => setPushOn(!!sub)).catch(() => {});
    });
  }, []);
  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try { localStorage.setItem("firoza-theme", next ? "dark" : "light"); } catch {}
  };

  // ---- auth guard ------------------------------------------------------------
  useEffect(() => {
    if (path !== "/login" && !localStorage.getItem("firoza-admin-token")) router.push("/login");
  }, [path, router]);

  // ---- sound unlock ------------------------------------------------------------
  // ROOT CAUSE of King's silent alarm: Chrome/Android keeps AudioContext
  // "suspended" until a user gesture; beeps scheduled while suspended are
  // dropped silently. The old unlock button hid in the (closed) mobile
  // sidebar, and auto-unlock only ran if sound had been enabled before.
  // Fix: track real audio state, unlock on ANY tap/click/key, and show a
  // big "শব্দ চালু করুন" button in the alarm banner + mobile header while locked.
  useEffect(() => {
    const onState = (e: Event) => setAudioUnlocked(!!(e as CustomEvent).detail?.unlocked);
    window.addEventListener("firoza-audio-state", onState);
    setAudioUnlocked(isAudioUnlocked());
    return () => window.removeEventListener("firoza-audio-state", onState);
  }, []);

  const enableSound = async () => {
    const ok = await unlockAudio();
    const perm = await requestNotificationPermission();
    setAudioUnlocked(ok);
    if (ok) {
      try { localStorage.setItem("firoza-sound-enabled", "1"); } catch {}
      setSoundOn(true);
      // If an order alarm is already ringing silently, restart it LOUD now.
      if (isOrderAlarmRinging()) { stopOrderAlarm(); startOrderAlarm(); }
    }
    pushToast({
      kind: "info",
      title: ok ? t("shell.soundOnTitle") : t("shell.soundTryTitle"),
      body: perm === "granted"
        ? t("shell.soundBodyGranted")
        : perm === "denied"
          ? t("shell.soundBodyDenied")
          : t("shell.soundBodyDefault"),
    });
  };
  // Any gesture anywhere unlocks audio (not only if enabled before, not once).
  useEffect(() => {
    const unlock = () => { if (!isAudioUnlocked()) unlockAudio().then(ok => { if (ok) setSoundOn(true); }); };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("touchend", unlock);
    window.addEventListener("keydown", unlock);
    const onVis = () => { if (!document.hidden) unlock(); };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("touchend", unlock);
      window.removeEventListener("keydown", unlock);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  // ---- stock-out auto re-toast -------------------------------------------------
  const checkStockReminder = useCallback(() => {
    const unreadStock = notifsRef.current.filter(n => isStockType(n.type) && !n.isRead);
    if (unreadStock.length === 0) { lastStockToastAt.current = null; return; }
    const now = Date.now();
    if (lastStockToastAt.current === null) { lastStockToastAt.current = now; return; }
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
      notifyBrowser(outNames ? t("notif.stockOutTitle") : t("notif.stockReminderBrowser"), body, "/products");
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
    try {
      const d = await api("/api/notifications");
      const arr = Array.isArray(d?.data) ? d.data : Array.isArray(d) ? d : d?.data?.notifications || [];
      list = arr.map((n: any) => normalizeNotif(n, t)).map((n: Notif) =>
        localReadIds.current.has(n.id) ? { ...n, isRead: true } : n);
    } catch {
      list = notifsRef.current; // notifications down: still check pending orders below so alarm rings
    }
    const fresh = list.filter(n => !seenIds.current.has(n.id));
    list.forEach(n => seenIds.current.add(n.id));
    notifsRef.current = list;
    setNotifs(list);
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
      const freshPending = pending.filter((o: any) =>
        !alarmedIds.has(String(o._id)) && +new Date(o.createdAt || 0) > pageLoadedAt.current);
      if (pending.length > 0) {
        setAlarmInfo(pending.map((o: any) =>
          `${o.orderNumber} • ${o.guestName || o.address?.fullName || ""} • ${taka(o.total)}`).join("  |  "));
      }
      if (firstPoll.current) {
        // Refresh/load: NEVER ring for orders already pending at load,
        // regardless of localStorage (cleared storage, new browser, etc.).
        // Seed them as seen; only orders arriving AFTER load will ring.
        pending.forEach((o: any) => alarmedIds.add(String(o._id)));
        stopOrderAlarm();
      } else if (freshPending.length > 0) {
        freshPending.forEach((o: any) => alarmedIds.add(String(o._id)));
        if (!isOrderAlarmRinging()) startOrderAlarm();
      } else if (pending.length === 0) {
        stopOrderAlarm();
      }
      try { localStorage.setItem(KEY, JSON.stringify(Array.from(alarmedIds))); } catch {}
    } catch {}
    if (firstPoll.current) { firstPoll.current = false; return; } // no alarm storm on load
    const freshUnread = fresh.filter(n => !n.isRead);
    if (freshUnread.length === 0) return;
    setBellShake(s => s + 1);
    let stockAlarmed = false;
    freshUnread.slice(0, 5).forEach(n => {
      if (n.type.includes("order")) {
        // Sound is handled by the pending-order check above (only for orders
        // never alarmed on this device) — ringing here too would re-ring on
        // refresh/old orders. Toast + browser notification still fire.
        const bits = [
          n.orderNumber ? t("notif.orderNo", { number: n.orderNumber }) : "",
          n.total != null ? taka(n.total) : "",
          n.message,
        ].filter(Boolean).join(" • ");
        setAlarmInfo(bits || n.title);
        pushToast({ kind: "order", title: t("notif.newOrderArrived"), body: bits || n.title, href: "/orders", ttl: 0 });
        notifyBrowser(t("notif.newOrderBrowser"), bits || n.title, "/orders");
      } else if (isStockType(n.type)) {
        const body = n.productName
          ? `${n.productName}${n.message ? " — " + n.message : ""}`
          : n.message || n.title;
        const out = isStockOutType(n.type);
        if (!stockAlarmed) {
          if (out) playStockOutAlarm(n.productName || undefined);
          else playProductAddAlarm(n.productName || undefined);
          stockAlarmed = true;
        }
        const title = out ? t("notif.stockOutTitle") : n.title;
        const outBody = out && n.productName ? t("notif.stockOutBody", { names: n.productName }) : body;
        pushToast({ kind: "stock", title, body: outBody, href: "/products" });
        notifyBrowser(title, outBody, "/products");
      } else {
        pushToast({ kind: "info", title: n.title, body: n.message, href: n.href });
        notifyBrowser(n.title, n.message, n.href);
      }
    });
  }, [pushToast, checkStockReminder, t]);

  useEffect(() => {
    if (path === "/login") return;
    pollNotifications();
    const t = setInterval(pollNotifications, 20_000);
    return () => clearInterval(t);
  }, [path, pollNotifications]);

  const markRead = useCallback((id: string) => {
    localReadIds.current.add(id);
    setNotifs(prev => {
      const next = prev.map(n => (n.id === id ? { ...n, isRead: true } : n));
      notifsRef.current = next;
      return next;
    });
    api(`/api/notifications/${id}/read`, { method: "PATCH" }).catch(() => {});
  }, []);

  const markAllRead = useCallback(() => {
    notifsRef.current.filter(n => !n.isRead).forEach(n => markRead(n.id));
  }, [markRead]);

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
    for (const r of reminders) {
      if (!r.isActive) continue;
      const localFired = firedAt.current.get(r.id) || 0;
      const due = Math.max(dueAt(r), localFired ? localFired + intervalMs(r) : 0);
      if (now < due) continue;
      firedAt.current.set(r.id, now);
      if (/product|stock|প্রোডাক্ট|পণ্য|মজুদ/i.test(`${r.title} ${r.message}`)) playProductAddAlarm();
      else playReminderBeep();
      pushToast({ kind: "reminder", title: `⏰ ${r.title}`, body: r.message || undefined, href: "/reminders" });
      notifyBrowser(`⏰ ${r.title}`, r.message || t("notif.reminderFallback"), "/reminders");
      if (r.local) {
        saveLocalReminders(loadLocalReminders().map(x =>
          x.id === r.id ? { ...x, lastFiredAt: new Date(now).toISOString(), nextFireAt: null } : x));
      }
      // Server reminders fire server-side (screen-off push scheduler);
      // calling /fire here too would double-push. Local toast only.
    }
  }, [pushToast, checkStockReminder, t]);

  useEffect(() => {
    if (path === "/login") return;
    checkReminders();
    const t = setInterval(checkReminders, 30_000);
    const onChanged = () => checkReminders();
    window.addEventListener("firoza-reminders-changed", onChanged);
    return () => { clearInterval(t); window.removeEventListener("firoza-reminders-changed", onChanged); };
  }, [path, checkReminders]);

  if (path === "/login") return (
    <>
      <div className="fixed top-3 right-3 z-50"><LangToggle /></div>
      {children}
    </>
  );

  const unread = notifs.filter(n => !n.isRead).length;

  const acceptPendingOrders = async () => {
    setAccepting(true);
    try {
      for (const o of pendingOrders)
        await api(`/api/admin/orders/${o._id}/status`, { method: "PATCH", body: JSON.stringify({ status: "Confirmed" }) });
      stopOrderAlarm();
      try { localStorage.removeItem("firoza-alarmed-order-ids"); } catch {}
      setPendingOrders([]);
      markAllRead();
      pushToast({ kind: "info", title: "✅ অর্ডার Accept/Confirm হয়েছে — অ্যালার্ম বন্ধ", href: "/orders" });
      router.push("/orders");
    } catch (e: any) {
      pushToast({ kind: "info", title: "❌ " + e.message });
    } finally { setAccepting(false); }
  };

  const themeBtn = (withLabel: boolean) => (
    <button onClick={toggleTheme} aria-label={t("shell.toggleTheme")} title={dark ? t("shell.lightMode") : t("shell.darkMode")}
      className={`flex items-center gap-3 rounded-xl font-medium hover:bg-purple-50 shrink-0 ${withLabel ? "w-full px-3 py-2.5" : "px-2 py-2"}`}>
      {dark ? <Sun size={18} /> : <Moon size={18} />}
      {withLabel && (dark ? t("shell.lightMode") : t("shell.darkMode"))}
    </button>
  );

  const bell = (align: "left" | "right") => (
    <BellDropdown notifs={notifs} unread={unread} align={align} shakeKey={bellShake}
      onMarkRead={markRead} onMarkAll={markAllRead}
      onNavigate={(href) => { setOpen(false); router.push(href); }} />
  );

  const side = (
    <div className="p-4 flex flex-col min-h-full">
      <div className="flex items-start justify-between gap-2 mb-6">
        <div className="leading-none">
          <span className="text-2xl font-black grad-text">FIROZA</span>
          <span className="block text-[10px] tracking-[0.2em] font-bold text-slate-500">{t("shell.tagline")}</span>
        </div>
        {bell("left")}
      </div>
      <GlobalSearch onNavigate={(href) => { setOpen(false); router.push(href); }} />
      <nav className="space-y-1">
        {NAV.map(([labelKey, href, Icon]) => (
          <Link key={href} href={href} onClick={() => setOpen(false)}
            className={`flex items-center gap-3 px-3 py-2.5 rounded-xl font-medium ${(path === href || (href !== "/" && path.startsWith(href + "/"))) ? "grad text-white shadow" : "hover:bg-purple-50"}`}>
            <Icon size={18} /> {t(labelKey)}
            {href === "/orders" && unread > 0 && (
              <span className="ml-auto bg-red-500 text-white text-[11px] font-black px-2 py-0.5 rounded-full">{unread}</span>
            )}
          </Link>
        ))}
      </nav>
      <div className="mt-auto pt-6 space-y-2">
        <LangToggle full />
        <button onClick={enableSound}
          className={`flex items-center gap-2 px-3 py-2.5 rounded-xl font-bold w-full text-sm leading-snug text-left ${soundOn ? "bg-purple-50 text-purple-700" : "grad text-white shadow"}`}>
          <Volume2 size={18} /> {soundOn ? t("shell.soundOnTest") : t("shell.soundEnable")}
        </button>
        <button onClick={async () => {
            const r = await enablePush();
            setPushOn(r.ok);
            pushToast({ kind: "info", title: r.ok ? "📲 Push চালু" : "📲 Push", body: r.message });
            if (r.ok) api("/api/admin/push/test", { method: "POST" }).catch(() => {});
          }}
          className={`flex items-center gap-2 px-3 py-2.5 rounded-xl font-bold w-full text-sm leading-snug text-left ${pushOn ? "bg-green-50 text-green-700" : "bg-red-600 text-white shadow"}`}>
          📲 {pushOn ? "Push চালু আছে — টেস্ট পাঠান" : "Push চালু করুন (ওয়েবসাইটের বাইরেও অ্যালার্ম)"}
        </button>
        {themeBtn(true)}
        <button onClick={() => { localStorage.removeItem("firoza-admin-token"); router.push("/login"); }}
          className="flex items-center gap-3 px-3 py-2.5 rounded-xl font-medium text-red-600 hover:bg-red-50 w-full"><LogOut size={18} /> {t("nav.logout")}</button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[240px_1fr] overflow-x-clip">
      <aside className="hidden lg:block bg-white shadow-sm sticky top-0 h-screen overflow-y-auto">{side}</aside>
      <div className="min-w-0">
        <header className="lg:hidden sticky top-0 z-40 bg-white shadow-sm px-3 sm:px-4 py-3 flex items-center gap-1 sm:gap-2">
          <button onClick={() => setOpen(!open)} aria-label={t("shell.menu")} className="shrink-0 p-1">{open ? <X /> : <Menu />}</button>
          <b className="grad-text text-base sm:text-xl whitespace-nowrap truncate min-w-0">FIROZA ADMIN</b>
          <div className="ml-auto flex items-center gap-0.5 sm:gap-1 shrink-0">
            {!audioUnlocked && (
              <button onClick={enableSound} aria-label="শব্দ চালু করুন"
                className="bg-red-600 text-white font-black text-xs px-3 py-2 rounded-full shadow animate-pulse whitespace-nowrap">
                🔊 শব্দ চালু করুন
              </button>
            )}
            {!pushOn && (
              <button onClick={async () => {
                  const r = await enablePush(); setPushOn(r.ok);
                  pushToast({ kind: "info", title: r.ok ? "📲 Push চালু" : "📲 Push", body: r.message });
                  if (r.ok) api("/api/admin/push/test", { method: "POST" }).catch(() => {});
                }} aria-label="Push চালু করুন"
                className="bg-purple-700 text-white font-black text-xs px-3 py-2 rounded-full shadow whitespace-nowrap">
                📲 Push চালু
              </button>
            )}
            <LangToggle />
            {bell("right")}
            {themeBtn(false)}
          </div>
        </header>
        {open && <div className="lg:hidden bg-white shadow">{side}</div>}
        <main className="p-3 sm:p-5 lg:p-7 max-w-[1400px] mx-auto w-full min-w-0">{children}</main>
      </div>

      {/* Pending-order banner: sound rings only for orders never alarmed on
          this device; after a refresh old pending orders show silently. */}
      {(alarmRinging || pendingOrders.length > 0) && (
        <div className="fixed z-[70] top-3 left-3 right-3 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:w-[520px] max-w-full">
          <div className={`bg-red-600 text-white rounded-3xl shadow-2xl p-4 ${alarmRinging ? "animate-pulse" : ""}`}>
            <p className="font-black text-lg leading-snug">🔔🔔 {t("notif.newOrderArrived")}</p>
            {alarmInfo && <p className="text-sm mt-1 break-words">{alarmInfo}</p>}
            {alarmRinging && !audioUnlocked && (
              <button onClick={enableSound}
                className="mt-3 w-full bg-yellow-300 text-red-900 font-black text-lg px-5 py-3.5 rounded-full shadow-lg border-4 border-white animate-bounce">
                🔊 শব্দ চালু করুন — জোরে অ্যালার্ম বাজবে
              </button>
            )}
            <div className="flex flex-wrap gap-2 mt-3">
              <button disabled={accepting} onClick={acceptPendingOrders}
                className="bg-white text-red-700 font-black px-5 py-2.5 rounded-full disabled:opacity-50">
                ✅ {accepting ? "Accept হচ্ছে…" : `অর্ডার Accept/Confirm করুন (${pendingOrders.length}) — অ্যালার্ম বন্ধ হবে`}
              </button>
              <button onClick={() => router.push("/orders")}
                className="bg-red-800 text-white font-black px-5 py-2.5 rounded-full border-2 border-white/60">
                🛍️ {t("shell.view")}{alarmRinging ? " (অ্যালার্ম বাজতেই থাকবে)" : ""}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* in-app toasts */}
      <div className="fixed z-[60] bottom-4 right-4 left-4 sm:left-auto sm:w-96 space-y-2 pointer-events-none">
        {toasts.map(toast => (
          <div key={toast.id}
            className={`toast-in pointer-events-auto bg-white rounded-2xl shadow-xl border-l-8 p-3.5 flex gap-3 items-start ${
              toast.kind === "order" ? "border-pink-500" : toast.kind === "stock" ? "border-amber-500" : "border-purple-500"}`}>
            <div className="min-w-0 flex-1">
              <p className="font-black leading-snug break-words">{toast.title}</p>
              {toast.body && <p className="text-sm text-slate-600 mt-0.5 break-words">{toast.body}</p>}
              {toast.href && (
                <Link href={toast.href} onClick={() => setToasts(prev => prev.filter(x => x.id !== toast.id))}
                  className="inline-block mt-1.5 text-sm font-black text-purple-700">{t("shell.view")}</Link>
              )}
            </div>
            <button aria-label={t("shell.dismiss")} onClick={() => setToasts(prev => prev.filter(x => x.id !== toast.id))}
              className="text-slate-400 shrink-0"><X size={16} /></button>
          </div>
        ))}
      </div>
    </div>
  );
}

function BellDropdown({ notifs, unread, align, shakeKey, onMarkRead, onMarkAll, onNavigate }: {
  notifs: Notif[]; unread: number; align: "left" | "right"; shakeKey: number;
  onMarkRead: (id: string) => void; onMarkAll: () => void; onNavigate: (href: string) => void;
}) {
  const { t } = useLang();
  const [openDrop, setOpenDrop] = useState(false);
  return (
    <div className="relative">
      <button onClick={() => setOpenDrop(o => !o)} aria-label={t("notif.title")}
        className="relative p-2 rounded-xl hover:bg-purple-50 shrink-0">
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
          <div className={`fixed z-50 left-3 right-3 top-[4.25rem] sm:left-auto sm:right-4 sm:w-80 bg-white rounded-2xl shadow-xl border overflow-hidden ${align === "left" ? "lg:left-[15.5rem] lg:right-auto lg:top-4" : ""}`}>
            <div className="flex items-center gap-2 px-4 py-3 border-b">
              <b>{t("notif.title")}</b>
              {unread > 0 && <span className="bg-red-500 text-white text-[11px] font-black px-2 py-0.5 rounded-full">{t("notif.new", { count: unread })}</span>}
              {unread > 0 && (
                <button onClick={onMarkAll} className="ml-auto text-xs font-bold text-purple-700 flex items-center gap-1">
                  <Check size={13} /> {t("notif.markAllRead")}
                </button>
              )}
            </div>
            <div className="max-h-[60vh] overflow-y-auto">
              {notifs.length === 0 && <p className="p-5 text-center text-sm text-slate-400">{t("notif.empty")}</p>}
              {notifs.slice(0, 30).map(n => (
                <button key={n.id}
                  onClick={() => { onMarkRead(n.id); setOpenDrop(false); onNavigate(n.href); }}
                  className={`w-full text-left px-4 py-3 border-b last:border-0 hover:bg-purple-50 ${n.isRead ? "opacity-60" : ""}`}>
                  <span className="flex items-start gap-2">
                    <span className="text-base leading-none mt-0.5">
                      {n.type.includes("order") ? "🛎️" : isStockType(n.type) ? "⚠️" : "🔔"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block text-sm leading-snug ${n.isRead ? "" : "font-black"}`}>{n.title}</span>
                      {(n.productName || n.message) && (
                        <span className="block text-xs text-slate-500 mt-0.5 break-words">
                          {n.productName ? `${n.productName}${n.message ? " — " : ""}` : ""}{n.message}
                        </span>
                      )}
                      {n.createdAt && (
                        <span className="block text-[11px] text-slate-400 mt-0.5">
                          {new Date(n.createdAt).toLocaleString()}
                        </span>
                      )}
                    </span>
                    {!n.isRead && <span className="w-2.5 h-2.5 rounded-full bg-red-500 shrink-0 mt-1.5" />}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
