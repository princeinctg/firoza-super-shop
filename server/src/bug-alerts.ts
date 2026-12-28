// King 2026-12-28: "kono option choltase na, bug hole admin kache
// notification ashbe" — any broken option/feature must alert Admin.
// One deduped System/Bug notification per error per hour (DB dedupeKey
// hour bucket + in-memory guard), friendly Bangla/English summary first,
// technical detail after it (Admin-only rows: roles admin/manager).
// Payloads are sanitized: no passwords, OTPs, tokens, emails, phones.
import crypto from "crypto";
import { Notification, Setting } from "./models";
import { adminEmails, sendMail, esc } from "./email";
import { notifyStaff } from "./staff-notifications";

export interface BugReportInput {
  source: string;        // customer-web | admin-web | operator-web | server | cron | health
  kind: string;          // js-error | unhandled-rejection | react-boundary | api-5xx | api-network | server-error | provider | scheduler | health-down | health-recovered | test
  message: string;
  detail?: string;
  page?: string;         // path only, no query string
  panel?: string;
  userAgent?: string;
}

const SENSITIVE = [
  /[\w.+-]+@[\w-]+\.[\w.]+/g,                                  // emails
  /\b(?:\+?880|0)1[3-9]\d{8}\b/g,                              // BD mobiles
  /\b\d{4,}\b/g,                                               // OTPs / long numbers
  /(password|otp|token|secret|authorization|cookie|api[-_ ]?key)\s*[:=]\s*\S+/gi,
  /Bearer\s+[\w.-]+/gi,
  /https?:\/\/[^\s?#]+(?:\?[^\s#]*)?/gi,                       // URLs (query may carry codes)
];
export function sanitizeBugText(raw: unknown, max = 500): string {
  let s = String(raw ?? "").replace(/\s+/g, " ").trim();
  for (const re of SENSITIVE) s = s.replace(re, "[hidden]");
  return s.slice(0, max);
}
export const bugPagePath = (raw: unknown): string => {
  const s = String(raw ?? "").split(/[?#]/)[0].trim();
  return (/^\/[\w\-./]*$/.test(s) ? s : "/").slice(0, 160);
};
export function bugFingerprint(input: BugReportInput): string {
  const norm = sanitizeBugText(input.message, 200).toLowerCase()
    .replace(/\d+/g, "#").replace(/[^a-z\u0980-\u09FF# ]+/g, " ").replace(/\s+/g, " ").trim();
  return crypto.createHash("sha256")
    .update(`${input.source}|${input.kind}|${bugPagePath(input.page)}|${norm}`)
    .digest("hex").slice(0, 24);
}
export const bugDedupeKey = (input: BugReportInput, now = new Date()) =>
  `bug:${bugFingerprint(input)}:${now.toISOString().slice(0, 13)}`; // 1 per error per hour

const PANEL_BN: Record<string, string> = {
  "customer-web": "Customer website/app", "admin-web": "Admin panel",
  "operator-web": "Operator panel", server: "Server", cron: "Scheduler",
  health: "Health check",
};
const KIND_BN: Record<string, string> = {
  "js-error": "ekta option kaj kortese na (JS error)",
  "unhandled-rejection": "ekta option kaj kortese na",
  "react-boundary": "page crash koreche",
  "api-5xx": "server error (5xx)", "api-network": "server-e pouchano jacche na",
  "server-error": "server-e technical problem", provider: "bahirer service (payment/Google/OTP/push) fail",
  scheduler: "scheduler/cron fail", "health-down": "service down",
  "health-recovered": "service abar chalu", test: "test alert",
};

export async function bugAlertSettings(): Promise<{ emailEnabled: boolean; notificationEnabled: boolean }> {
  const s: any = await Setting.findOne({ key: "bugAlerts" }).catch(() => null);
  return { emailEnabled: s?.bugAlerts?.emailEnabled !== false,
           notificationEnabled: s?.bugAlerts?.notificationEnabled !== false };
}
export async function emailBugAlert(title: string, message: string, dedupe: string): Promise<number> {
  try {
    const settings = await bugAlertSettings();
    if (!settings.emailEnabled && !dedupe.includes(":test:")) return 0;
    const recipients = await adminEmails();
    const text = `${message}\n\nAdmin panel: https://firoza-super-shop.vercel.app/reminders`;
    const html = `<div style="font-family:sans-serif"><h2>${esc(title)}</h2><p>${esc(message)}</p><p><a href="https://firoza-super-shop.vercel.app/reminders">Admin Notification khulun / Open Admin notifications</a></p></div>`;
    const results = await Promise.allSettled(recipients.map(to =>
      sendMail(to, title, html, text, { type: "bug-alert", dedupeKey: `email:${dedupe}:${to}` })));
    return results.filter(r => r.status === "fulfilled" && (r.value as any)?.status === "sent").length;
  } catch (e: any) { console.error("bug alert email failed:", e?.message); return 0; }
}
const recent = new Map<string, number>();
export async function reportBug(input: BugReportInput): Promise<{ created: boolean; emailed?: number }> {
  try {
    const key = bugDedupeKey(input);
    const now = Date.now();
    if (input.kind !== "test" && now - (recent.get(key) || 0) < 3600_000) return { created: false };
    recent.set(key, now);
    if (recent.size > 500) for (const [k, v] of recent) if (now - v > 3600_000) recent.delete(k);
    const panel = PANEL_BN[input.source] || input.source;
    const what = KIND_BN[input.kind] || "bug";
    const recovered = input.kind === "health-recovered";
    const title = recovered
      ? `✅ Thik hoyeche / Recovered: ${sanitizeBugText(input.message, 90)}`
      : `🐞 Bug alert: ${panel} — ${what}`;
    const detail = [
      sanitizeBugText(input.message, 300),
      input.detail ? `Detail: ${sanitizeBugText(input.detail, 400)}` : "",
      input.page ? `Page: ${bugPagePath(input.page)}` : "",
      input.userAgent ? `Device: ${sanitizeBugText(input.userAgent, 160)}` : "",
      `Time: ${new Date().toISOString()}`,
    ].filter(Boolean).join(" • ");
    const message =
      `${panel}-e problem: ${what}. Admin check korun. / A problem happened in ${panel}: ${what}. Please check. • ${detail}`;
    const settings = await bugAlertSettings();
    let created = false;
    if (settings.notificationEnabled || input.kind === "test") {
      const r = await notifyStaff({
        title, message, type: recovered ? "bug-recovered" : "bug-alert",
        category: "system", link: "/reminders", roles: ["admin", "manager"],
        dedupeKey: input.kind === "test" ? `bug:test:${now}` : key,
        meta: { bug: true, source: input.source, kind: input.kind, page: bugPagePath(input.page) },
      });
      created = r.created;
    }
    // King: notification + EMAIL both, same dedupe incident.
    const emailed = (created || !settings.notificationEnabled || input.kind === "test")
      ? await emailBugAlert(title, message, input.kind === "test" ? `bug:test:${now}` : key) : 0;
    return { created, emailed };
  } catch { return { created: false }; } // alerting must never crash the shop
}

// ---- Health watchdog (cron tick): panels/API/AI down -> one alert per
// incident, recovery notice when back. State = last health notification
// in DB (meta.healthTarget), so warm/cold instances agree.
const HEALTH_TARGETS: { name: string; url: string }[] = [
  { name: "Customer website", url: process.env.HEALTH_CUSTOMER_URL || "https://firoza-super-shop-wv57.vercel.app/" },
  { name: "Admin panel", url: process.env.HEALTH_ADMIN_URL || "https://firoza-super-shop.vercel.app/" },
  { name: "Operator panel", url: process.env.HEALTH_OPERATOR_URL || "https://firoza-super-shop-1j8x.vercel.app/" },
  { name: "API", url: process.env.HEALTH_API_URL || "https://firoza-api-backup.vercel.app/api/health" },
  { name: "AI Camera", url: process.env.HEALTH_AI_URL || "https://firoza-ai.onrender.com/api/health" },
];
async function probe(url: string): Promise<boolean> {
  const c = new AbortController();
  const id = setTimeout(() => c.abort(), 12_000);
  try {
    const r = await fetch(url, { signal: c.signal, cache: "no-store" } as any);
    return r.status < 500;
  } catch { return false; } finally { clearTimeout(id); }
}
export async function runHealthWatchdog(probeFn: (url: string) => Promise<boolean> = probe) {
  const results: Record<string, boolean> = {};
  for (const t of HEALTH_TARGETS) {
    const ok = await probeFn(t.url);
    results[t.name] = ok;
    const last: any = await Notification.findOne({ "meta.healthTarget": t.name })
      .sort({ createdAt: -1 }).select("meta createdAt").lean().catch(() => null);
    const wasDown = last?.meta?.healthState === "down";
    if (!ok && !wasDown) {
      await notifyStaff({
        title: `🐞 Bug alert: ${t.name} down / cholse na`,
        message: `${t.name} ekhon cholse na, Admin check korun. / ${t.name} is down, please check. • ${t.url} • ${new Date().toISOString()}`,
        type: "bug-alert", category: "system", link: "/reminders",
        roles: ["admin", "manager"],
        dedupeKey: `health:${t.name}:down:${new Date().toISOString().slice(0, 13)}`,
        meta: { bug: true, source: "health", kind: "health-down", healthTarget: t.name, healthState: "down" },
      }).catch(() => {});
      await emailBugAlert(`🐞 Bug alert: ${t.name} down / cholse na`,
        `${t.name} ekhon cholse na, Admin check korun. / ${t.name} is down. • ${new Date().toISOString()}`,
        `health:${t.name}:down:${new Date().toISOString().slice(0, 13)}`);
    } else if (ok && wasDown) {
      await notifyStaff({
        title: `✅ Thik hoyeche / Recovered: ${t.name} abar chalu`,
        message: `${t.name} abar cholse. / ${t.name} is back up. • ${new Date().toISOString()}`,
        type: "bug-recovered", category: "system", link: "/reminders",
        roles: ["admin", "manager"],
        dedupeKey: `health:${t.name}:up:${new Date().toISOString().slice(0, 13)}`,
        meta: { bug: true, source: "health", kind: "health-recovered", healthTarget: t.name, healthState: "up" },
      }).catch(() => {});
      await emailBugAlert(`✅ Thik hoyeche / Recovered: ${t.name} abar chalu`,
        `${t.name} abar cholse. / ${t.name} is back up. • ${new Date().toISOString()}`,
        `health:${t.name}:up:${new Date().toISOString().slice(0, 13)}`);
    }
  }
  return results;
}
