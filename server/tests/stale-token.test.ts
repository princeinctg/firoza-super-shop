import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
describe("stale token handling (King: Invalid or expired token everywhere)", () => {
  it("operator+admin api clear stale token and redirect to login on 401", () => {
    for (const p of ["operator/src/lib/api.ts", "admin/src/lib/api.ts"]) {
      const s = read(p);
      expect(s).toContain('r.status === 401');
      expect(s).toContain('localStorage.removeItem("firoza-admin-token")');
      expect(s).toContain('/login?expired=1');
      // login/forgot/reset 401s must NOT clear/redirect (wrong password etc.)
      expect(s).toContain("/api/auth/login");
    }
  });
  it("operator has NO idle logout; manual logout revokes this device", () => {
    const s = read("operator/src/components/Shell.tsx");
    expect(s).not.toContain("idleLogout");
    expect(s).toMatch(/\/api\/auth\/logout|logoutCurrentDevice/); // manual logout revokes session
    expect(s + read("operator/src/lib/api.ts")).toContain("firoza-admin-refresh-token");
  });
  it("login pages explain expired session", () => {
    expect(read("operator/src/app/login/page.tsx")).toContain("সেশন শেষ হয়ে গেছে");
    expect(read("admin/src/app/login/page.tsx")).toContain("সেশন শেষ হয়ে গেছে");
  });
});
