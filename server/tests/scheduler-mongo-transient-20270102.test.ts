import { describe, it, expect } from "vitest";
import {
  sanitizeBugText,
  bugFingerprint,
  isTransientMongoConnectionError,
} from "../src/bug-alerts";
import { runSchedulerJob } from "../api/index";

// King 2027-01-02 12:57-12:58 AM screenshot: Reminder + Guest expiry
// scheduler alerts, detail "connection <monitor> to <ip>:[hidden] closed".
const MONITOR_CLOSED = "connection <monitor> to 203.0.113.10:27017 closed";

describe("scheduler transient Mongo connection (2027-01-02)", () => {
  it("recognises the monitor-closed error as transient, real bugs not", () => {
    expect(isTransientMongoConnectionError(MONITOR_CLOSED)).toBe(true);
    expect(isTransientMongoConnectionError({ name: "MongoNetworkError", message: "boom" })).toBe(true);
    expect(isTransientMongoConnectionError("Cannot read properties of undefined")).toBe(false);
    expect(isTransientMongoConnectionError("MongoServerError: duplicate key")).toBe(false);
  });

  it("alert text hides the raw IP and port", () => {
    const s = sanitizeBugText(`Guest expiry scheduler fail • Detail: ${MONITOR_CLOSED}`);
    expect(s).not.toContain("203.0.113.10");
    expect(s).not.toContain("27017");
    expect(s).toContain("[hidden]");
  });

  it("reminder + guest-expiry monitor-closed share ONE incident fingerprint", () => {
    const a = { source: "cron", kind: "scheduler", message: "Reminder scheduler fail", detail: MONITOR_CLOSED };
    const b = { source: "cron", kind: "scheduler", message: "Guest expiry scheduler fail", detail: MONITOR_CLOSED };
    expect(bugFingerprint(a)).toBe(bugFingerprint(b));
    // A different real scheduler bug still fingerprints separately.
    const c = { source: "cron", kind: "scheduler", message: "Reminder scheduler fail", detail: "Cannot read properties of undefined" };
    expect(bugFingerprint(c)).not.toBe(bugFingerprint(a));
  });

  it("job retries once after transient Mongo error and recovers", async () => {
    let calls = 0;
    const job = async () => {
      calls++;
      if (calls === 1) throw new Error(MONITOR_CLOSED);
      return 7;
    };
    await expect(runSchedulerJob(job, 1)).resolves.toBe(7);
    expect(calls).toBe(2);
  });

  it("non-transient failure is not retried; transient twice still throws (alerts)", async () => {
    let calls = 0;
    await expect(runSchedulerJob(async () => { calls++; throw new Error("boom"); }, 1))
      .rejects.toThrow("boom");
    expect(calls).toBe(1);

    calls = 0;
    await expect(runSchedulerJob(async () => { calls++; throw new Error(MONITOR_CLOSED); }, 1))
      .rejects.toThrow("closed");
    expect(calls).toBe(2);
  });
});
