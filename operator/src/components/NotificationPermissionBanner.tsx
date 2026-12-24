// browser-notif-v2
// access-gate-v2: mandatory notification access (King 2026-12-24)
"use client";
// King 2026-12-24: "App down korle access must deta hbe" — after
// downloading the app, notification access MUST be given. Installed app
// (APK/PWA + staff panel) is gated full-screen until permission is
// granted; denying shows the gate again with Allow + Open Settings.
// Honest limit: Android/browser still lets the user deny in the system
// dialog — the app cannot force OS permission, it keeps gating.
// Regular browser shopping is not blocked: a dismissible banner asks,
// and re-asks after 3 days (no spam).
import { useEffect, useRef, useState } from "react";
import { Bell, Camera, Check, MapPin, Phone, Settings } from "lucide-react";
import { playTestAlertSound, unlockAudio, alertSoundEnabled } from "@/lib/alerts";
import { enablePush, isStandaloneApp, nativeBridge, notificationDenied, notificationGranted, openNativeNotificationSettings, permissionStatus, requestCameraPermission, requestLocationPermission, sendBrowserTestNotification, NOTIF_DENIED_STEPS } from "@/lib/push";

const ASKED_KEY = "firoza-notif-permission-asked-at";
const DONE_KEY = "firoza-notif-access-done"; // King: Done dile refresh-e gate ar ashbe na
const REASK_MS = 3 * 24 * 60 * 60 * 1000;

export default function NotificationPermissionBanner() {
  const [granted, setGranted] = useState(true); // assume ok until checked (no flash-block)
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [msg, setMsg] = useState("");
  const [on, setOn] = useState(false); // subscription really saved, not just permission
  const [justOn, setJustOn] = useState(false);
  const [doneBefore] = useState(() => { try { return localStorage.getItem(DONE_KEY) === "1"; } catch { return false; } });
  const [checked, setChecked] = useState(false);
  const ensured = useRef(false);
  const strict = true || isStandaloneApp();

  useEffect(() => {
    const sync = () => {
      const g = notificationGranted();
      setChecked(true);
      setGranted(g);
      setDenied(notificationDenied());
      if (g && !ensured.current) { ensured.current = true; void ensureOnGrant(); }
    };
    sync();
    const id = setInterval(sync, 1000); // returning from Settings unlocks
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => { clearInterval(id); window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync); };
  }, []);

  const ensureOnGrant = async () => {
    try { const r: any = await enablePush();
      if (r?.ok) { setOn(true); try { localStorage.setItem(DONE_KEY, "1"); } catch {} }
      else if (!nativeBridge() && r?.message) setMsg(r.message);
    } catch {}
  };

  if (!checked) return null;
  if (granted && !justOn && (doneBefore || on || nativeBridge())) return null;

  const allow = async () => {
    setBusy(true); setMsg("");
    void unlockAudio(true); // gesture-er moddhei unlock, na hole pore sound block hoy
    try {
      const r: any = await enablePush();
      if (r?.ok && !nativeBridge()) {
        setOn(true); setJustOn(true); setGranted(true); setDenied(false); try { localStorage.setItem(DONE_KEY, "1"); } catch {}
        setMsg("✅ Notifications on");
        void (async () => { const heard = await playTestAlertSound(); await sendBrowserTestNotification(); if (!heard) setMsg("✅ Notifications on — sound shona na gele phone silent/DND off kore volume baran."); })();
        return;
      }
      // Native permission dialog is async: poll in effect unlocks on grant.
      if (nativeBridge() && notificationGranted()) { setGranted(true); return; }
      if (r?.denied || notificationDenied()) {
        setDenied(true);
        setMsg(r?.message || NOTIF_DENIED_STEPS);
      } else if (nativeBridge()) {
        setMsg("Please tap Allow in the phone permission box.");
      } else if (r && r.ok === false) {
        setMsg(r.message || "Notifications could not be turned on. Please allow notifications, then tap Allow again.");
      }
    } catch {
      setMsg("Notifications could not be turned on. Please allow notifications, then tap Allow again.");
    } finally { setBusy(false); }
  };

  const notNow = () => {
    try { localStorage.setItem(ASKED_KEY, String(Date.now())); } catch {}
    setBannerDismissed(true);
  };
  let recentlyAsked = false;
  try { recentlyAsked = Date.now() - Number(localStorage.getItem(ASKED_KEY) || 0) < REASK_MS; } catch {}

  const buttons = justOn ? (
    <div className="flex flex-col gap-2 w-full">
      <button type="button" onClick={() => void (async () => { const heard = await playTestAlertSound(); await sendBrowserTestNotification(); setMsg(heard ? "🔊 Sound test played — shunte pele Done chap din." : alertSoundEnabled() ? "Sound shona jay ni — phone silent/DND off kore media volume baran, tarpor abar test korun." : "Sound off ache — AlertControls theke sound on korun."); })()}
        className="grad text-white font-black rounded-full px-6 min-h-12 w-full text-base">
        Send test notification (with sound)
      </button>
      <p className="text-xs text-slate-500">Sound na shunle: phone silent / Do Not Disturb off korun, volume baran.</p>
      <button type="button" onClick={() => { try { localStorage.setItem(DONE_KEY, "1"); } catch {} setJustOn(false); }}
        className="border-2 border-purple-300 text-purple-700 font-black rounded-full px-6 min-h-12 w-full">Done</button>
    </div>
  ) : (
    <div className="flex flex-col gap-2 w-full">
      <button type="button" disabled={busy} onClick={allow}
        className="grad text-white font-black rounded-full px-6 min-h-12 w-full text-base">
        {busy ? "Please wait…" : "Allow notifications"}
      </button>
      {(denied || nativeBridge()) && (
        <button type="button" onClick={() => nativeBridge() ? openNativeNotificationSettings() : setMsg(NOTIF_DENIED_STEPS)}
          className="border-2 border-purple-300 text-purple-700 font-black rounded-full px-6 min-h-12 w-full flex items-center justify-center gap-2">
          <Settings size={18} aria-hidden="true" /> Open Settings
        </button>
      )}
      {!strict && (
        <button type="button" onClick={notNow}
          className="text-slate-500 font-bold rounded-full px-6 min-h-11 w-full">Not Now</button>
      )}
    </div>
  );

  if (!strict) {
    if (bannerDismissed || recentlyAsked) return null;
    return (
      <div className="mx-3 mt-3 rounded-3xl bg-purple-50 border border-purple-200 p-4 flex flex-col sm:flex-row sm:items-center gap-3" role="region" aria-label="Notification permission">
        <div className="flex-1 min-w-0">
          <p className="font-black flex items-center gap-2"><Bell size={18} className="text-purple-700" aria-hidden="true" />Live order alerts</p>
          <p className="text-sm text-slate-600">New order alerts must come to this phone. Never miss an order.</p>
          {(msg || denied) && <p role="status" className={`text-sm font-bold mt-1 ${justOn ? "text-green-700" : "text-red-700"}`}>{msg || NOTIF_DENIED_STEPS}</p>}
        </div>
        <div className="shrink-0 sm:w-56">{buttons}</div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[9999] bg-white flex items-center justify-center p-5" role="dialog" aria-modal="true" aria-label="Notification access required">
      <div className="w-full max-w-sm text-center space-y-4">
        <div className="mx-auto w-20 h-20 rounded-full bg-purple-100 grid place-items-center">
          <Bell size={40} className="text-purple-700" aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-black">Live order alerts</h1>
        <p className="text-slate-600">New order alerts must come to this phone. Never miss an order.</p>
        <p className="text-sm font-bold text-purple-800">Notification access must be allowed to use this app.</p>

        <div className="text-left bg-purple-50 border border-purple-100 rounded-3xl p-4 space-y-3">
          <p className="font-black">App access</p>
          <div className="flex items-center gap-3">
            <Bell size={20} className="text-purple-700 shrink-0" aria-hidden="true" />
            <div className="flex-1 min-w-0"><p className="font-bold text-sm">Notifications <span className="text-red-600">(must)</span></p>
            <p className="text-xs text-slate-500">Order and delivery alerts</p></div>
            {granted ? <Check size={20} className="text-green-600 shrink-0" aria-label="Allowed" />
              : <button type="button" onClick={allow} className="grad text-white font-black rounded-full px-4 min-h-11 shrink-0">Allow</button>}
          </div>
          <div className="flex items-center gap-3">
            <Camera size={20} className="text-purple-700 shrink-0" aria-hidden="true" />
            <div className="flex-1 min-w-0"><p className="font-bold text-sm">Camera / Photos</p>
            <p className="text-xs text-slate-500">Review photo and search by photo</p></div>
            {permissionStatus().camera === true ? <Check size={20} className="text-green-600 shrink-0" aria-label="Allowed" />
              : <button type="button" onClick={() => requestCameraPermission()} className="border-2 border-purple-300 text-purple-700 font-black rounded-full px-4 min-h-11 shrink-0">Allow</button>}
          </div>
          <div className="flex items-center gap-3">
            <MapPin size={20} className="text-purple-700 shrink-0" aria-hidden="true" />
            <div className="flex-1 min-w-0"><p className="font-bold text-sm">Location</p>
            <p className="text-xs text-slate-500">Only when you tap — no background tracking</p></div>
            {permissionStatus().location === true ? <Check size={20} className="text-green-600 shrink-0" aria-label="Allowed" />
              : <button type="button" onClick={() => requestLocationPermission()} className="border-2 border-purple-300 text-purple-700 font-black rounded-full px-4 min-h-11 shrink-0">Allow</button>}
          </div>
          <div className="flex items-center gap-3">
            <Phone size={20} className="text-purple-700 shrink-0" aria-hidden="true" />
            <div className="flex-1 min-w-0"><p className="font-bold text-sm">Call</p>
            <p className="text-xs text-slate-500">Call buttons open your dialer — no access needed</p></div>
            <Check size={20} className="text-green-600 shrink-0" aria-label="Ready" />
          </div>
        </div>
        {(msg || denied) && <p role="status" className={`text-sm font-bold rounded-2xl p-3 ${justOn ? "text-green-700 bg-green-50" : "text-red-700 bg-red-50"}`}>{msg || NOTIF_DENIED_STEPS}</p>}
        {buttons}
        <p className="text-xs text-slate-400">If you tap Deny, this screen will stay. Allow notifications to continue.</p>
      </div>
    </div>
  );
}
