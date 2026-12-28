import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import fs from "fs";
import path from "path";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";

// King 2026-12-24: app Google button kaj kore na + app fast koro.
// Google blocks OAuth in Android WebView; APK opens system browser with
// ?app=<panel>, server redirects back via firoza-<panel>:// deep link.
describe("app google deep-link flow", () => {
  let mongo: MongoMemoryServer, app: any;
  const prevId = process.env.GOOGLE_CLIENT_ID, prevSecret = process.env.GOOGLE_CLIENT_SECRET;
  beforeAll(async () => {
    process.env.GOOGLE_CLIENT_ID = "test-client-id";
    process.env.GOOGLE_CLIENT_SECRET = "test-secret";
    mongo = await MongoMemoryServer.create();
    await mongoose.connect(mongo.getUri());
    await seedAll();
    app = createApp();
  }, 120000);
  afterAll(async () => {
    if (prevId === undefined) delete process.env.GOOGLE_CLIENT_ID; else process.env.GOOGLE_CLIENT_ID = prevId;
    if (prevSecret === undefined) delete process.env.GOOGLE_CLIENT_SECRET; else process.env.GOOGLE_CLIENT_SECRET = prevSecret;
    await mongoose.disconnect(); await mongo.stop();
  });

  it("app start redirects to Google (browser) with state", async () => {
    const r = await request(app).get("/api/auth/google")
      .query({ panel: "admin", app: "admin", return_to: "https://firoza-super-shop.vercel.app" });
    expect(r.status).toBe(302);
    expect(new URL(r.headers.location).hostname).toBe("accounts.google.com");
  });

  it("callback with bad state in app mode does not leak tokens", async () => {
    const r = await request(app).get("/api/auth/google/callback")
      .query({ state: "bad", code: "x" });
    expect(r.status).toBe(302);
    expect(r.headers.location).toContain("/login?error=google_failed");
    expect(r.headers.location).not.toContain("token=");
  });

  it("native wrappers intercept Google and handle deep link", () => {
    const root = path.join(__dirname, "..", "..");
    const files: Record<string, string> = {
      customer: "mobile/native/src/com/firoza/supershop/MainActivity.java",
      admin: "admin-mobile/native/src/com/firoza/supershop/admin/MainActivity.java",
      operator: "operator-mobile/native/src/com/firoza/supershop/operator/MainActivity.java",
    };
    for (const [role, rel] of Object.entries(files)) {
      const java = fs.readFileSync(path.join(root, rel), "utf8");
      // operator shell inlines u.getHost(); customer/admin hoist it to `host`
      expect(java).toMatch(/API_HOST\.equals\((host|u\.getHost\(\))\)/);
      expect(java).toContain('"/api/auth/google"');
      expect(java).toContain("openInBrowser");
      expect(java).toContain(`firoza-${role}`);
      const manifest = fs.readFileSync(
        path.join(root, rel.split("/src/")[0], "AndroidManifest.xml"), "utf8");
      expect(manifest).toContain(`android:scheme="firoza-${role}"`);
      expect(manifest).toContain("singleTask");
    }
  });

  it("product images via Vercel CDN optimizer, width-bucketed (fast app)", () => {
    // King CDN 2026-12-24: direct MongoDB pics measured ~1.0-1.3s each;
    // /api/images/ now routes through the owner Vercel optimizer (edge
    // HIT + 1y cache), NOT returned raw and NOT a second local optimizer.
    const root = path.join(__dirname, "..", "..");
    for (const panel of ["client", "guest", "admin", "operator"]) {
      const src = fs.readFileSync(path.join(root, panel, "src/lib/image.ts"), "utf8");
      expect(src, panel).toContain('if (s.includes("/api/images/")) {');
      expect(src, panel).toContain("const bw = width <= 480 ? 480 : width <= 750 ? 750 : 1080;");
      expect(src, panel).toContain("https://firoza-super-shop-wv57.vercel.app/_next/image?url=${encodeURIComponent(s)}&w=${bw}&q=72");
      expect(src, panel).not.toContain('if (s.includes("/api/images/")) return s;');
    }
  });
});
