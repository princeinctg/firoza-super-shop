"use client";
// Daraz-style permission ask: explain first, ask once, never nag after an
// answer. Denied users get a settings route instead of repeated prompts.
import { useEffect, useState } from "react";
import { useLang } from "@/lib/i18n";
import { enableCustomerPush, ensureCustomerPush, nativeBridge, openNativeNotificationSettings, pushSupported } from "@/lib/push";

export default function NotificationPermissionBanner() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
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
    try { localStorage.setItem("firoza-notif-permission-asked", "1"); } catch {}
    if (!allow) { setShow(false); return; }
    const r = await enableCustomerPush().catch(() => ({ ok: false, denied: false }));
    if (r.denied) setDenied(true); else setShow(false);
  };
  return (
    <div className="mx-3 mt-3 rounded-3xl bg-purple-50 border border-purple-200 p-4 flex flex-col sm:flex-row sm:items-center gap-3" role="region" aria-label={L("বিজ্ঞপ্তির অনুমতি", "Notification permission")}>
      <div className="flex-1 min-w-0">
        <p className="font-black">🔔 {L("অর্ডারের খবর সঙ্গে সঙ্গে পান", "Get order updates instantly")}</p>
        <p className="text-sm text-slate-600">{L("অর্ডার নিশ্চিত, পাঠানো ও ডেলিভারির বিজ্ঞপ্তি অ্যাপ বন্ধ থাকলেও আসবে। অফারের বিজ্ঞপ্তি পরে বন্ধ করা যাবে।",
          "Order confirmed, shipped and delivered alerts arrive even when the app is closed. Offer alerts can be turned off later.")}</p>
        <ul className="text-xs text-slate-500 mt-1 space-y-0.5">
          <li>🔔 {L("বিজ্ঞপ্তি — অর্ডারের খবর", "Notifications — order updates")}</li>
          <li>📷 {L("ক্যামেরা — ছবি আপলোড/স্ক্যানের সময়", "Camera — only for photo upload/scan")}</li>
          <li>🖼️ {L("ছবি/ভিডিও — প্রতিবার বেছে দিতে হবে", "Photos/videos — you pick each time")}</li>
          <li>📍 {L("লোকেশন (ঐচ্ছিক) — ডেলিভারি এলাকার জন্য", "Location (optional) — for delivery area")}</li>
        </ul>
        {denied && <p className="text-sm text-red-600 font-bold">{L("অনুমতি বন্ধ আছে — ফোনের Settings থেকে চালু করুন।", "Permission is off — enable it in phone Settings.")}</p>}
      </div>
      <div className="flex gap-2 shrink-0">
        {denied && nativeBridge()
          ? <button type="button" onClick={openNativeNotificationSettings} className="grad text-white font-black rounded-full px-4 min-h-11">{L("Settings খুলুন", "Open Settings")}</button>
          : <button type="button" onClick={() => answer(true)} className="grad text-white font-black rounded-full px-4 min-h-11">{L("অনুমতি দিন", "Allow")}</button>}
        <button type="button" onClick={() => answer(false)} className="border-2 border-purple-300 text-purple-700 font-black rounded-full px-4 min-h-11">{L("পরে", "Later")}</button>
      </div>
    </div>
  );
}
