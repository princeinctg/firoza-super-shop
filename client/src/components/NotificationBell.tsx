"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, API, localizeMessage, timeoutSignal, token, fmtDate, fmtDateTime } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { Bell, X, Flame, Truck, Package, Sparkles, LayoutGrid, ShoppingBag, BellRing, CircleCheck } from "lucide-react";
import { optimizedImage } from "@/lib/image";
import { setAppBadge, showNativeNotification } from "@/lib/push";

// Daraz-style notifications (King): logged-in customers get the
// authenticated feed — server decides eligibility from registration time,
// so a new signup never receives old notifications (active campaigns
// excepted). Guests get active campaigns + broadcasts published after
// their first visit. Polls every 15s for near real-time updates.
const FIRST_SEEN_KEY = "firoza-notifications-first-seen";
const GUEST_STATE_KEY = "firoza-notifications-guest-state";
const POLL_MS = 15_000;
const CATS = ["all", "products", "offers", "mega", "orders", "delivery"] as const;

type Notif = { id: string; title: string; message?: string; category: string;
  link?: string; image?: string; price?: number; oldPrice?: number;
  discountPercent?: number; expiresAt?: string; isRead: boolean; createdAt?: string };

function normalize(d: any): Notif[] {
  const list = Array.isArray(d) ? d : d?.data || [];
  if (!Array.isArray(list)) return [];
  return list.map((n: any) => ({
    id: String(n._id || n.id),
    title: localizeMessage(n.title || n.message || ""),
    message: n.title ? localizeMessage(n.message || "") || undefined : undefined,
    category: n.category || (n.type === "offer" ? "offers" : n.type === "order" || n.type === "payment" ? "orders" : "products"),
    // Only same-site paths are navigable; a stored external/javascript:
    // link must never become a clickable href.
    link: (typeof n.link === "string" && /^\/(?!\/)/.test(n.link) && !n.link.includes("\\")) ? n.link : undefined,
    image: n.image || undefined,
    price: n.price, oldPrice: n.oldPrice, discountPercent: n.discountPercent,
    expiresAt: n.expiresAt, isRead: !!n.isRead,
    createdAt: n.publishAt || n.createdAt,
  }));
}
const iconOf = (c: string) => c === "mega" ? Sparkles : c === "offers" ? Flame
  : c === "delivery" ? Truck : c === "orders" ? Package : c === "all" ? LayoutGrid : ShoppingBag;
function CatIcon({ c, size = 14 }: { c: string; size?: number }) {
  const Icon = iconOf(c);
  return <Icon size={size} className="shrink-0" aria-hidden="true" />;
}

export default function NotificationBell() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [items, setItems] = useState<Notif[]>([]);
  const [open, setOpen] = useState(false);
  const [cat, setCat] = useState<string>("all");
  const [toast, setToast] = useState<Notif[] | null>(null);
  const [perm, setPerm] = useState<string>("unsupported");
  const [loading, setLoading] = useState(false);
  const knownIds = useRef<Set<string> | null>(null);
  const polling = useRef(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const guestState = () => {
    try { return JSON.parse(localStorage.getItem(GUEST_STATE_KEY) || "{}"); } catch { return {}; }
  };
  const saveGuestState = (s: any) => { try { localStorage.setItem(GUEST_STATE_KEY, JSON.stringify(s)); } catch {} };

  const poll = useCallback(async () => {
    if (polling.current) return; // 15s poll + focus + open must not stack
    polling.current = true;
    try {
      let list: Notif[];
      if (token()) {
        list = normalize(await api("/api/notifications"));
      } else {
        let first = 0;
        try {
          first = Number(localStorage.getItem(FIRST_SEEN_KEY) || 0);
          if (!first) { first = Date.now(); localStorage.setItem(FIRST_SEEN_KEY, String(first)); }
        } catch { first = Date.now(); }
        const timer = timeoutSignal(15_000);
        const r = await fetch(`${API}/api/notifications/public?since=${new Date(first).toISOString()}`,
          { signal: timer.signal }).finally(() => timer.done());
        if (!r.ok) return;
        const st = guestState();
        list = normalize(await r.json().catch(() => null))
          .filter(n => !(st.deleted || []).includes(n.id))
          .map(n => ({ ...n, isRead: (st.read || []).includes(n.id) }));
      }
      if (knownIds.current !== null) {
        const fresh = list.filter(n => !knownIds.current!.has(n.id) && !n.isRead);
        if (fresh.length) {
          setToast(fresh);
          if ("Notification" in window && Notification.permission === "granted")
            try { navigator.vibrate?.([300, 120, 300]); } catch {}
          fresh.slice(0, 3).forEach(n => {
            // APK: real Android notification via native bridge (WebView
            // has no Web Push). Browser/PWA: local Notification.
            if (!showNativeNotification(n.title, n.message || "Firoza Super Shop", n.link || "/orders", n.category)) {
              try { new Notification(n.title, { body: n.message || "Firoza Super Shop" }); } catch {}
            }
          });
        }
      }
      knownIds.current = new Set(list.map(n => n.id));
      setItems(list);
      setAppBadge(list.filter(n => !n.isRead).length);
    } catch { /* offline / backend waking — retry next poll */ }
    finally { polling.current = false; }
  }, []);
  // Re-localize titles/messages when the language toggle flips.
  useEffect(() => { knownIds.current = null; poll(); }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) setPerm(Notification.permission);
    poll();
    const id = setInterval(() => { if (!document.hidden) poll(); }, POLL_MS);
    const onVis = () => { if (document.visibilityState === "visible") poll(); };
    const onUser = () => { knownIds.current = null; poll(); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("firoza-user", onUser);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("firoza-user", onUser); };
  }, [poll]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (!wrapRef.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const unread = items.filter(n => !n.isRead).length;
  const shown = cat === "all" ? items : items.filter(n => n.category === cat);

  const setRead = async (n: Notif, isRead: boolean) => {
    setItems(prev => prev.map(x => x.id === n.id ? { ...x, isRead } : x));
    try {
      if (token()) await api(`/api/notifications/${n.id}/read`, { method: "PATCH", body: JSON.stringify({ isRead }) });
      else {
        const st = guestState(); const read = new Set(st.read || []);
        isRead ? read.add(n.id) : read.delete(n.id);
        saveGuestState({ ...st, read: Array.from(read) });
      }
    } catch { poll(); }
  };
  const remove = async (n: Notif) => {
    setItems(prev => prev.filter(x => x.id !== n.id));
    try {
      if (token()) await api(`/api/notifications/${n.id}`, { method: "DELETE" });
      else { const st = guestState(); saveGuestState({ ...st, deleted: [...(st.deleted || []), n.id] }); }
    } catch { poll(); }
  };
  const markAll = async () => {
    setItems(prev => prev.map(x => ({ ...x, isRead: true })));
    try {
      if (token()) await api("/api/notifications/read-all", { method: "POST" });
      else { const st = guestState(); saveGuestState({ ...st, read: Array.from(new Set([...(st.read || []), ...items.map(n => n.id)])) }); }
    } catch { poll(); }
  };
  const askPermission = async () => {
    if (!("Notification" in window)) return;
    try { setPerm(await Notification.requestPermission()); } catch {}
  };
  const catLabel = (c: string) => ({
    all: L("সব", "All"), products: L("পণ্য", "Products"), offers: L("অফার", "Offers"),
    mega: L("ধামাকা", "Mega Deals"), orders: L("অর্ডার", "Orders"), delivery: L("ডেলিভারি", "Delivery"),
  } as any)[c];

  return (
    <div ref={wrapRef} className="relative">
      <button type="button" onClick={() => { setOpen(!open); if (!open) { setLoading(true); poll().finally(() => setLoading(false)); } }}
        aria-label={`${t("notifications")}${unread ? ` (${unread} ${t("unread")})` : ""}`} aria-expanded={open}
        className="relative flex min-h-10 min-w-10 flex-col items-center justify-center px-1.5 sm:px-2 py-1 text-lg leading-none hover:text-purple-700">
        <Bell size={20} aria-hidden="true" />
        <span className="hidden md:inline text-xs mt-0.5">{t("alerts")}</span>
        {unread > 0 && (
          <span className="absolute -top-1 right-0 grad text-white text-[11px] font-bold rounded-full px-1.5 py-0.5">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed left-3 right-3 top-[6.75rem] sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 w-auto sm:w-[min(92vw,22rem)] max-w-[calc(100vw-1.5rem)] bg-white text-slate-800 rounded-2xl shadow-2xl border z-[70] overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b">
            <b className="text-sm">{t("notifications")}{unread ? ` (${unread})` : ""}</b>
            <span className="flex items-center gap-2">
              {unread > 0 && <button type="button" onClick={markAll}
                className="inline-flex min-h-10 items-center px-1 text-xs font-bold text-purple-700">{L("সব পড়া হয়েছে", "Mark all read")}</button>}
              <button type="button" onClick={() => setOpen(false)} aria-label={t("close")} className="grid h-10 w-10 place-items-center rounded-full text-slate-500 font-bold hover:bg-slate-100"><X size={17} aria-hidden="true" /></button>
            </span>
          </div>
          <div className="flex gap-1.5 px-3 py-2 border-b overflow-x-auto">
            {CATS.map(c => (
              <button key={c} type="button" onClick={() => setCat(c)}
                className={`shrink-0 text-xs font-bold px-3 min-h-10 rounded-full inline-flex items-center gap-1.5 ${cat === c ? "grad text-white" : "bg-purple-50 text-purple-800"}`}>
                <CatIcon c={c} />{catLabel(c)}
              </button>
            ))}
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {loading && items.length === 0 ? (
              <p className="px-4 py-6 text-sm text-slate-500 text-center">{L("লোড হচ্ছে…", "Loading…")}</p>
            ) : shown.length === 0 ? (
              <p className="px-4 py-6 text-sm text-slate-500 text-center">{t("noNotifications")}<br />{t("noNotificationsSub")}</p>
            ) : shown.map(n => {
              const body = (
                <>
                  {n.image
                    ? <img decoding="async" src={optimizedImage(n.image, 192)} alt="" className="w-12 h-12 rounded-xl object-cover shrink-0" loading="lazy" />
                    : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-purple-50 text-purple-700" aria-hidden="true"><CatIcon c={n.category} size={22} /></span>}
                  <span className="min-w-0 flex-1">
                    <b className="block text-sm leading-snug break-words">{n.title}</b>
                    {n.message && <span className="block text-xs text-slate-500 leading-snug break-words mt-0.5">{n.message}</span>}
                    {(n.price !== undefined || n.discountPercent) && (
                      <span className="block text-xs font-bold text-purple-700 mt-1">
                        {n.price !== undefined && <>৳{n.price}{n.oldPrice ? <s className="text-slate-400 font-normal ml-1">৳{n.oldPrice}</s> : null}</>}
                        {n.discountPercent ? <span className="text-pink-600 ml-1">-{n.discountPercent}%</span> : null}
                      </span>
                    )}
                    {n.expiresAt && <span className="block text-[11px] text-pink-600 font-bold mt-0.5">
                      {L("মেয়াদ", "Valid until")}: {fmtDate(n.expiresAt)}</span>}
                    {n.createdAt && <span className="block text-[11px] text-slate-500 mt-1">
                      {fmtDateTime(n.createdAt)}</span>}
                  </span>
                  {!n.isRead && <span className="w-2.5 h-2.5 rounded-full bg-pink-500 shrink-0 mt-1.5" aria-label={t("unread")} />}
                </>
              );
              return (
                <div key={n.id} className={`border-b last:border-b-0 ${n.isRead ? "" : "bg-purple-50"}`}>
                  {n.link
                    ? <Link href={n.link} onClick={() => { setRead(n, true); setOpen(false); }} className="flex gap-3 px-4 py-3">{body}</Link>
                    : <div className="flex gap-3 px-4 py-3">{body}</div>}
                  <div className="flex gap-3 px-4 pb-2.5 -mt-1">
                    <button type="button" onClick={() => setRead(n, !n.isRead)} className="inline-flex min-h-10 items-center pr-2 text-xs font-bold text-purple-700">
                      {n.isRead ? L("অপঠিত করুন", "Mark unread") : L("পড়া হয়েছে", "Mark read")}
                    </button>
                    <button type="button" onClick={() => remove(n)} className="inline-flex min-h-10 items-center px-2 text-xs font-bold text-red-600">
                      {L("মুছে ফেলুন", "Delete")}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="px-4 py-3 border-t">
            {perm === "default" && (
              <button type="button" onClick={askPermission} className="grad text-white text-sm font-bold w-full py-2.5 rounded-full inline-flex items-center justify-center gap-2">
                <BellRing size={16} aria-hidden="true" />{t("enableBrowser")}
              </button>
            )}
            {perm === "granted" && <p className="text-xs text-green-600 font-bold flex items-center justify-center gap-1.5"><CircleCheck size={14} aria-hidden="true" />{t("browserOn")}</p>}
            {perm === "denied" && <p className="text-xs text-slate-500 text-center">{t("browserBlocked")}</p>}
            {perm === "unsupported" && <p className="text-xs text-slate-500 text-center">{t("browserUnsupported")}</p>}
          </div>
        </div>
      )}

      {toast && toast.length > 0 && (
        <div role="status" className="fixed bottom-24 left-3 right-3 sm:left-auto sm:right-5 sm:max-w-sm z-[70] bg-white text-slate-800 rounded-2xl shadow-2xl border p-4 flex gap-3 items-start">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-purple-50 text-purple-700" aria-hidden="true"><CatIcon c={toast[0].category} size={21} /></span>
          <div className="min-w-0 flex-1">
            <b className="block text-sm leading-snug break-words">{toast[0].title}</b>
            {toast[0].message && <p className="text-xs text-slate-500 leading-snug break-words mt-0.5">{toast[0].message}</p>}
            {toast.length > 1 && <p className="text-xs text-purple-700 font-bold mt-1">+{toast.length - 1} {t("moreNotifications")}</p>}
            <button type="button" onClick={() => { setToast(null); setOpen(true); }}
              className="text-xs font-bold text-purple-700 mt-1.5">{t("viewNotifications")}</button>
          </div>
          <button type="button" onClick={() => setToast(null)} aria-label={t("dismiss")} className="text-slate-500 font-bold shrink-0 px-1"><X size={17} aria-hidden="true" /></button>
        </div>
      )}
    </div>
  );
}
