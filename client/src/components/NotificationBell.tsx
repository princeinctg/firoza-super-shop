"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { API, localizeMessage } from "@/lib/api";
import { useLang } from "@/lib/i18n";

// Customer notifications: polls GET /api/notifications/public every 60s.
// Graceful if the endpoint is not live yet (404/network) — bell just stays empty.
// Unread = items newer than localStorage "firoza-notifications-last-seen".
const LAST_SEEN_KEY = "firoza-notifications-last-seen";
const POLL_MS = 60_000;

type Notif = { id: string; title: string; message?: string; type?: string; link?: string; createdAt?: string };

function normalize(d: any): Notif[] {
  const list = Array.isArray(d) ? d : d?.data || d?.notifications || d?.items || [];
  if (!Array.isArray(list)) return [];
  return list.map((n: any, i: number) => ({
    id: String(n._id || n.id || `${n.createdAt || ""}-${n.title || i}`),
    title: localizeMessage(n.title || n.name || n.message || "") || (() => { try { return localStorage.getItem("firoza-lang") === "en" ? "New update" : "নতুন খবর"; } catch { return "নতুন খবর"; } })(),
    message: n.title ? localizeMessage(n.message || n.body || n.description || "") || undefined : undefined,
    type: n.type || n.kind || "",
    link: n.link || n.url || undefined,
    createdAt: n.createdAt || n.date || n.timestamp || undefined,
  })).sort((a, b) => timeOf(b) - timeOf(a));
}
const timeOf = (n: Notif) => (n.createdAt ? new Date(n.createdAt).getTime() || 0 : 0);
const iconOf = (n: Notif) => (/offer|sale|discount|deal|promo/i.test(n.type || "") ? "🔥" : "🆕");

export default function NotificationBell() {
  const { lang, t } = useLang();
  const [items, setItems] = useState<Notif[]>([]);
  const [open, setOpen] = useState(false);
  const [lastSeen, setLastSeen] = useState(0);
  const [highlightAfter, setHighlightAfter] = useState(0); // lastSeen snapshot when dropdown opened
  const [toast, setToast] = useState<Notif[] | null>(null);
  const [perm, setPerm] = useState<string>("unsupported");
  const knownIds = useRef<Set<string> | null>(null); // null = first poll (baseline, no toast)
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try { setLastSeen(Number(localStorage.getItem(LAST_SEEN_KEY) || 0)); } catch {}
    if (typeof window !== "undefined" && "Notification" in window) setPerm(Notification.permission);

    let alive = true;
    const poll = async () => {
      try {
        const r = await fetch(API + "/api/notifications/public");
        if (!r.ok) return; // endpoint not live yet / 404 — stay quiet
        const list = normalize(await r.json().catch(() => null));
        if (!alive) return;
        if (knownIds.current !== null) {
          const fresh = list.filter(n => !knownIds.current!.has(n.id));
          if (fresh.length) {
            setToast(fresh);
            if ("Notification" in window && Notification.permission === "granted") {
              fresh.slice(0, 3).forEach(n => {
                try { new Notification(`${iconOf(n)} ${n.title}`, { body: n.message || "Firoza Super Shop" }); } catch {}
              });
            }
          }
        }
        knownIds.current = new Set(list.map(n => n.id));
        setItems(list);
      } catch { /* offline / backend down — retry next poll */ }
    };
    poll();
    const t = setInterval(() => { if (!document.hidden) poll(); }, POLL_MS); // hang fix: no polling in hidden tab
    const onVis = () => { if (document.visibilityState === "visible") poll(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { alive = false; clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (!wrapRef.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDoc); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const unread = items.filter(n => timeOf(n) > lastSeen).length;

  const toggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (next) setHighlightAfter(lastSeen);
    if (next && items.length) {
      const seen = Math.max(Date.now(), ...items.map(timeOf));
      setLastSeen(seen);
      try { localStorage.setItem(LAST_SEEN_KEY, String(seen)); } catch {}
    }
  };

  const askPermission = async () => {
    if (!("Notification" in window)) return;
    try { setPerm(await Notification.requestPermission()); } catch {}
  };

  return (
    <div ref={wrapRef} className="relative">
      <button type="button" onClick={toggleOpen} aria-label={`${t("notifications")}${unread ? ` (${unread} ${t("unread")})` : ""}`} aria-expanded={open}
        className="relative flex flex-col items-center px-1.5 sm:px-2 py-1 text-lg leading-none hover:text-purple-700">
        <span aria-hidden="true">🔔</span>
        <span className="hidden md:inline text-xs mt-0.5">{t("alerts")}</span>
        {unread > 0 && (
          <span className="absolute -top-1 right-0 grad text-white text-[10px] font-bold rounded-full px-1.5 py-0.5">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute top-full mt-2 fixed left-3 right-3 top-[4.5rem] sm:absolute sm:left-auto sm:right-0 sm:top-full w-auto sm:w-[min(92vw,20rem)] max-w-[calc(100vw-1.5rem)] bg-white text-slate-800 rounded-2xl shadow-2xl border z-[70] overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b">
            <b className="text-sm">{t("notifications")}</b>
            <button type="button" onClick={() => setOpen(false)} aria-label={t("close")} className="text-slate-500 font-bold px-1">✕</button>
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {items.length === 0 ? (
              <p className="px-4 py-6 text-sm text-slate-500 text-center">{t("noNotifications")}<br />{t("noNotificationsSub")}</p>
            ) : items.map(n => {
              const body = (
                <>
                  <span className="text-xl shrink-0" aria-hidden="true">{iconOf(n)}</span>
                  <span className="min-w-0">
                    <b className="block text-sm leading-snug break-words">{n.title}</b>
                    {n.message && <span className="block text-xs text-slate-500 leading-snug break-words mt-0.5">{n.message}</span>}
                    {n.createdAt && <span className="block text-[11px] text-slate-400 mt-1">{new Date(n.createdAt).toLocaleString(lang === "en" ? "en-GB" : "bn-BD")}</span>}
                  </span>
                </>
              );
              const cls = `flex gap-3 px-4 py-3 border-b last:border-b-0 ${timeOf(n) > highlightAfter ? "bg-purple-50" : ""}`;
              return n.link
                ? <Link key={n.id} href={n.link} onClick={() => setOpen(false)} className={cls}>{body}</Link>
                : <div key={n.id} className={cls}>{body}</div>;
            })}
          </div>
          <div className="px-4 py-3 border-t">
            {perm === "default" && (
              <button type="button" onClick={askPermission} className="grad text-white text-sm font-bold w-full py-2.5 rounded-full">
                {t("enableBrowser")}
              </button>
            )}
            {perm === "granted" && <p className="text-xs text-green-600 font-bold text-center">{t("browserOn")}</p>}
            {perm === "denied" && <p className="text-xs text-slate-500 text-center">{t("browserBlocked")}</p>}
            {perm === "unsupported" && <p className="text-xs text-slate-500 text-center">{t("browserUnsupported")}</p>}
          </div>
        </div>
      )}

      {toast && toast.length > 0 && (
        <div role="status" className="fixed bottom-24 left-3 right-3 sm:left-auto sm:right-5 sm:max-w-sm z-[70] bg-white text-slate-800 rounded-2xl shadow-2xl border p-4 flex gap-3 items-start">
          <span className="text-2xl shrink-0" aria-hidden="true">{iconOf(toast[0])}</span>
          <div className="min-w-0 flex-1">
            <b className="block text-sm leading-snug break-words">{toast[0].title}</b>
            {toast[0].message && <p className="text-xs text-slate-500 leading-snug break-words mt-0.5">{toast[0].message}</p>}
            {toast.length > 1 && <p className="text-xs text-purple-700 font-bold mt-1">+{toast.length - 1} {t("moreNotifications")}</p>}
            <button type="button" onClick={() => { setToast(null); if (!open) toggleOpen(); }}
              className="text-xs font-bold text-purple-700 mt-1.5">{t("viewNotifications")}</button>
          </div>
          <button type="button" onClick={() => setToast(null)} aria-label={t("dismiss")} className="text-slate-500 font-bold shrink-0 px-1">✕</button>
        </div>
      )}
    </div>
  );
}
