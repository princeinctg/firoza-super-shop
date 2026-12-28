import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import handler, {
  FAST_TICK_INTERVAL_MS,
  STATEMENT_TICK_INTERVAL_MS,
} from "../api/index";

const root = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

// King 2026-12-28: Render dropped, Vercel only — but setInterval
// schedulers (statements/reminders/guest-expiry) never run serverless.
// They now run via a throttled opportunistic tick on requests plus a
// daily Vercel Cron hitting GET /api/cron/tick.
describe("Vercel cron + opportunistic scheduler tick", () => {
  const oldSecret = process.env.CRON_SECRET;
  afterEach(() => {
    if (oldSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = oldSecret;
  });

  it("server/vercel.json: daily Hobby-safe cron, functions/rewrites kept", () => {
    const cfg = JSON.parse(read("server/vercel.json"));
    expect(cfg.functions["api/index.ts"].maxDuration).toBe(60);
    expect(cfg.rewrites).toEqual([{ destination: "/api/index", source: "/(.*)" }]);
    expect(cfg.crons).toEqual([{ path: "/api/cron/tick", schedule: "0 1 * * *" }]);
    // Hobby plan: at most one run per day — fixed minute+hour, rest *.
    const [minute, hour, dom, month, dow] = cfg.crons[0].schedule.split(" ");
    expect(minute).toMatch(/^\d+$/);
    expect(hour).toMatch(/^\d+$/);
    expect([dom, month, dow]).toEqual(["*", "*", "*"]);
  });

  it("throttle markers: reminders+guest 60s, statements 1h, fire-and-forget", () => {
    expect(FAST_TICK_INTERVAL_MS).toBe(60_000);
    expect(STATEMENT_TICK_INTERVAL_MS).toBe(60 * 60_000);
    const src = read("server/api/index.ts");
    for (const marker of [
      "fireDueReminders",
      "expireStaleGuestOrders",
      "runStatementScheduler",
      "maybeOpportunisticTick",
      "void (async () =>", // fire-and-forget, never blocks the request
      "/api/cron/tick",
      "CRON_SECRET",
      "Bearer ${secret}",
      "timingSafeEqual",
    ])
      expect(src, marker).toContain(marker);
    // Tick only after DB connect, on health and normal requests alike.
    expect(src.match(/maybeOpportunisticTick\(\);/g)?.length).toBeGreaterThanOrEqual(2);
    expect(src).toContain('mongoose.connection.readyState !== 1');
  });

  function mockRes() {
    const r: any = { statusCode: 0, body: null };
    r.status = (code: number) => { r.statusCode = code; return r; };
    r.json = (body: any) => { r.body = body; return r; };
    return r;
  }

  it("cron endpoint guard: CRON_SECRET set = Bearer required, GET only", async () => {
    process.env.CRON_SECRET = "test-cron-secret";
    // No Authorization header -> 401, schedulers never reached.
    let res = mockRes();
    await handler({ url: "/api/cron/tick", method: "GET", headers: {} }, res);
    expect(res.statusCode).toBe(401);
    expect(res.body.success).toBe(false);
    // Wrong Bearer -> 401.
    res = mockRes();
    await handler(
      { url: "/api/cron/tick", method: "GET", headers: { authorization: "Bearer wrong" } },
      res,
    );
    expect(res.statusCode).toBe(401);
    // Non-GET -> 405 even before auth.
    res = mockRes();
    await handler(
      { url: "/api/cron/tick", method: "POST", headers: { authorization: "Bearer test-cron-secret" } },
      res,
    );
    expect(res.statusCode).toBe(405);
  });
});
