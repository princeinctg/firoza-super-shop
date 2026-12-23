"use client";
// King: first-open permission popup — English only in every app,
// shown once, never nagging after an answer.
import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { enablePush } from "@/lib/push";
export default function NotificationPermissionBanner() {
  const [show, setShow] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    try {
      const answered = localStorage.getItem("firoza-notif-permission-asked") === "1";
      const granted = typeof Notification !== "undefined" && Notification.permission === "granted";
      const denied = typeof Notification !== "undefined" && Notification.permission === "denied";
      setShow(!answered && !granted && !denied && typeof Notification !== "undefined");
    } catch {}
  }, []);
  if (!show) return null;
  const answer = async (allow: boolean) => {
    if (!allow) {
      try { localStorage.setItem("firoza-notif-permission-asked", "1"); } catch {}
      setShow(false); return;
    }
    setBusy(true); setMsg("");
    try {
      const r = await enablePush();
      if (r?.ok || (typeof Notification !== "undefined" && Notification.permission === "granted")) {
        try { localStorage.setItem("firoza-notif-permission-asked", "1"); } catch {}
        setShow(false);
      } else setMsg(r?.message || "Notifications could not be turned on. Please allow notifications in browser/app settings, then tap Allow again.");
    } catch { setMsg("Notifications could not be turned on. Please allow notifications in browser/app settings, then tap Allow again."); }
    finally { setBusy(false); }
  };
  return (
    <div className="mx-3 mt-3 rounded-3xl bg-purple-50 border border-purple-200 p-4 flex flex-col sm:flex-row sm:items-center gap-3" role="region" aria-label="Notification permission">
      <div className="flex-1 min-w-0">
        <p className="font-black flex items-center gap-2"><Bell size={18} className="text-purple-700" aria-hidden="true" />Live order alerts</p>
        <p className="text-sm text-slate-600">Never miss a delivery.</p>
        <p className="text-xs text-slate-500 mt-1">Notifications — order updates. Camera — only for photo upload/scan. Photos/videos — you pick each time.</p>
      </div>
      {msg && <p role="status" className="text-sm font-bold text-red-700">{msg}</p>}
      <div className="flex gap-2 shrink-0">
        <button type="button" disabled={busy} onClick={() => answer(true)} className="grad text-white font-black rounded-full px-4 min-h-11">{busy ? "Please wait…" : "Allow"}</button>
        <button type="button" onClick={() => answer(false)} className="border-2 border-purple-300 text-purple-700 font-black rounded-full px-4 min-h-11">Not Now</button>
      </div>
    </div>
  );
}
