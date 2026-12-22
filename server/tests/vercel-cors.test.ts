import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import request from "supertest";
import { createApp } from "../src/app";

const root = path.resolve(__dirname, "../..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

// King (2026-12-22): admin on Vercel (firoza-super-shop.vercel.app) login
// showed "server unreachable" — that origin was missing from CORS, and
// admin/operator API fallback was still localhost without env.
describe("Vercel admin CORS + API fallback", () => {
  it("preflight from every known Firoza Vercel origin is allowed", async () => {
    const app = createApp();
    for (const origin of [
      "https://firoza-super-shop-wv57.vercel.app", // customer
      "https://firoza-super-shop-ezj6.vercel.app", // customer (old)
      "https://firoza-super-shop.vercel.app", // admin
      "https://firoza-super-shop-1j8x.vercel.app", // operator
    ]) {
      const r = await request(app)
        .options("/api/auth/login")
        .set("Origin", origin)
        .set("Access-Control-Request-Method", "POST")
        .set("Access-Control-Request-Headers", "content-type");
      expect(r.status, origin).toBe(204);
      expect(r.headers["access-control-allow-origin"], origin).toBe(origin);
    }
  });

  it("admin/guest/operator fall back to live server, not localhost, in production", () => {
    for (const p of ["admin/src/lib/api.ts", "guest/src/lib/api.ts", "operator/src/lib/api.ts"]) {
      const src = read(p);
      expect(src, p).toContain("https://firoza-super-shop-server.onrender.com");
      expect(src, p).toContain('["localhost", "127.0.0.1"].includes(window.location.hostname)');
      expect(src, p).not.toContain('NEXT_PUBLIC_API_URL || "http://localhost:4000"');
    }
  });
});
