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
import { useLang } from "@/lib/i18n";
import { playTestAlertSound, unlockAudio } from "@/lib/alerts";
import { enablePush, isStandaloneApp, nativeBridge, notificationDenied, notificationGranted, openNativeNotificationSettings, permissionStatus, requestCameraPermission, requestLocationPermission, sendBrowserTestNotification, NOTIF_DENIED_STEPS } from "@/lib/push";

const ASKED_KEY = "firoza-notif-permission-asked-at";
const DONE_KEY = "firoza-notif-access-done"; // King 2026-12-24: 1 bar Allow = sesh, Done tap lagbe na, gate auto close
const REASK_MS = 3 * 24 * 60 * 60 * 1000;

export default function NotificationPermissionBanner() {
  const [granted, setGranted] = useState(true); // assume ok until checked (no flash-block)
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [msg, setMsg] = useState("");
  const [checked, setChecked] = useState(false);
  const ensured = useRef(false);
  const strict = true || isStandaloneApp();
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const deniedSteps = L("এই সাইটের বিজ্ঞপ্তি বন্ধ আছে। Chrome: উপরে ডানদিকে ⋮ → Settings → Site settings → Notifications → এই সাইটে চাপ দিয়ে Allow করুন। Edge: ⋯ → Settings → Site permissions → Notifications → Allow করুন। তারপর ফিরে এসে “বিজ্ঞপ্তির অনুমতি দিন” চাপুন।", NOTIF_DENIED_STEPS);
  // push.ts messages are English-only; map the known ones for Bangla mode
  // (admin/operator push.ts already returns Bangla via pick() — passes through).
  const localMsg = (m?: string): string => {
    if (lang === "en" || !m) return m || deniedSteps;
    if (m === NOTIF_DENIED_STEPS) return deniedSteps;
    if (m.includes("Allow in the browser permission box")) return "ব্রাউজারের অনুমতির বাক্সে “Allow” চাপুন।";
    if (m.includes("Allow in the phone permission box")) return "ফোনের অনুমতির বাক্সে “Allow” চাপুন।";
    if (m.includes("in-app browser cannot show")) return "এই ইন-অ্যাপ ব্রাউজারে বিজ্ঞপ্তি আসবে না। Chrome-এ সাইটটি খুলুন, অথবা Firoza অ্যাপ ব্যবহার করুন।";
    if (m.includes("log in first")) return "আগে এই ব্রাউজারে লগইন করুন, তারপর আবার “বিজ্ঞপ্তির অনুমতি দিন” চাপুন।";
    if (m.includes("cannot show notifications")) return "এই ব্রাউজারে বিজ্ঞপ্তি আসবে না। Chrome অথবা Firoza অ্যাপ ব্যবহার করুন।";
    if (m.includes("could not be turned on")) return "বিজ্ঞপ্তি চালু করা যায়নি। ইন্টারনেট দেখে আবার “বিজ্ঞপ্তির অনুমতি দিন” চাপুন।";
    if (m.includes("Notifications on")) return "✅ বিজ্ঞপ্তি চালু হয়েছে";
    return m;
  };
  const shownMsg = msg ? localMsg(msg) : "";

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
      if (r?.ok) { try { localStorage.setItem(DONE_KEY, "1"); } catch {} }
      else if (!nativeBridge() && r?.message) setMsg(localMsg(r.message));
    } catch {}
  };

  const notifUnsupported = typeof window !== "undefined" && !nativeBridge() && typeof Notification === "undefined";
  if (!checked || notifUnsupported) return null; // unsupported browser: never lock the app forever
  // Allow success / permission already granted: gate auto close, no Done tap.
  if (granted) return null;

  const allow = async () => {
    setBusy(true); setMsg("");
    void unlockAudio(true); // gesture-er moddhei unlock, na hole pore sound block hoy
    try {
      const r: any = await enablePush();
      if (r?.ok && !nativeBridge()) {
        setGranted(true); setDenied(false); try { localStorage.setItem(DONE_KEY, "1"); } catch {}
        setMsg(L("✅ বিজ্ঞপ্তি চালু হয়েছে", "✅ Notifications on"));
        void (async () => { const heard = await playTestAlertSound(); await sendBrowserTestNotification(); if (!heard) setMsg(L("✅ বিজ্ঞপ্তি চালু হয়েছে — শব্দ শোনা না গেলে ফোনের silent/DND বন্ধ করে ভলিউম বাড়ান।", "✅ Notifications on — if you cannot hear the sound, turn off phone silent/DND and raise the volume.")); })();
        return;
      }
      // Native permission dialog is async: poll in effect unlocks on grant.
      if (nativeBridge() && notificationGranted()) { setGranted(true); return; }
      if (r?.denied || notificationDenied()) {
        setDenied(true);
        setMsg(localMsg(r?.message));
      } else if (nativeBridge()) {
        setMsg(L("ফোনের অনুমতির বাক্সে “Allow” চাপুন।", "Please tap Allow in the phone permission box."));
      } else if (r && r.ok === false) {
        setMsg(r.message ? localMsg(r.message) : L("বিজ্ঞপ্তি চালু করা যায়নি। বিজ্ঞপ্তির অনুমতি দিয়ে আবার চেষ্টা করুন।", "Notifications could not be turned on. Please allow notifications, then tap Allow again."));
      }
    } catch {
      setMsg(L("বিজ্ঞপ্তি চালু করা যায়নি। বিজ্ঞপ্তির অনুমতি দিয়ে আবার চেষ্টা করুন।", "Notifications could not be turned on. Please allow notifications, then tap Allow again."));
    } finally { setBusy(false); }
  };

  const notNow = () => {
    try { localStorage.setItem(ASKED_KEY, String(Date.now())); } catch {}
    setBannerDismissed(true);
  };
  let recentlyAsked = false;
  try { recentlyAsked = Date.now() - Number(localStorage.getItem(ASKED_KEY) || 0) < REASK_MS; } catch {}

  const buttons = (
    <div className="flex flex-col gap-2 w-full">
      <button type="button" disabled={busy} onClick={allow}
        className="grad text-white font-black rounded-full px-6 min-h-12 w-full text-base">
        {busy ? L("অপেক্ষা করুন…", "Please wait…") : L("বিজ্ঞপ্তির অনুমতি দিন", "Allow notifications")}
      </button>
      {(denied || nativeBridge()) && (
        <button type="button" onClick={() => nativeBridge() ? openNativeNotificationSettings() : setMsg(deniedSteps)}
          className="border-2 border-purple-300 text-purple-700 font-black rounded-full px-6 min-h-12 w-full flex items-center justify-center gap-2">
          <Settings size={18} aria-hidden="true" /> {L("সেটিংস খুলুন", "Open Settings")}
        </button>
      )}
      {!strict && (
        <button type="button" onClick={notNow}
          className="text-slate-500 font-bold rounded-full px-6 min-h-11 w-full">{L("এখন নয়", "Not Now")}</button>
      )}
    </div>
  );

  if (!strict) {
    if (bannerDismissed || recentlyAsked) return null;
    return (
      <div className="mx-3 mt-3 rounded-3xl bg-purple-50 border border-purple-200 p-4 flex flex-col sm:flex-row sm:items-center gap-3" role="region" aria-label={L("বিজ্ঞপ্তির অনুমতি", "Notification permission")}>
        <div className="flex-1 min-w-0">
          <p className="font-black flex items-center gap-2"><Bell size={18} className="text-purple-700" aria-hidden="true" />{L("লাইভ অর্ডার বিজ্ঞপ্তি", "Live order alerts")}</p>
          <p className="text-sm text-slate-600">{L("নতুন অর্ডারের বিজ্ঞপ্তি এই ফোনে আসতেই হবে। কোনো অর্ডার মিস করবেন না।", "New order alerts must come to this phone. Never miss an order.")}</p>
          {(msg || denied) && <p role="status" className={`text-sm font-bold mt-1 text-red-700`}>{shownMsg || deniedSteps}</p>}
        </div>
        <div className="shrink-0 sm:w-56">{buttons}</div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[9999] bg-white flex items-center justify-center p-5" role="dialog" aria-modal="true" aria-label={L("বিজ্ঞপ্তির অনুমতি দরকার", "Notification access required")}>
      <div className="w-full max-w-sm max-h-[calc(100dvh-2.5rem)] overflow-y-auto overscroll-contain text-center space-y-4 px-1 py-1">
        <div className="mx-auto w-20 h-20 rounded-full bg-purple-100 grid place-items-center">
          <Bell size={40} className="text-purple-700" aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-black">{L("লাইভ অর্ডার বিজ্ঞপ্তি", "Live order alerts")}</h1>
        <p className="text-slate-600">{L("নতুন অর্ডারের বিজ্ঞপ্তি এই ফোনে আসতেই হবে। কোনো অর্ডার মিস করবেন না।", "New order alerts must come to this phone. Never miss an order.")}</p>
        <p className="text-sm font-bold text-purple-800">{L("এই অ্যাপ ব্যবহার করতে বিজ্ঞপ্তির অনুমতি দিতেই হবে।", "Notification access must be allowed to use this app.")}</p>

        <div className="text-left bg-purple-50 border border-purple-100 rounded-3xl p-4 space-y-3">
          <p className="font-black">{L("অ্যাপের অনুমতি", "App access")}</p>
          <div className="flex items-center gap-3">
            <Bell size={20} className="text-purple-700 shrink-0" aria-hidden="true" />
            <div className="flex-1 min-w-0"><p className="font-bold text-sm">{L("বিজ্ঞপ্তি", "Notifications")} <span className="text-red-600">{L("(অবশ্যই)", "(must)")}</span></p>
            <p className="text-xs text-slate-500">{L("অর্ডার ও ডেলিভারির বিজ্ঞপ্তি", "Order and delivery alerts")}</p></div>
            {granted ? <Check size={20} className="text-green-600 shrink-0" aria-label={L("অনুমতি দেওয়া হয়েছে", "Allowed")} />
              : <button type="button" onClick={allow} className="grad text-white font-black rounded-full px-4 min-h-11 shrink-0">{L("অনুমতি দিন", "Allow")}</button>}
          </div>
          <div className="flex items-center gap-3">
            <Camera size={20} className="text-purple-700 shrink-0" aria-hidden="true" />
            <div className="flex-1 min-w-0"><p className="font-bold text-sm">{L("ক্যামেরা / ছবি", "Camera / Photos")}</p>
            <p className="text-xs text-slate-500">{L("রিভিউয়ের ছবি ও ছবি দিয়ে খোঁজা", "Review photo and search by photo")}</p></div>
            {permissionStatus().camera === true ? <Check size={20} className="text-green-600 shrink-0" aria-label={L("অনুমতি দেওয়া হয়েছে", "Allowed")} />
              : <button type="button" onClick={() => requestCameraPermission()} className="border-2 border-purple-300 text-purple-700 font-black rounded-full px-4 min-h-11 shrink-0">{L("অনুমতি দিন", "Allow")}</button>}
          </div>
          <div className="flex items-center gap-3">
            <MapPin size={20} className="text-purple-700 shrink-0" aria-hidden="true" />
            <div className="flex-1 min-w-0"><p className="font-bold text-sm">{L("লোকেশন", "Location")}</p>
            <p className="text-xs text-slate-500">{L("শুধু চাপ দিলেই — পেছনে ট্র্যাকিং নয়", "Only when you tap — no background tracking")}</p></div>
            {permissionStatus().location === true ? <Check size={20} className="text-green-600 shrink-0" aria-label={L("অনুমতি দেওয়া হয়েছে", "Allowed")} />
              : <button type="button" onClick={() => requestLocationPermission()} className="border-2 border-purple-300 text-purple-700 font-black rounded-full px-4 min-h-11 shrink-0">{L("অনুমতি দিন", "Allow")}</button>}
          </div>
          <div className="flex items-center gap-3">
            <Phone size={20} className="text-purple-700 shrink-0" aria-hidden="true" />
            <div className="flex-1 min-w-0"><p className="font-bold text-sm">{L("কল", "Call")}</p>
            <p className="text-xs text-slate-500">{L("কল বাটনে ডায়ালার খুলবে — অনুমতি লাগবে না", "Call buttons open your dialer — no access needed")}</p></div>
            <Check size={20} className="text-green-600 shrink-0" aria-label={L("প্রস্তুত", "Ready")} />
          </div>
        </div>
        {(msg || denied) && <p role="status" className={`text-sm font-bold rounded-2xl p-3 text-red-700 bg-red-50`}>{shownMsg || deniedSteps}</p>}
        {buttons}
        <p className="text-xs text-slate-400">{L("“Deny” চাপলে এই স্ক্রিনই থাকবে। এগিয়ে যেতে বিজ্ঞপ্তির অনুমতি দিন।", "If you tap Deny, this screen will stay. Allow notifications to continue.")}</p>
      </div>
    </div>
  );
}
