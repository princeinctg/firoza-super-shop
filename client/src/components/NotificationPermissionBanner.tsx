"use client";
// Daraz-style permission ask: explain first, ask once, never nag after an
// answer. Denied users get a settings route instead of repeated prompts.
import { useEffect, useState } from "react";
import { enableCustomerPush, ensureCustomerPush, nativeBridge, openNativeNotificationSettings, pushSupported } from "@/lib/push";
import { Bell, Camera, Image, MapPin } from "lucide-react";

export default function NotificationPermissionBanner() {
  // King: first-open permission popup is English only, every app.
  const L = (_bn: string, en: string) => en;
  const [show, setShow] = useState(false);
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    const sync = () => {
      try {
        const loggedIn = !!localStorage.getItem("firoza-token");
        const answered = localStorage.getItem("firoza-notif-permission-asked") === "1";
        const granted = typeof Notification !== "undefined" && Notification.permission === "granted";
        if (loggedIn && granted) void ensureCustomerPush();
        setDenied(typeof Notification !== "undefined" && Notification.permission === "denied");
        setShow(loggedIn && !answered && !granted && (!!nativeBridge() || pushSupported()));
      } catch {}
    };
    sync();
    window.addEventListener("firoza-user", sync);
    return () => window.removeEventListener("firoza-user", sync);
  }, []);
  if (!show) return null;
  const answer = async (allow: boolean) => {
    if (!allow) {
      try { localStorage.setItem("firoza-notif-permission-asked", "1"); } catch {}
      setShow(false); return;
    }
    const r = await enableCustomerPush().catch(() => ({ ok: false, denied: false }));
    if (r.denied) { setDenied(true); return; }
    if (r.ok || (typeof Notification !== "undefined" && Notification.permission === "granted")) {
      try { localStorage.setItem("firoza-notif-permission-asked", "1"); } catch {}
      setShow(false);
    } else setDenied(true);
  };
  return (
    <div className="mx-3 mt-3 rounded-3xl bg-purple-50 border border-purple-200 p-4 flex flex-col sm:flex-row sm:items-center gap-3" role="region" aria-label="Notification permission">
      <div className="flex-1 min-w-0">
        <p className="font-black">{L("লাইভ অর্ডার অ্যালার্ট", "Live order alerts")}</p>
        <p className="text-sm text-slate-600">{L("ডেলিভারির খবর মিস করবেন না।", "Never miss a delivery.")}</p>
        <ul className="text-xs text-slate-500 mt-1 space-y-0.5">
          <li className="flex items-center gap-1.5"><Bell size={13} className="shrink-0 text-purple-700" aria-hidden="true" />{L("বিজ্ঞপ্তি — অর্ডারের খবর", "Notifications — order updates")}</li>
          <li className="flex items-center gap-1.5"><Camera size={13} className="shrink-0 text-purple-700" aria-hidden="true" />{L("ক্যামেরা — শুধু ছবি তোলা/স্ক্যানের জন্য", "Camera — only for photo upload/scan")}</li>
          <li className="flex items-center gap-1.5"><Image size={13} className="shrink-0 text-purple-700" aria-hidden="true" />{L("ছবি/ভিডিও — প্রতিবার আপনিই বেছে দেবেন", "Photos/videos — you pick each time")}</li>
          <li className="flex items-center gap-1.5"><MapPin size={13} className="shrink-0 text-purple-700" aria-hidden="true" />{L("লোকেশন (ঐচ্ছিক) — ডেলিভারি এলাকার জন্য", "Location (optional) — for delivery area")}</li>
        </ul>
        {denied && <p className="text-sm text-red-600 font-bold">{L("অনুমতি বন্ধ আছে — ফোনের Settings থেকে চালু করুন।", "Permission is off — enable it in phone Settings.")}</p>}
      </div>
      <div className="flex gap-2 shrink-0">
        {denied && nativeBridge()
          ? <button type="button" onClick={openNativeNotificationSettings} className="grad text-white font-black rounded-full px-4 min-h-11">{L("Settings খুলুন", "Open Settings")}</button>
          : <button type="button" onClick={() => answer(true)} className="grad text-white font-black rounded-full px-4 min-h-11">{L("অনুমতি দিন", "Allow")}</button>}
        <button type="button" onClick={() => answer(false)} className="border-2 border-purple-300 text-purple-700 font-black rounded-full px-4 min-h-11">{L("এখন না", "Not Now")}</button>
      </div>
    </div>
  );
}
