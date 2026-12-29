import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadEsm } from "../src/esm";

const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("King 2026-12-28 web-push ESM + Google signup + login alert", () => {
  it("loadEsm loads ESM-only web-push and jose", async () => {
    const wp: any = await loadEsm("web-push");
    expect(typeof (wp.generateVAPIDKeys || wp.default?.generateVAPIDKeys)).toBe("function");
    const jose: any = await loadEsm("jose");
    expect(typeof jose.SignJWT).toBe("function");
  });
  it("vercel bundle includes web-push transitive deps", () => {
    const v = read("server/vercel.json");
    for (const d of ["web-push", "asn1.js", "http_ece", "jws", "agent-base", "https-proxy-agent"])
      expect(v).toContain(d);
  });
  it("system-error notification is friendly, no raw error message", () => {
    const s = read("server/src/app.ts") + read("server/src/bug-alerts.ts");
    expect(s).not.toContain('message: String(err?.message || "Unknown server error")');
    expect(s).toContain("server-e technical problem");
  });
  it("register page has Google sign-up button", () => {
    const s = read("client/src/app/register/page.tsx");
    expect(s).toContain("/api/auth/google?");
    expect(s).toContain("Sign up with Google");
  });
  it("own login alert is Security, not Criminal label", () => {
    for (const panel of ["admin", "operator"]) {
      const s = read(`${panel}/src/lib/alerts.ts`);
      expect(s).toContain('en: "Security"');
      expect(s).toContain("isCriminalNotification");
      expect(s).toContain("login-confirm");
    }
    const app = read("server/src/app.ts");
    expect(app).toContain("login hoyeche — apni korsen?");
    expect(app).toContain("criminal na");
  });
});
