"use client";
import { useEffect, useState } from "react";
import {
  NOTIF_CATEGORIES, NOTIF_CATEGORY_META, notifPref, setNotifPref,
  playCategoryTest, fireToast, type NotifCategory, type NotifPrefKind,
} from "@/lib/alerts";
import { useLang } from "@/lib/i18n";

// King 2026-12-28: "Konta order notification konta reminder notification…
// alada korle buja jaito" — prottek category alada naam/rong/sound/
// vibration/voice, ekhane per-category on/off + test button.
const VOICE_HINT: Record<NotifCategory, { bn: string; en: string }> = {
  order: { bn: "Voice: “নতুন অর্ডার এসেছে”", en: "Voice: “New order arrived”" },
  reminder: { bn: "Voice: “পণ্য যুক্ত করতে হবে”", en: "Voice: “পণ্য যুক্ত করতে হবে” (add product)" },
  stock: { bn: "Voice: “পণ্য যুক্ত করতে হবে” / “প্রোডাক্ট শেষ হয়ে গেছে”", en: "Voice: add product / product finished" },
  security: { bn: "Voice: “ক্রিমিনাল পাওয়া গেছে”", en: "Voice: “Criminal found”" },
  info: { bn: "Voice nai, halka bell", en: "No voice, soft bell" },
};

export default function NotificationCategories() {
  const { lang } = useLang();
  const bn = lang !== "en";
  const L = (b: string, e: string) => (bn ? b : e);
  const [prefs, setPrefs] = useState<Record<string, boolean>>({});
  useEffect(() => {
    const next: Record<string, boolean> = {};
    for (const c of NOTIF_CATEGORIES)
      for (const k of ["sound", "voice", "vibration"] as NotifPrefKind[])
        next[`${c}-${k}`] = notifPref(c, k);
    setPrefs(next);
  }, []);
  const toggle = (c: NotifCategory, k: NotifPrefKind) => {
    const v = !prefs[`${c}-${k}`];
    setNotifPref(c, k, v);
    setPrefs(p => ({ ...p, [`${c}-${k}`]: v }));
  };
  const test = async (c: NotifCategory) => {
    await playCategoryTest(c);
    const m = NOTIF_CATEGORY_META[c];
    fireToast({
      kind: c === "info" ? "info" : c,
      title: `${m.icon} ${bn ? m.bn : m.en} — ${L("টেস্ট", "test")}`,
      body: bn ? VOICE_HINT[c].bn : VOICE_HINT[c].en,
      href: "/reminders",
    });
  };
  return (
    <div className="bg-white rounded-3xl shadow-sm p-4 sm:p-5 mb-5">
      <h2 className="font-black text-lg mb-1">🔔 {L("Notification category alada", "Notification categories")}</h2>
      <p className="text-sm text-slate-500 mb-3">
        {L("Order, Reminder, Stock, Security/Criminal — prottektar alada sound, vibration ar voice. Shunlei bujhba konta ki. Test chaplei shona jabe.",
           "Order, Reminder, Stock and Security/Criminal each have their own sound, vibration and voice. Tap Test to hear it.")}
      </p>
      <div className="space-y-2.5">
        {NOTIF_CATEGORIES.map(c => {
          const m = NOTIF_CATEGORY_META[c];
          return (
            <div key={c} className={`border-l-8 ${m.border} bg-slate-50 rounded-2xl px-3.5 py-3`}>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`inline-flex items-center gap-1.5 font-black text-sm px-3 py-1.5 rounded-full ${m.bg} ${m.color}`}>
                  {m.icon} {bn ? m.bn : m.en}
                </span>
                <span className="text-xs text-slate-500 font-bold">{bn ? VOICE_HINT[c].bn : VOICE_HINT[c].en}</span>
                <button type="button" onClick={() => test(c)}
                  className="ml-auto grad text-white inline-flex min-h-[44px] items-center font-black text-sm px-4 py-2 rounded-full whitespace-nowrap">
                  ▶ {L("টেস্ট", "Test")}
                </button>
              </div>
              <div className="flex flex-wrap gap-2 mt-2.5">
                {(["sound", "voice", "vibration"] as NotifPrefKind[]).map(k => {
                  const on = prefs[`${c}-${k}`] !== false;
                  const label = k === "sound" ? L("শব্দ", "Sound") : k === "voice" ? L("ভয়েস", "Voice") : L("ভাইব্রেশন", "Vibration");
                  return (
                    <button key={k} type="button" aria-pressed={on} onClick={() => toggle(c, k)}
                      className={`inline-flex min-h-[44px] items-center font-black text-sm px-4 py-2 rounded-full whitespace-nowrap ${on ? "bg-green-100 text-green-700" : "bg-white text-slate-500 border-2 border-slate-200"}`}>
                      {label}: {on ? L("চালু", "On") : L("বন্ধ", "Off")}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
