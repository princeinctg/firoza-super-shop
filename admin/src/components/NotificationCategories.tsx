"use client";
import { useEffect, useState } from "react";
import {
  NOTIF_CATEGORIES, NOTIF_CATEGORY_META, notifPref, setNotifPref,
  playCategoryTest, fireToast, type NotifCategory, type NotifPrefKind,
} from "@/lib/alerts";
import { useLang } from "@/lib/i18n";
import { api, isOperator } from "@/lib/api";

// King 2026-12-28: "Konta order notification konta reminder notification…
// alada korle buja jaito" — prottek category alada naam/rong/sound/
// vibration/voice, ekhane per-category on/off + test button.
const VOICE_HINT: Record<NotifCategory, { bn: string; en: string }> = {
  order: { bn: "Voice: “নতুন অর্ডার এসেছে”", en: "Voice: “New order arrived”" },
  payment: { bn: "Voice nai, halka bell (Royal na)", en: "No voice, soft bell (not Royal)" },
  return: { bn: "Voice: “রিটার্নের অনুরোধ এসেছে”", en: "Voice: “Return request arrived”" },
  cancel: { bn: "Voice: “অর্ডার বাতিল হয়েছে” (Soft Descending)", en: "Voice: “Order cancelled” (Soft Descending)" },
  reminder: { bn: "Voice: “পণ্য যুক্ত করতে হবে”", en: "Voice: “পণ্য যুক্ত করতে হবে” (add product)" },
  stock: { bn: "Voice: “পণ্য যুক্ত করতে হবে” / “প্রোডাক্ট শেষ হয়ে গেছে”", en: "Voice: add product / product finished" },
  security: { bn: "Voice: “নিরাপত্তা সতর্কতা” (সন্দেহজনক হলে “ক্রিমিনাল পাওয়া গেছে”)", en: "Voice: “Security alert” (suspicious only: “Criminal found”)" },
  bug: { bn: "Voice: “সিস্টেমে সমস্যা হয়েছে” + Admin email", en: "Voice: system problem + Admin email" },
  info: { bn: "Voice nai, halka bell", en: "No voice, soft bell" },
};

export default function NotificationCategories() {
  const { lang } = useLang();
  const bn = lang !== "en";
  const L = (b: string, e: string) => (bn ? b : e);
  const [prefs, setPrefs] = useState<Record<string, boolean>>({});
  const [bugEmail, setBugEmail] = useState(true);
  const [bugNotif, setBugNotif] = useState(true);
  const [bugMsg, setBugMsg] = useState("");
  const [brevo, setBrevo] = useState<any>(null);
  useEffect(() => {
    if (isOperator()) return;
    api("/api/admin/bug-alert/settings").then((r: any) => {
      setBugEmail(r.data?.emailEnabled !== false);
      setBugNotif(r.data?.notificationEnabled !== false);
      setBrevo(r.data?.brevo || null);
    }).catch(() => {});
  }, []);
  const saveBugSettings = async (emailEnabled: boolean, notificationEnabled: boolean) => {
    setBugEmail(emailEnabled); setBugNotif(notificationEnabled);
    try { await api("/api/admin/bug-alert/settings", { method: "PATCH", body: JSON.stringify({ emailEnabled, notificationEnabled }) }); }
    catch { setBugMsg(L("Save hoi nai", "Could not save")); }
  };
  const testBugAlert = async () => {
    await test("bug");
    if (isOperator()) return;
    try {
      const r: any = await api("/api/admin/bug-alert/test", { method: "POST", body: "{}" });
      setBugMsg(L(`Test pathano hoise — notification ${r.data?.created ? "✅" : "❌"}, email ${r.data?.emailed || 0} ta ✅`,
                  `Test sent — notification ${r.data?.created ? "✅" : "❌"}, email ${r.data?.emailed || 0} ✅`));
    } catch { setBugMsg(L("Test pathano jai nai ❌", "Test could not be sent ❌")); }
  };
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
      kind: c,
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
      {brevo && brevo.level !== "ok" && (
        <div className="mb-3 rounded-2xl bg-red-50 border-2 border-red-200 px-3.5 py-3 text-sm font-bold text-red-800" role="alert">
          🚨 {L(`ইমেইলের সীমা প্রায় শেষ: আজ ${brevo.sentToday}/${brevo.dailyLimit}টি ইমেইল গেছে (${brevo.pct}%), ব্যর্থ হয়েছে ${brevo.failedToday}টি। সীমা শেষ হলে ওটিপি ও সমস্যার ইমেইল নাও যেতে পারে — তবে অ্যাডমিন অ্যাপের নোটিফিকেশন চলবে।`,
                `Email limit almost reached: ${brevo.sentToday}/${brevo.dailyLimit} emails sent today (${brevo.pct}%), ${brevo.failedToday} failed. If the limit ends, OTP and problem-report emails may stop — Admin app notifications will still work.`)}
        </div>
      )}
      {brevo && brevo.level === "ok" && (
        <p className="mb-3 text-xs font-bold text-slate-500">✉️ Brevo: {brevo.sentToday}/{brevo.dailyLimit} {L("টি ইমেইল আজ গেছে", "emails sent today")} ({brevo.pct}%)</p>
      )}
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
                <button type="button" onClick={() => (c === "bug" ? testBugAlert() : test(c))}
                  className="ml-auto grad text-white inline-flex min-h-[44px] items-center font-black text-sm px-4 py-2 rounded-full whitespace-nowrap">
                  ▶ {L("টেস্ট", "Test")}
                </button>
              </div>
              {c === "bug" && !isOperator() && (
                <div className="flex flex-wrap gap-2 mt-2.5">
                  <button type="button" aria-pressed={bugNotif} onClick={() => saveBugSettings(bugEmail, !bugNotif)}
                    className={`inline-flex min-h-[44px] items-center font-black text-sm px-4 py-2 rounded-full whitespace-nowrap ${bugNotif ? "bg-green-100 text-green-700" : "bg-white text-slate-500 border-2 border-slate-200"}`}>
                    🐞 {L("Bug notification", "Bug notification")}: {bugNotif ? L("চালু", "On") : L("বন্ধ", "Off")}
                  </button>
                  <button type="button" aria-pressed={bugEmail} onClick={() => saveBugSettings(!bugEmail, bugNotif)}
                    className={`inline-flex min-h-[44px] items-center font-black text-sm px-4 py-2 rounded-full whitespace-nowrap ${bugEmail ? "bg-green-100 text-green-700" : "bg-white text-slate-500 border-2 border-slate-200"}`}>
                    ✉️ {L("Bug email", "Bug email")}: {bugEmail ? L("চালু", "On") : L("বন্ধ", "Off")}
                  </button>
                  {bugMsg && <span className="text-xs font-bold text-slate-600 self-center">{bugMsg}</span>}
                </div>
              )}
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
