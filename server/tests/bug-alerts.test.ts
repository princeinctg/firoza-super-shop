import { describe, it, expect } from "vitest";
import { sanitizeBugText, bugPagePath, bugFingerprint, bugDedupeKey } from "../src/bug-alerts";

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
});
