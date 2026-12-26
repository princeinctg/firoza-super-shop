import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import request from "supertest";
import { createApp, publicApiBase, rewriteLegacyHosts } from "../src/app";

const root = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

// King 2026-12-27: "Render ekdom bad, Vercel e daw" — product pics were
// invisible because DB image URLs + panel fallback still pointed at the
// suspended Render host. Vercel only, stale env ignored.
describe("Vercel only (no Render)", () => {
  it("panels + native source carry no Render host URL", () => {
    const files = [
      "client/src/lib/api.ts", "guest/src/lib/api.ts",
      "admin/src/lib/api.ts", "operator/src/lib/api.ts",
      "client/src/lib/image.ts", "guest/src/lib/image.ts",
      "admin/src/lib/image.ts", "operator/src/lib/image.ts",
      "client/next.config.mjs", "guest/next.config.mjs", "admin/next.config.mjs",
      "admin/public/fix-bisk-club.html",
      "mobile/App.tsx", "admin-mobile/App.tsx", "operator-mobile/App.tsx",
      "admin-mobile/native/src/com/firoza/supershop/admin/AlertService.java",
      "operator-mobile/native/src/com/firoza/supershop/operator/AlertService.java",
    ];
    for (const f of files) {
      const src = read(f);
      expect(src, f).not.toMatch(/https?:\/\/[a-z0-9.-]*onrender\.com/i);
      expect(src, f).not.toContain("RENDER_API");
    }
    for (const p of ["client", "guest", "admin", "operator"])
      expect(read(`${p}/src/lib/api.ts`), p).toContain("https://firoza-api-backup.vercel.app");
  });

  it("legacy DB image/panel URLs rewrite to Vercel", () => {
    const out = rewriteLegacyHosts({
      images: ["https://firoza-super-shop-server.onrender.com/api/images/abc"],
      admin: "https://firoza-super-shop-admin.onrender.com/orders",
      nested: [{ u: "https://firoza-super-shop.onrender.com/track" }],
    });
    expect(out.images[0]).toBe("https://firoza-api-backup.vercel.app/api/images/abc");
    expect(out.admin).toBe("https://firoza-super-shop.vercel.app/orders");
    expect(out.nested[0].u).toBe("https://firoza-super-shop-wv57.vercel.app/track");
  });

  it("stale Render API_URL/PUBLIC_API_URL env is ignored", () => {
    const oldApi = process.env.API_URL, oldPub = process.env.PUBLIC_API_URL, oldEnv = process.env.NODE_ENV;
    process.env.API_URL = "https://firoza-super-shop-server.onrender.com";
    process.env.PUBLIC_API_URL = "https://firoza-super-shop-server.onrender.com";
    process.env.NODE_ENV = "production";
    try { expect(publicApiBase()).toBe("https://firoza-api-backup.vercel.app"); }
    finally {
      if (oldApi === undefined) delete process.env.API_URL; else process.env.API_URL = oldApi;
      if (oldPub === undefined) delete process.env.PUBLIC_API_URL; else process.env.PUBLIC_API_URL = oldPub;
      if (oldEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = oldEnv;
    }
  });

  it("CORS: Vercel origins allowed, old Render origin denied", async () => {
    const app = createApp();
    const ok = await request(app).options("/api/auth/login")
      .set("Origin", "https://firoza-super-shop-wv57.vercel.app")
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "content-type");
    expect(ok.headers["access-control-allow-origin"]).toBe("https://firoza-super-shop-wv57.vercel.app");
    const bad = await request(app).options("/api/auth/login")
      .set("Origin", "https://firoza-super-shop.onrender.com")
      .set("Access-Control-Request-Method", "POST")
      .set("Access-Control-Request-Headers", "content-type");
    expect(bad.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
