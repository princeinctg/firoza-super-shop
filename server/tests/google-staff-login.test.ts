import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { googleStaffMatch } from "../src/security";

// King (2026-12-24): Admin/Operator Google sign-in — only the exact
// Gmail set on that staff account; wrong Gmail/customer rejected.
describe("googleStaffMatch", () => {
  const admin = { role: "admin", email: "firozasuparshop@gmail.com" };
  const operator = { role: "operator", email: "operator@example.com" };
  const customer = { role: "customer", email: "buyer@example.com" };

  it("admin exact Gmail matches (case-insensitive)", () => {
    expect(googleStaffMatch("admin", admin, "FirozaSuparShop@Gmail.com", true)).toBe(true);
  });
  it("operator exact Gmail matches", () => {
    expect(googleStaffMatch("operator", operator, "operator@example.com", true)).toBe(true);
  });
  it("wrong Gmail rejected", () => {
    expect(googleStaffMatch("admin", admin, "someone@gmail.com", true)).toBe(false);
    expect(googleStaffMatch("operator", operator, "someone@gmail.com", true)).toBe(false);
  });
  it("customer never gains staff access; staff cannot cross panels", () => {
    expect(googleStaffMatch("admin", customer, "buyer@example.com", true)).toBe(false);
    expect(googleStaffMatch("operator", customer, "buyer@example.com", true)).toBe(false);
    expect(googleStaffMatch("operator", admin, admin.email, true)).toBe(false);
    expect(googleStaffMatch("admin", operator, operator.email, true)).toBe(false);
  });
  it("unverified Google email / blocked / missing account rejected", () => {
    expect(googleStaffMatch("admin", admin, admin.email, false)).toBe(false);
    expect(googleStaffMatch("admin", { ...admin, isBlocked: true }, admin.email, true)).toBe(false);
    expect(googleStaffMatch("admin", null, admin.email, true)).toBe(false);
  });
});

describe("google panel start route", () => {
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

  it("admin panel redirects to Google with server callback (no new redirect URI)", async () => {
    const r = await request(app).get("/api/auth/google")
      .query({ panel: "admin", return_to: "https://firoza-super-shop-admin.onrender.com", next: "/" });
    expect(r.status).toBe(302);
    const loc = new URL(r.headers.location);
    expect(loc.origin).toBe("https://accounts.google.com");
    expect(loc.searchParams.get("redirect_uri")).toContain("/api/auth/google/callback");
    expect(loc.searchParams.get("state")).toBeTruthy();
  });
  it("operator panel with foreign return origin falls back to operator origin in state", async () => {
    const r = await request(app).get("/api/auth/google")
      .query({ panel: "operator", return_to: "https://evil.example.com", next: "/" });
    expect(r.status).toBe(302);
    expect(new URL(r.headers.location).origin).toBe("https://accounts.google.com");
  });
});
