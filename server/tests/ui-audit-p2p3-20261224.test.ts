import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

// King 2026-12-24: refresh security gate despite Email+TOTP ON (screenshot),
// operator same; Customers compact; UI audit P2/P3 — toast stack, search
// loading, order double-tap guard, home skeleton.
const read = (p: string) => readFileSync(join(__dirname, "..", "..", p), "utf8");

describe("admin refresh gate: stale cache never gates Email+TOTP ON", () => {
  const shell = read("admin/src/components/Shell.tsx");
  it("cached blocked is unverified, only fresh confirmed blocked gates", () => {
    expect(shell).toContain('if (cached === "ok") setSecurityGate("ok")');
    expect(shell).not.toContain('setSecurityGate(cached)');
    expect(shell).not.toContain('cached === "blocked" && !path.startsWith("/security")');
  });
  it("no short 8s race abandoning the check on a cold server", () => {
    expect(shell).not.toContain("security-check-timeout");
    expect(shell).not.toContain("withTimeout(8000)");
    expect(shell).toContain('api("/api/auth/security")');
    expect(shell).toContain("attempt < 1"); // one retry, then fail open
    expect(shell).toContain('prev === "blocked" ? prev : "ok"');
  });
  it("/me live flags sync the gate; operator-in-admin never gated", () => {
    expect(shell).toContain("d.user.security.highSecurityMet");
    expect(shell).toContain('localStorage.getItem("firoza-admin-role") !== "admin"');
    expect(shell).toContain("sec.email2faEnabled || sec.totpEnabled");
  });
  it("operator panel has no security gate at all", () => {
    const op = read("operator/src/components/Shell.tsx");
    expect(op).not.toContain("securityGate");
    expect(op).not.toContain('"/api/auth/security"');
  });
});

describe("toast stack + search loading (admin + operator)", () => {
  for (const p of ["admin", "operator"]) {
    const shell = read(`${p}/src/components/Shell.tsx`);
    it(`${p}: toasts dedupe, cap 3, bounded height`, () => {
      expect(shell).toContain("prev.slice(-2)");
      expect(shell).toContain("x.title === t.title");
      expect(shell).toContain("max-h-[55vh]");
      expect(shell).toContain("line-clamp-3");
    });
    it(`${p}: search shows spinner/searching/error, stale dimmed`, () => {
      expect(shell).toContain("const [searching, setSearching]");
      expect(shell).toContain("animate-spin");
      expect(shell).toContain("Searching…");
      expect(shell).toContain("Search failed");
      expect(shell).toContain('searching ? "opacity-60"');
    });
  }
});

describe("order double-tap guard (admin + operator orders)", () => {
  for (const p of ["admin", "operator"]) {
    const page = read(`${p}/src/app/orders/page.tsx`);
    it(`${p}: per-order sync guard disables every action`, () => {
      expect(page).toContain("busyRef.current.has(id)");
      expect(page).toContain("runOrderAction");
      expect(page).toContain("disabled={!!busyOrders[o._id]}");
      // next-status, status select, payment select, cancel, call, save
      expect(page.split("runOrderAction(o").length - 1).toBeGreaterThanOrEqual(6);
    });
  }
  it("checkout guard already present (client + guest)", () => {
    for (const p of ["client", "guest"]) {
      const page = read(`${p}/src/app/checkout/page.tsx`);
      expect(page).toContain("placingRef.current");
      expect(page).toContain("Idempotency-Key");
    }
  });
});

describe("customers compact + home skeleton", () => {
  for (const p of ["admin", "operator"]) {
    it(`${p} customers: compact cards, 3-col on xl`, () => {
      const page = read(`${p}/src/app/customers/page.tsx`);
      expect(page).toContain("xl:grid-cols-3");
      expect(page).toContain("rounded-2xl shadow-sm p-2.5");
      expect(page).toContain("w-10 h-10");
      expect(page).not.toContain("w-12 h-12");
    });
  }
  for (const p of ["client", "guest"]) {
    it(`${p} home: skeleton grid until all sections settle`, () => {
      const page = read(`${p}/src/app/page.tsx`);
      expect(page).toContain("data-home-skeleton");
      expect(page).toContain("!loaded && items.length === 0 ? skeletonGrid");
      expect(page).toContain("(!loaded || topRated.length > 0)");
      expect(page).not.toContain("finally(() => setLoaded(true))");
    });
  }
});
