import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

// King 2026-12-24: admin refresh showed a stuck "Checking security…" card;
// operator panel must also open directly on refresh with no gate.
const read = (p: string) => readFileSync(join(__dirname, "..", "..", p), "utf8");

describe("admin refresh security gate", () => {
  const shell = read("admin/src/components/Shell.tsx");
  const api = read("admin/src/lib/api.ts");

  it("never replaces the page with a checking card", () => {
    expect(shell).not.toContain('securityGate === "checking"');
    expect(shell).toContain('securityGate === "blocked" && !path.startsWith("/security")');
  });

  it("caches the verified result and re-checks in background with retry", () => {
    expect(shell).toContain("firoza-admin-high-security");
    // 2026-12-24 screenshot fix: no 8s race, stale cached "blocked" never gates
    expect(shell).not.toContain("security-check-timeout");
    expect(shell).not.toContain("setSecurityGate(cached)");
    expect(shell).toContain("attempt < 1");
    expect(api).toContain("highSecurityMet");
    expect(api).toContain('localStorage.removeItem("firoza-admin-high-security")');
  });

  it("master rule unchanged: Email 2FA or TOTP counts, face alone does not", () => {
    expect(shell).toContain("sec.email2faEnabled || sec.totpEnabled");
    expect(shell).not.toContain("sec.faceEnabled ||");
  });
});

describe("operator refresh", () => {
  it("operator panel has no security gate and opens directly", () => {
    const shell = read("operator/src/components/Shell.tsx");
    expect(shell).not.toContain("securityGate");
    expect(shell).not.toContain("Checking security");
    expect(shell).not.toContain("/api/auth/security\"");
  });
});
