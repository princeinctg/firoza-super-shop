import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { User } from "../src/models";

// King approved Google customer login 2026-12-22. Google HTTP calls are
// mocked — no real Google user is created.
let mongo: MongoMemoryServer, app: any;
const realFetch = global.fetch;
let profile: any = {};

beforeAll(async () => {
  process.env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
  process.env.GOOGLE_CLIENT_SECRET = "test-secret";
  process.env.API_URL = "https://firoza-super-shop-server.onrender.com";
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  app = createApp();
  await User.create({ name: "Admin", email: "admin@firoza.shop", role: "admin" });
  await User.create({ name: "Old Customer", email: "old@example.com", role: "customer" });
  global.fetch = vi.fn(async (url: any) => {
    if (String(url).includes("oauth2.googleapis.com/token"))
      return { ok: true, json: async () => ({ access_token: "mock-access" }) } as any;
    return { ok: true, json: async () => profile } as any;
  }) as any;
}, 120000);
afterAll(async () => { global.fetch = realFetch; delete process.env.GOOGLE_CLIENT_ID; delete process.env.GOOGLE_CLIENT_SECRET; delete process.env.API_URL; await mongoose.disconnect(); await mongo.stop(); });

async function startFlow(returnTo = "https://firoza-super-shop-wv57.vercel.app") {
  const r = await request(app).get(`/api/auth/google?return_to=${encodeURIComponent(returnTo)}&next=/orders`);
  expect(r.status).toBe(302);
  const loc = new URL(r.headers.location);
  expect(loc.host).toBe("accounts.google.com");
  expect(loc.searchParams.get("redirect_uri"))
    .toBe("https://firoza-super-shop-server.onrender.com/api/auth/google/callback");
  const cookie = (r.headers["set-cookie"] as unknown as any[]).join(";").split(";")[0];
  return { state: loc.searchParams.get("state")!, cookie };
}

describe("Google customer login", () => {
  it("redirects to Google with correct redirect_uri and state cookie", async () => {
    await startFlow();
  });

  it("callback without code gives safe error redirect, not 501", async () => {
    const { state, cookie } = await startFlow();
    const r = await request(app).get(`/api/auth/google/callback?state=${encodeURIComponent(state)}`)
      .set("Cookie", cookie);
    expect(r.status).toBe(302);
    expect(r.headers.location).toContain("firoza-super-shop-wv57.vercel.app/login?error=google_cancelled");
  });

  it("rejects bad state / missing cookie (CSRF)", async () => {
    const { state } = await startFlow();
    const r = await request(app).get(`/api/auth/google/callback?code=x&state=${encodeURIComponent(state)}`);
    expect(r.status).toBe(302);
    expect(r.headers.location).toContain("error=google_failed");
  });

  it("creates a customer once, links on second login, token works", async () => {
    profile = { sub: "g-123", email: "New@Example.com", email_verified: true, name: "New Person", picture: "https://example.com/p.png" };
    for (let i = 0; i < 2; i++) {
      const { state, cookie } = await startFlow();
      const r = await request(app)
        .get(`/api/auth/google/callback?code=mock&state=${encodeURIComponent(state)}`)
        .set("Cookie", cookie);
      expect(r.status).toBe(302);
      expect(r.headers.location).toContain("https://firoza-super-shop-wv57.vercel.app/auth/google/callback#token=");
      const token = new URLSearchParams(r.headers.location.split("#")[1]).get("token")!;
      const me = await request(app).get("/api/auth/me").set("Authorization", `Bearer ${token}`);
      expect(me.status).toBe(200);
      expect(me.body.user.email).toBe("new@example.com");
      expect(me.body.user.role).toBe("customer");
      expect(me.body.user.emailVerified).toBe(true);
    }
    expect(await User.countDocuments({ email: "new@example.com" })).toBe(1);
  });

  it("links Google to an existing customer by email, no duplicate", async () => {
    profile = { sub: "g-999", email: "old@example.com", email_verified: true, name: "Old Customer" };
    const { state, cookie } = await startFlow("https://firoza-super-shop.onrender.com");
    const r = await request(app)
      .get(`/api/auth/google/callback?code=mock&state=${encodeURIComponent(state)}`)
      .set("Cookie", cookie);
    expect(r.headers.location).toContain("https://firoza-super-shop.onrender.com/auth/google/callback#token=");
    expect(await User.countDocuments({ email: "old@example.com" })).toBe(1);
    const u: any = await User.findOne({ email: "old@example.com" });
    expect(u.googleId).toBe("g-999"); expect(u.emailVerified).toBe(true);
  });

  it("never logs in a staff/admin account via Google", async () => {
    profile = { sub: "g-admin", email: "admin@firoza.shop", email_verified: true, name: "Admin" };
    const { state, cookie } = await startFlow();
    const r = await request(app)
      .get(`/api/auth/google/callback?code=mock&state=${encodeURIComponent(state)}`)
      .set("Cookie", cookie);
    expect(r.headers.location).toContain("error=google_failed");
    expect(r.headers.location).not.toContain("#token=");
  });

  it("evil return_to falls back to the Render customer site (no open redirect)", async () => {
    profile = { sub: "g-123", email: "new@example.com", email_verified: true, name: "New Person" };
    const { state, cookie } = await startFlow("https://evil.example.com");
    const r = await request(app)
      .get(`/api/auth/google/callback?code=mock&state=${encodeURIComponent(state)}`)
      .set("Cookie", cookie);
    expect(r.headers.location).toContain("https://firoza-super-shop.onrender.com/auth/google/callback#token=");
    expect(r.headers.location).not.toContain("evil.example.com");
  });
});
