// King 2026-12-27: Vercel only. This serverless entry runs the same
// Express app + same MongoDB on Vercel. Mongo connection is cached
// across warm invocations.
//
// Schedulers (statements/reminders/guest-expiry) have no long-lived
// process on Vercel, so they run two ways here:
//  1. Opportunistic throttled tick on normal requests (fire-and-forget
//     after DB connect): reminders + guest expiry at most once per
//     60s per warm instance, statements at most once per hour.
//  2. GET /api/cron/tick — Vercel Cron (server/vercel.json, daily,
//     Hobby-safe) runs all three and returns counts. When CRON_SECRET
//     is set in the Vercel project env, Vercel Cron sends it as
//     "Authorization: Bearer <CRON_SECRET>" and anything else is 401.
// All three jobs are idempotent / atomically claimed in MongoDB, so
// concurrent instances or an opportunistic+cron overlap cannot
// double-fire a reminder, double-expire an order, or resend a
// statement. Note: a fire-and-forget tick can be frozen when the
// response finishes; the daily cron + next request are the backstop.
import { timingSafeEqual } from "node:crypto";
import mongoose from "mongoose";
import { createApp } from "../src/app";
import { ensureIndexes } from "../src/models";
import { runStatementScheduler, processEmailQueue } from "../src/email";
import { fireDueReminders } from "../src/reminder-scheduler";
import { expireStaleGuestOrders } from "../src/guest-expiry";
import { reportBug, runHealthWatchdog, isTransientMongoConnectionError } from "../src/bug-alerts";

const app = createApp();
let connecting: Promise<unknown> | null = null;

// King 2026-12-28: Atlas M0 connection-limit alert. Mongoose default
// maxPoolSize is 100 PER instance, and Vercel runs many warm instances,
// so the cluster limit (M0: 500) fills fast. Serverless instances each
// serve few concurrent requests: a tiny pool + idle close is enough and
// keeps total connections far below the limit.
export const MONGO_POOL_OPTIONS = {
  maxPoolSize: 5,
  minPoolSize: 0,
  maxIdleTimeMS: 60_000,
  serverSelectionTimeoutMS: 15_000,
} as const;

function ensureDb(): Promise<unknown> {
  if (mongoose.connection.readyState === 1) return Promise.resolve();
  if (!connecting) {
    connecting = mongoose
      .connect(process.env.MONGODB_URI || "", { ...MONGO_POOL_OPTIONS })
      .then(() => ensureIndexes().catch(() => null))
      .catch((e) => { connecting = null; throw e; });
  }
  return connecting;
}

// --- Scheduler tick (serverless replacement for setInterval) ---
export const FAST_TICK_INTERVAL_MS = 60_000; // reminders + guest expiry
export const STATEMENT_TICK_INTERVAL_MS = 60 * 60_000; // statements: 1/hour
let lastFastTickAt = 0;
let lastStatementTickAt = 0;
let fastTickRunning = false;
let statementTickRunning = false;

/** King 2027-01-02: Atlas closed the idle monitor connection between
 *  60s ticks; the job's first query failed and alerted Admin. Jobs are
 *  idempotent/atomically claimed, so one retry after a short pause
 *  (driver reconnects) is safe and turns a transient blip into a
 *  silent recovery. Real failures still throw and alert. */
export async function runSchedulerJob<T>(fn: () => Promise<T>, retryDelayMs = 1_000): Promise<T> {
  try {
    return await fn();
  } catch (e: any) {
    if (!isTransientMongoConnectionError(e)) throw e;
    await new Promise((r) => setTimeout(r, retryDelayMs));
    return fn();
  }
}

function maybeOpportunisticTick(): void {
  if (mongoose.connection.readyState !== 1) return;
  const now = Date.now();
  if (!fastTickRunning && now - lastFastTickAt >= FAST_TICK_INTERVAL_MS) {
    lastFastTickAt = now;
    fastTickRunning = true;
    // Fire-and-forget: never delay or fail the customer's request.
    void (async () => {
      try { await runSchedulerJob(fireDueReminders); } catch (e: any) { console.error("Reminder tick:", e?.message); void reportBug({ source: "cron", kind: "scheduler", message: "Reminder scheduler fail", detail: e?.message }); }
      try { await runSchedulerJob(expireStaleGuestOrders); } catch (e: any) { console.error("Guest expiry tick:", e?.message); void reportBug({ source: "cron", kind: "scheduler", message: "Guest expiry scheduler fail", detail: e?.message }); }
    })().finally(() => { fastTickRunning = false; });
  }
  if (!statementTickRunning && now - lastStatementTickAt >= STATEMENT_TICK_INTERVAL_MS) {
    lastStatementTickAt = now;
    statementTickRunning = true;
    void processEmailQueue().catch(() => {});
    void runSchedulerJob(runStatementScheduler)
      .catch((e: any) => { console.error("Statement tick:", e?.message); void reportBug({ source: "cron", kind: "scheduler", message: "Statement scheduler fail", detail: e?.message }); })
      .finally(() => { statementTickRunning = false; });
  }
}

function cronAuthorized(req: any): boolean {
  const secret = process.env.CRON_SECRET || "";
  if (!secret) return true; // not configured yet: endpoint still idempotent
  const given = String(req.headers?.authorization || "");
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function handleCronTick(req: any, res: any) {
  if (String(req.method || "GET").toUpperCase() !== "GET")
    return res.status(405).json({ success: false, message: "Method not allowed" });
  if (!cronAuthorized(req))
    return res.status(401).json({ success: false, message: "Unauthorized" });
  try {
    await ensureDb();
  } catch {
    return res.status(503).json({ success: false, message: "Database connection failed, try again" });
  }
  const [reminders, guestExpired, statements, health, emailQueue] = await Promise.allSettled([
    runSchedulerJob(fireDueReminders),
    runSchedulerJob(expireStaleGuestOrders),
    runSchedulerJob(runStatementScheduler),
    runHealthWatchdog(), // King: panel/API/AI down hole Admin notification + email
    processEmailQueue(), // King: Brevo fire ashle queued bug email abar jai
  ]);
  for (const [name, r] of [["Reminder", reminders], ["Guest expiry", guestExpired], ["Statement", statements]] as const)
    if (r.status === "rejected")
      void reportBug({ source: "cron", kind: "scheduler", message: `${name} scheduler fail`, detail: String((r.reason as any)?.message || r.reason) });
  // A full cron run also resets the opportunistic throttles.
  lastFastTickAt = Date.now();
  lastStatementTickAt = Date.now();
  const errors: Record<string, string> = {};
  if (reminders.status === "rejected") errors.reminders = String(reminders.reason?.message || reminders.reason);
  if (guestExpired.status === "rejected") errors.guestExpired = String(guestExpired.reason?.message || guestExpired.reason);
  if (statements.status === "rejected") errors.statements = String(statements.reason?.message || statements.reason);
  const sent = statements.status === "fulfilled" ? statements.value : [];
  return res.status(200).json({
    success: Object.keys(errors).length === 0,
    reminders: reminders.status === "fulfilled" ? reminders.value : 0,
    guestExpired: guestExpired.status === "fulfilled" ? guestExpired.value : 0,
    statements: sent.length,
    statementKeys: sent,
    health: health.status === "fulfilled" ? health.value : undefined,
    emailQueue: emailQueue.status === "fulfilled" ? emailQueue.value : undefined,
    ...(Object.keys(errors).length ? { errors } : {}),
  });
}

export default async function handler(req: any, res: any) {
  const path = String(req.url || "").split("?")[0];
  if (path === "/api/cron/tick") return handleCronTick(req, res);
  // Health/root must answer even if the DB is unreachable, so a deploy can
  // be verified (build marker + db state) instead of masking as a 503/500.
  // Audit bug 7: API root "/" returned a raw 500 — it now serves the same
  // friendly health JSON as /api/health, without waiting on the DB first.
  if (path === "/api/health" || path === "/" || path === "/api" || path === "/api/index") {
    if (path === "/" || path === "/api/index") return res.status(200).json({success:true,service:"firoza-super-shop",build:"vercel-api-v4",message:"Firoza Super Shop API is running",health:"/api/health",products:"/api/products",appVersion:"/api/app-version"});
    // Wait briefly for the lazy connection so health does not falsely
    // report db:"disconnected" on a cold instance while products work
    // (King keep-alive false alarm 2026-12-27). Still answer 200 with
    // the real db state if the DB is genuinely unreachable.
    await Promise.race([
      ensureDb().catch(() => null),
      new Promise((r) => setTimeout(r, 10_000)),
    ]);
    maybeOpportunisticTick();
    return app(req, res);
  }
  try {
    await ensureDb();
  } catch {
    res.status(503).json({ success: false, message: "Database connection failed, try again" });
    return;
  }
  maybeOpportunisticTick();
  return app(req, res);
}
