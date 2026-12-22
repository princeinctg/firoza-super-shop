"use client";
// Daraz-style permission ask: explain first, ask once, never nag after an
// answer. Denied users get a settings route instead of repeated prompts.
import { useEffect, useState } from "react";
import { enableCustomerPush, ensureCustomerPush, nativeBridge, openNativeNotificationSettings, pushSupported } from "@/lib/push";

export default function NotificationPermissionBanner() {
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
    <div className="mx-3 mt-3 rounded-3xl bg-purple-50 border border-purple-200 p-4 flex flex-col sm:flex-row sm:items-center gap-3" role="region" aria-label="Notification permission">
      <div className="flex-1 min-w-0">
        <p className="font-black">Live order alerts</p>
        <p className="text-sm text-slate-600">Never miss a delivery.</p>
        <ul className="text-xs text-slate-500 mt-1 space-y-0.5">
          <li>🔔 Notifications — order updates</li>
          <li>📷 Camera — only for photo upload/scan</li>
          <li>🖼️ Photos/videos — you pick each time</li>
          <li>📍 Location (optional) — for delivery area</li>
        </ul>
        {denied && <p className="text-sm text-red-600 font-bold">Permission is off — enable it in phone Settings.</p>}
      </div>
      <div className="flex gap-2 shrink-0">
        {denied && nativeBridge()
          ? <button type="button" onClick={openNativeNotificationSettings} className="grad text-white font-black rounded-full px-4 min-h-11">Open Settings</button>
          : <button type="button" onClick={() => answer(true)} className="grad text-white font-black rounded-full px-4 min-h-11">Allow</button>}
        <button type="button" onClick={() => answer(false)} className="border-2 border-purple-300 text-purple-700 font-black rounded-full px-4 min-h-11">Not Now</button>
      </div>
    </div>
  );
}
