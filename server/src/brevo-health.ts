// King 2026-12-29: "Brevo shes hole?" — Brevo Free quota shesh / mail
// fail hole OTP + bug email bondho hote pare, kintu Admin in-app
// notification Brevo charai cholbe. Tai prottek Brevo result track kore
// quota-low/exhausted/failure-e Admin-ke in-app security notification
// (deduped), ar status Admin Notification page-e warning hishebe.
// Evidence: shop record-e Brevo Free 300/day (memory/topics, 2026-12-22
// theke). Env BREVO_DAILY_LIMIT diye bodlano jabe; count-ta shop-er
// nijer EmailLog theke (Brevo account-er onno usage ekhane dekha jai na,
// tai warning-e "shop-recorded" bola hoi, fake exact claim na).
import { EmailLog, EmailQueue, Setting } from "./models";
import { notifyStaff } from "./staff-notifications";

export type BrevoFailureKind = "quota" | "auth-ip" | "not-configured" | "transient" | "other";
export const brevoDailyLimit = () => {
  const n = Number(process.env.BREVO_DAILY_LIMIT);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 300;
};
export function classifyBrevoError(error: unknown): BrevoFailureKind {
  const t = String((error as any)?.message || error || "").toLowerCase();
  if (/not set|not-configured|brevo_api_key|email_from/.test(t)) return "not-configured";
  if (/quota|credit|insufficient|daily limit|monthly limit|limit exceeded|exceeded.*limit|too many emails|email.*limit|sending limit|out of credits|no credits/.test(t)
    || (/brevo 429/.test(t) && /limit|quota|credit/.test(t))) return "quota";
  if (/unauthorized|invalid api|api key|forbidden|ip.*(not|un)author|authoris|authoriz|sender.*(not|invalid)|brevo 40[13]/.test(t)) return "auth-ip";
  if (/brevo 429|brevo 5\d\d|timeout|timed out|fetch failed|network|econn|socket|abort/.test(t)) return "transient";
  return "other";
}
const dhakaDay = (d = new Date()) => new Intl.DateTimeFormat("en-CA",
  { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const dhakaMidnightUtc = (d = new Date()) => {
  // Dhaka = UTC+6, no DST.
  const day = dhakaDay(d);
  return new Date(`${day}T00:00:00+06:00`);
};
export async function brevoStatus(now = new Date()) {
  const limit = brevoDailyLimit();
  const [sentToday, failedToday, queuedCritical, s]: any[] = await Promise.all([
    EmailLog.countDocuments({ status: "sent", createdAt: { $gte: dhakaMidnightUtc(now) } }).catch(() => 0),
    EmailLog.countDocuments({ status: { $in: ["failed", "not-configured"] }, createdAt: { $gte: dhakaMidnightUtc(now) } }).catch(() => 0),
    EmailQueue.countDocuments({ status: "pending" }).catch(() => 0),
    Setting.findOne({ key: "brevoHealth" }).lean().catch(() => null),
  ]);
  const health = s?.brevoHealth || {};
  const pct = limit ? Math.round((sentToday / limit) * 100) : 0;
  return {
    configured: !!(process.env.BREVO_API_KEY && process.env.EMAIL_FROM),
    dailyLimit: limit, sentToday, failedToday, pct,
    level: !process.env.BREVO_API_KEY || !process.env.EMAIL_FROM ? "not-configured"
      : health.lastFailureKind === "quota" && health.lastFailureDay === dhakaDay(now) ? "exhausted"
      : pct >= 100 ? "exhausted" : pct >= 90 ? "critical" : pct >= 80 ? "low"
      : failedToday > 0 ? "failing" : "ok",
    lastFailureKind: health.lastFailureKind || null,
    lastFailureAt: health.lastFailureAt || null,
    lastSuccessAt: health.lastSuccessAt || null,
    queuedCritical,
  };
}
async function alertAdmin(kind: string, title: string, message: string, dedupeKey: string) {
  await notifyStaff({
    title, message, type: "brevo-alert", category: "security",
    link: "/reminders", roles: ["admin", "manager"], dedupeKey,
    meta: { brevo: true, kind },
  }).catch(() => {});
}
/** Call after EmailLog outcome is written. Never throws, never emails
 *  (email-i problem), in-app/push notification Brevo charai jai. */
export async function recordBrevoResult(input: {
  ok: boolean; type: string; error?: string; now?: Date;
}): Promise<void> {
  try {
    const now = input.now || new Date();
    const day = dhakaDay(now);
    if (input.ok) {
      await Setting.findOneAndUpdate({ key: "brevoHealth" },
        { $set: { "brevoHealth.lastSuccessAt": now } }, { upsert: true }).catch(() => {});
      const st = await brevoStatus(now);
      for (const threshold of [80, 90, 100]) {
        if (st.pct >= threshold) {
          await alertAdmin(`quota-${threshold}`,
            threshold >= 100 ? "🚨 ইমেইলের সীমা শেষ / Email limit reached"
              : `⚠️ ইমেইলের সীমা প্রায় শেষ (${st.pct}%) / Email limit almost reached (${st.pct}%)`,
            threshold >= 100
              ? `আজ দোকান থেকে ${st.sentToday}/${st.dailyLimit}টি ইমেইল গেছে। ওটিপি ও সমস্যার ইমেইল এখন নাও যেতে পারে — তবে অ্যাডমিন অ্যাপের নোটিফিকেশন চলবে। / ${st.sentToday}/${st.dailyLimit} emails sent from the shop today. OTP and problem-report emails may now stop — Admin app notifications will still work.`
              : `আজ দোকান থেকে ${st.sentToday}/${st.dailyLimit}টি ইমেইল গেছে। সীমা শেষ হলে ওটিপি ও সমস্যার ইমেইল বন্ধ হতে পারে — তবে অ্যাডমিন অ্যাপের নোটিফিকেশন চলবে। / ${st.sentToday}/${st.dailyLimit} emails sent from the shop today. If the limit ends, OTP and problem-report emails may stop — Admin app notifications will still work.`,
            `brevo:quota:${threshold}:${day}`);
          break; // highest crossed threshold only, deduped per day
        }
      }
      return;
    }
    const kind = classifyBrevoError(input.error);
    await Setting.findOneAndUpdate({ key: "brevoHealth" },
      { $set: { "brevoHealth.lastFailureKind": kind, "brevoHealth.lastFailureAt": now,
                "brevoHealth.lastFailureDay": day, "brevoHealth.lastFailureType": input.type } },
      { upsert: true }).catch(() => {});
    const dedupe = kind === "transient" || kind === "other"
      ? `brevo:fail:${kind}:${now.toISOString().slice(0, 13)}` // 1/hour
      : `brevo:fail:${kind}:${day}`; // quota/auth/config: 1/day
    const title = kind === "quota" ? "🚨 ইমেইলের সীমা শেষ — ওটিপি নাও যেতে পারে / Email limit reached — OTP may not be sent"
      : kind === "not-configured" ? "🚨 ইমেইল সেটআপ নেই — ওটিপি যাবে না / Email is not set up — OTP cannot be sent"
      : kind === "auth-ip" ? "🚨 ইমেইল সেবায় সমস্যা — ওটিপি পাঠানো যায়নি / Email service problem — OTP could not be sent"
      : "⚠️ ইমেইল পাঠানো যায়নি — ওটিপি দেরি হতে পারে / Email could not be sent — OTP may be delayed";
    await alertAdmin(kind, title,
      `ইমেইলটি পাঠানো যায়নি। ওটিপি ও সমস্যার ইমেইল বন্ধ বা দেরি হতে পারে — তবে অ্যাডমিন অ্যাপের নোটিফিকেশন চলছে। / The email was not sent. OTP and problem-report emails may stop or be delayed — Admin app notifications are still working.`,
      dedupe);
  } catch { /* safeguard must never break sending/shop */ }
}
