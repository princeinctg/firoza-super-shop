import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
const root = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const panels = ["client", "guest", "admin", "operator"];

// King: fully automatic PWA update on every panel — new deployment is
// detected, downloaded in background, activated, and the app reloads
// itself when safe (never during checkout/payment/typing), no popup.
describe("automatic PWA update", () => {
  it("every panel registers SW with updateViaCache none + periodic/resume checks", () => {
    for (const p of panels) {
      const lib = read(`${p}/src/lib/pwa-update.ts`);
      expect(lib, p).toContain('updateViaCache: "none"');
      expect(lib, p).toContain("reg.update()");
      expect(lib, p).toContain("visibilitychange");
      expect(lib, p).toContain("60000");
      expect(lib, p).toContain("controllerchange");
      expect(lib, p).toContain("SKIP_WAITING");
      expect(read(`${p}/src/components/InstallApp.tsx`), p).toContain("initPwaAutoUpdate()");
    }
  });
  it("reload is safe: deferred on checkout/payment/typing, loop-guarded", () => {
    const lib = read("client/src/lib/pwa-update.ts");
    expect(lib).toContain("checkout|payment");
    expect(lib).toContain("data-pwa-update-block");
    expect(lib).toContain("firoza-transaction-active");
    expect(lib).toContain("firoza-pwa-reloaded-at");
    expect(lib).toContain("15000");
    // deployment detection even when sw.js bytes are unchanged
    expect(lib).toContain("assetSignature");
    expect(lib).toContain('cache: "no-store"');
  });
  it("service workers: skipWaiting, claim, versioned cache cleanup, network-first HTML", () => {
    for (const p of panels) {
      const sw = read(`${p}/public/sw.js`);
      expect(sw, p).toMatch(/firoza-(?:\w+-)?pwa-v\d+/);
      expect(sw, p).toContain("skipWaiting");
      expect(sw, p).toContain("clients.claim");
      expect(sw, p).toContain("caches.delete");
      expect(sw, p).toContain('req.mode === "navigate"');
      expect(sw, p).toContain('cache: "no-store"');
      expect(sw, p).toContain("/_next/static/");
    }
    // push preserved where it existed
    for (const p of ["client", "admin", "operator"]) {
      expect(read(`${p}/public/sw.js`), p).toContain('addEventListener("push"');
    }
  });
  it("headers: sw.js/manifest/HTML no-cache; manifest has id", () => {
    for (const p of panels) {
      const cfg = read(`${p}/next.config.mjs`);
      expect(cfg, p).toContain('source: "/sw.js"');
      expect(cfg, p).toContain("no-cache, no-store, must-revalidate");
      expect(cfg, p).toContain("Service-Worker-Allowed");
      const mf = JSON.parse(read(`${p}/public/manifest.webmanifest`));
      expect(mf.id, p).toBe("/");
      expect(mf.display, p).toBe("standalone");
    }
  });
});
