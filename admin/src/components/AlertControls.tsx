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
import { unlockAudio, isAudioUnlocked, requestNotificationPermission, fireToast, playCrimeAlarm, playTestAlertSound, alertSoundEnabled, setAlertSoundEnabled, alertVolume, setAlertVolume } from "@/lib/alerts";
import { enablePush, currentPushSubscription, nativeBridge, notificationGranted, openNativeNotificationSettings, sendBrowserTestNotification } from "@/lib/push";

export default function AlertControls() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [soundOn, setSoundOn] = useState(false);
  const [pushOn, setPushOn] = useState(false);
  const [msg, setMsg] = useState("");
  const [prefOn, setPrefOn] = useState(true);
  const [volume, setVolume] = useState(100);

  useEffect(() => {
    setSoundOn(isAudioUnlocked() || localStorage.getItem("firoza-sound-enabled") === "1");
    setPrefOn(alertSoundEnabled()); setVolume(Math.round(alertVolume() * 100));
    if (nativeBridge()) {
      try {
        const st = JSON.parse(nativeBridge()?.getAlertServiceStatus?.() || "{}");
        setPushOn(notificationGranted() && st.hasSession === true);
      } catch { setPushOn(notificationGranted()); }
    } else currentPushSubscription().then(sub => setPushOn(!!sub)).catch(() => {});
    const onState = (e: Event) => setSoundOn(!!(e as CustomEvent).detail?.unlocked);
    window.addEventListener("firoza-audio-state", onState);
    return () => window.removeEventListener("firoza-audio-state", onState);
  }, []);

  const enableSound = async () => {
    const ok = await playTestAlertSound();
    await requestNotificationPermission().catch(() => "default");
    if (ok) { try { localStorage.setItem("firoza-sound-enabled", "1"); } catch {} setSoundOn(true); }
    setMsg(ok ? L("শব্দ চালু হয়েছে — অর্ডার এলে জোরে অ্যালার্ম বাজবে", "Sound enabled — new orders will ring loudly")
      : L("শব্দ চালু করার চেষ্টা হয়েছে — আবার চাপুন", "Tried to enable sound — tap again"));
  };
  const onPush = async () => {
    void playTestAlertSound(); // tap gesture-e loud sound + vibration
    const r = await enablePush();
    setPushOn(r.ok);
    setMsg(r.message);
    fireToast({ kind: "info", title: r.ok ? L("পুশ চালু", "Push on") : "Push", body: r.message });
    if (r.ok && nativeBridge()) void sendBrowserTestNotification();
    else if (r.ok) api("/api/notifications/push/test", { method: "POST" }).catch(() => {});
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
          className={`flex min-h-[44px] items-center gap-2 px-4 py-2.5 rounded-full font-bold text-sm ${soundOn ? "bg-purple-50 text-purple-700" : "grad text-white shadow"}`}>
          <Volume2 size={18} /> {soundOn ? L("শব্দ চালু আছে — পরীক্ষা করুন", "Sound on — test it") : L("শব্দ চালু করুন", "Enable sound")}
        </button>
        <button type="button" onClick={async () => { await unlockAudio(true); playCrimeAlarm(); }}
          className="flex min-h-[44px] items-center gap-2 px-4 py-2.5 rounded-full font-bold text-sm bg-red-50 text-red-700 border-2 border-red-200">
          <Siren size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("ক্রাইম অ্যালার্ম পরীক্ষা (ক্রিমিনাল পাওয়া গেছে)", "Test crime alarm (Criminal found)")}
        </button>
        <button type="button" onClick={onPush}
          className={`flex min-h-[44px] items-center gap-2 px-4 py-2.5 rounded-full font-bold text-sm ${pushOn ? "bg-green-50 text-green-700" : "bg-red-600 text-white shadow"}`}>
          <Smartphone size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {pushOn ? L("পুশ চালু আছে — পরীক্ষা পাঠান", "Push is on — send a test") : L("পুশ চালু করুন (ওয়েবসাইটের বাইরেও অ্যালার্ম)", "Enable Push (alarm outside the website too)")}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-3 bg-purple-50 rounded-2xl p-3">
        <button type="button" aria-pressed={prefOn} onClick={() => { const v = !prefOn; setPrefOn(v); setAlertSoundEnabled(v); setMsg(v ? L("শব্দ চালু — টেস্টে জোরে বাজবে", "Sound on — test will ring loudly") : L("শব্দ বন্ধ — বিজ্ঞপ্তি আসবে, শব্দ হবে না", "Sound off — notifications arrive silently")); }}
          className={`min-h-[44px] px-4 py-2 rounded-full font-bold text-sm ${prefOn ? "bg-green-100 text-green-700" : "bg-white text-slate-600 border-2 border-slate-200"}`}>
          {prefOn ? L("🔊 শব্দ চালু", "🔊 Sound on") : L("🔇 শব্দ বন্ধ", "🔇 Sound off")}
        </button>
        <label className="flex min-h-[44px] items-center gap-2 text-sm font-bold">{L("ভলিউম", "Volume")}
          <input type="range" min={10} max={100} step={10} value={volume} aria-label={L("অ্যালার্টের ভলিউম", "Alert volume")}
            onChange={e => { const v = Number(e.target.value); setVolume(v); setAlertVolume(v / 100); }} className="h-11 w-28 accent-purple-600" />
          {volume}%
        </label>
        <button type="button" onClick={async () => { const heard = await playTestAlertSound(); setMsg(heard ? L("🔊 টেস্ট শব্দ বাজলো — শুনতে পেলে ঠিক আছে", "🔊 Test sound played — if you heard it, sound is working") : L("শব্দ শোনা যায়নি — ফোন silent/DND বন্ধ করে ভলিউম বাড়ান, শব্দ চালু আছে কিনা দেখুন", "No sound heard — turn off phone silent/DND, raise volume, check sound is on")); }}
          className="min-h-[44px] px-4 py-2 rounded-full font-bold text-sm grad text-white">{L("জোরে টেস্ট শব্দ", "Loud test sound")}</button>
      </div>
      <p className="text-xs text-slate-500">{L("শব্দ না শুনলে: ফোন silent / Do Not Disturb বন্ধ করুন, মিডিয়া ভলিউম বাড়ান।", "No sound? Turn off phone silent / Do Not Disturb and raise media volume.")}</p>
      <p className="text-xs text-slate-500">{L("বিজ্ঞপ্তির ধরন: নতুন অর্ডার, বাতিল, পেমেন্ট, স্টক ও নিরাপত্তা — প্রতিটির আলাদা শব্দ/কম্পন channel আছে। অনুমতি বন্ধ থাকলে ফোনের Settings থেকে চালু করুন; বারবার অনুমতি চাওয়া হবে না।",
        "Categories: new orders, cancellations, payments, stock and security — each with its own sound/vibration channel. If permission is off, enable it in phone Settings; you will not be asked repeatedly.")}</p>
      <ul className="text-xs text-slate-500 space-y-0.5">
        <li><Bell size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("বিজ্ঞপ্তি — নতুন অর্ডার/সতর্কতা", "Notifications — new orders/alerts")}</li>
        <li><Camera size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("ক্যামেরা — প্রোডাক্টের ছবি আপলোডের সময়", "Camera — only for product photo upload")}</li>
        <li><ImagePlus size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("ছবি/ভিডিও — প্রতিবার বেছে দিতে হবে", "Photos/videos — you pick each time")}</li>
      </ul>
      {!!nativeBridge() && <button type="button" onClick={openNativeNotificationSettings}
        className="inline-flex min-h-[44px] items-center px-4 py-2.5 rounded-full font-bold text-sm bg-purple-50 text-purple-700 border-2 border-purple-200">
        <Settings size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("বিজ্ঞপ্তি Settings খুলুন", "Open notification Settings")}</button>}
      {msg && <p role="status" className="text-sm font-bold bg-purple-50 text-purple-800 rounded-xl p-3 break-words">{msg}</p>}
    </div>
  );
}
