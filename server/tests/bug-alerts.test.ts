import { describe, it, expect } from "vitest";
import { sanitizeBugText, bugPagePath, bugFingerprint, bugDedupeKey, isHarmlessClientAbort, bugIncidentWindowMs, reportBug } from "../src/bug-alerts";

describe("bug alerts (King: bug hole Admin notification + email)", () => {
  it("sanitizes PII/secrets from payloads", () => {
    const s = sanitizeBugText("fail for a@b.com phone 01712345678 otp 123456 password=hunter2 Bearer abc.def https://x.com/p?code=9999");
    expect(s).not.toContain("a@b.com");
    expect(s).not.toContain("01712345678");
    expect(s).not.toContain("123456");
    expect(s).not.toContain("hunter2");
    expect(s).not.toContain("code=9999");
  });
  it("page path drops query string", () => {
    expect(bugPagePath("/checkout?token=abc")).toBe("/checkout");
    expect(bugPagePath("https://evil.example/x")).toBe("/");
  });
  it("same error dedupes within the hour, different error does not", () => {
    const a = { source: "customer-web", kind: "js-error", message: "Cannot read x of undefined 42", page: "/shop" };
    const b = { ...a, message: "Cannot read x of undefined 99" };
    const c = { ...a, message: "Other crash" };
    const now = new Date("2026-12-28T19:00:00Z");
    expect(bugFingerprint(a)).toBe(bugFingerprint(b));
    expect(bugDedupeKey(a, now)).toBe(bugDedupeKey(b, now));
    expect(bugDedupeKey(a, now)).not.toBe(bugDedupeKey(c, now));
    expect(bugDedupeKey(a, now)).not.toBe(bugDedupeKey(a, new Date("2026-12-28T20:00:00Z")));
  });
  it("harmless socket/client-abort errors never alert (King 2026-12-29 1:56 AM)", async () => {
    for (const detail of [
      "This socket has been ended by the other party",
      "write EPIPE", "ECONNRESET", "ECONNABORTED", "ERR_SOCKET_CLOSED",
      "socket hang up", "write after end", "premature close",
      "client disconnected", "connection reset by peer",
    ]) expect(isHarmlessClientAbort("Reminder scheduler fail", detail)).toBe(true);
    expect(isHarmlessClientAbort({ code: "EPIPE", message: "broken pipe" })).toBe(true);
    const r = await reportBug({ source: "cron", kind: "scheduler",
      message: "Reminder scheduler fail", detail: "This socket has been ended by the other party" });
    expect(r).toEqual({ created: false });
  });
  it("real scheduler failure still alerts, deduped 24h rolling (DB claim)", () => {
    expect(isHarmlessClientAbort("Reminder scheduler fail", "MongoServerError: connection timed out")).toBe(false);
    expect(isHarmlessClientAbort("Reminder scheduler fail", "Cannot read properties of undefined")).toBe(false);
    expect(bugIncidentWindowMs("scheduler")).toBe(24 * 3600_000);
    expect(bugIncidentWindowMs("server-error")).toBe(3600_000);
  });
});

describe("King 2026-12-29: criminal label + bug spam", () => {
  it("operator block/unblock/emergency = Security, criminal na (admin+operator)", async () => {
    const fs = await import("fs");
    for (const f of ["../../admin/src/lib/alerts.ts", "../../operator/src/lib/alerts.ts"]) {
      const s = fs.readFileSync(require("path").join(__dirname, f), "utf8");
      expect(s).toContain("operator-blocked|operator-unblocked|operator-emergency");
      expect(s).not.toMatch(/unknown-staff\|blocked\|theft/);
    }
    for (const f of ["../../admin/src/components/Shell.tsx", "../../operator/src/components/Shell.tsx"]) {
      const s = fs.readFileSync(require("path").join(__dirname, f), "utf8");
      expect(s).toContain("isCriminalNotification(n.type, n.title)");
    }
  });
  it("scheduler secureConnect timeout + transient network spam na", async () => {
    expect(isHarmlessClientAbort("Reminder scheduler fail",
      "Socket 'secureConnect' timed out after 32832ms (connectTimeoutMS: 10000)")).toBe(true);
    expect(isHarmlessClientAbort("API network", "Failed to fetch")).toBe(true);
    const r = await reportBug({ source: "cron", kind: "scheduler",
      message: "Reminder scheduler fail",
      detail: "Socket 'secureConnect' timed out after 32832ms" });
    expect(r).toEqual({ created: false });
    expect(bugIncidentWindowMs("api-network")).toBe(24 * 3600_000);
    // api-network fingerprint: alada endpoint holeo ek incident
    const a = { source: "admin-web", kind: "api-network", message: "API network /api/admin/orders", page: "/products" };
    const b = { source: "admin-web", kind: "api-network", message: "API network /api/admin/products", page: "/orders" };
    expect(bugFingerprint(a)).toBe(bugFingerprint(b));
  });
});
