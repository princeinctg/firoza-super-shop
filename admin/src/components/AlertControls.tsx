"use client";
// King: শব্দ/Push buttons live ONLY here (Settings + Reminders), not in the
// header/sidebar. Any tap anywhere in admin auto-unlocks sound and, once,
// asks for push permission (Shell gesture handler).
import { useEffect, useState } from "react";
import { Volume2,
  Bell, Camera, ImagePlus, Settings, Siren, Smartphone,
} from "lucide-react";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { unlockAudio, isAudioUnlocked, requestNotificationPermission, fireToast, playCrimeAlarm } from "@/lib/alerts";
import { enablePush, currentPushSubscription, nativeBridge, openNativeNotificationSettings } from "@/lib/push";

export default function AlertControls() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [soundOn, setSoundOn] = useState(false);
  const [pushOn, setPushOn] = useState(false);
  const [msg, setMsg] = useState("");

  useEffect(() => {
    setSoundOn(isAudioUnlocked() || localStorage.getItem("firoza-sound-enabled") === "1");
    currentPushSubscription().then(sub => setPushOn(!!sub)).catch(() => {});
    const onState = (e: Event) => setSoundOn(!!(e as CustomEvent).detail?.unlocked);
    window.addEventListener("firoza-audio-state", onState);
    return () => window.removeEventListener("firoza-audio-state", onState);
  }, []);

  const enableSound = async () => {
    const ok = await unlockAudio();
    await requestNotificationPermission().catch(() => "default");
    if (ok) { try { localStorage.setItem("firoza-sound-enabled", "1"); } catch {} setSoundOn(true); }
    setMsg(ok ? L("শব্দ চালু হয়েছে — অর্ডার এলে জোরে অ্যালার্ম বাজবে", "Sound enabled — new orders will ring loudly")
      : L("শব্দ চালু করার চেষ্টা হয়েছে — আবার চাপুন", "Tried to enable sound — tap again"));
  };
  const onPush = async () => {
    const r = await enablePush();
    setPushOn(r.ok);
    setMsg(r.message);
    fireToast({ kind: "info", title: r.ok ? L("পুশ চালু", "Push on") : "Push", body: r.message });
    if (r.ok) api("/api/notifications/push/test", { method: "POST" }).catch(() => {});
  };

  return (
    <div className="bg-white rounded-3xl shadow-sm p-5 space-y-3">
      <h2 className="font-black text-lg"><Bell size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("অ্যালার্ম শব্দ ও পুশ বিজ্ঞপ্তি", "Alarm sound & Push notifications")}</h2>
      <p className="text-sm text-slate-500">
        {L("ওয়েবসাইটে যেকোনো জায়গায় ট্যাপ করলেই শব্দ অটোমেটিক চালু হয়ে যাবে। এখান থেকে পরীক্ষা বা পুশ বিজ্ঞপ্তি চালু করতে পারবেন — স্ক্রিন বন্ধ/ওয়েবসাইটের বাইরেও অর্ডার, রিমাইন্ডার ও স্টকের নোটিফিকেশন আসবে।",
           "Tapping anywhere in admin auto-enables sound. Test it or enable Push here — order, reminder and stock notifications arrive even with the screen off / website closed.")}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={enableSound}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-full font-bold text-sm ${soundOn ? "bg-purple-50 text-purple-700" : "grad text-white shadow"}`}>
          <Volume2 size={18} /> {soundOn ? L("শব্দ চালু আছে — পরীক্ষা করুন", "Sound on — test it") : L("শব্দ চালু করুন", "Enable sound")}
        </button>
        <button type="button" onClick={async () => { await unlockAudio(true); playCrimeAlarm(); }}
          className="flex items-center gap-2 px-4 py-2.5 rounded-full font-bold text-sm bg-red-50 text-red-700 border-2 border-red-200">
          <Siren size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("ক্রাইম অ্যালার্ম পরীক্ষা (ক্রিমিনাল পাওয়া গেছে)", "Test crime alarm (Criminal found)")}
        </button>
        <button type="button" onClick={onPush}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-full font-bold text-sm ${pushOn ? "bg-green-50 text-green-700" : "bg-red-600 text-white shadow"}`}>
          <Smartphone size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {pushOn ? L("পুশ চালু আছে — পরীক্ষা পাঠান", "Push is on — send a test") : L("পুশ চালু করুন (ওয়েবসাইটের বাইরেও অ্যালার্ম)", "Enable Push (alarm outside the website too)")}
        </button>
      </div>
      <p className="text-xs text-slate-500">{L("বিজ্ঞপ্তির ধরন: নতুন অর্ডার, বাতিল, পেমেন্ট, স্টক ও নিরাপত্তা — প্রতিটির আলাদা শব্দ/কম্পন channel আছে। অনুমতি বন্ধ থাকলে ফোনের Settings থেকে চালু করুন; বারবার অনুমতি চাওয়া হবে না।",
        "Categories: new orders, cancellations, payments, stock and security — each with its own sound/vibration channel. If permission is off, enable it in phone Settings; you will not be asked repeatedly.")}</p>
      <ul className="text-xs text-slate-500 space-y-0.5">
        <li><Bell size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("বিজ্ঞপ্তি — নতুন অর্ডার/সতর্কতা", "Notifications — new orders/alerts")}</li>
        <li><Camera size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("ক্যামেরা — প্রোডাক্টের ছবি আপলোডের সময়", "Camera — only for product photo upload")}</li>
        <li><ImagePlus size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("ছবি/ভিডিও — প্রতিবার বেছে দিতে হবে", "Photos/videos — you pick each time")}</li>
      </ul>
      {!!nativeBridge() && <button type="button" onClick={openNativeNotificationSettings}
        className="px-4 py-2.5 rounded-full font-bold text-sm bg-purple-50 text-purple-700 border-2 border-purple-200">
        <Settings size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("বিজ্ঞপ্তি Settings খুলুন", "Open notification Settings")}</button>}
      {msg && <p className="text-sm bg-purple-50 text-purple-800 rounded-xl p-3 break-words">{msg}</p>}
    </div>
  );
}
