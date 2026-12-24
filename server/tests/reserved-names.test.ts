import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { readFileSync } from "fs";
import { createApp } from "../src/app";
import { User } from "../src/models";
import { isReservedName } from "../src/reserved-name";

// King: shop logo in review reply (Verified Shop only) + reserved names
// (Verified Shop / Firoza / Firoza Super Shop / Admin / Operator /
// Support / Official ...) cannot be used at signup or profile rename.
let mongo: MongoMemoryServer, app: any;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const realFetch = global.fetch;
let googleProfile: any = {};

beforeAll(async () => {
  process.env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
  process.env.GOOGLE_CLIENT_SECRET = "test-secret";
  process.env.API_URL = "https://firoza-super-shop-server.onrender.com";
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  app = createApp();
  global.fetch = vi.fn(async (url: any) => {
    if (String(url).includes("oauth2.googleapis.com/token"))
      return { ok: true, json: async () => ({ access_token: "mock-access" }) } as any;
    return { ok: true, json: async () => googleProfile } as any;
  }) as any;
}, 120000);
afterAll(async () => {
  global.fetch = realFetch;
  delete process.env.GOOGLE_CLIENT_ID; delete process.env.GOOGLE_CLIENT_SECRET;
  delete process.env.API_URL;
  await mongoose.disconnect(); await mongo.stop();
});

describe("reserved name matcher", () => {
  it("blocks shop/staff names in case/space/symbol/leet/Bangla variants", () => {
    for (const n of [
      "Verified Shop", "verified-shop", "VERIFIED  SHOP", "V3rified Shop",
      "Firoza", "FIROZA SUPER SHOP", "FirozaSuperShop", "Firoza SuperShop123",
      "Firoza Shop", "Firoza BD", "Team Firoza", "Fir0za", "Firooza",
      "Admin", "Adm1n", "Admin123", "Admin Prince", "Prince Admin", "Admiiin",
      "Operator", "0perator", "Support", "Support Team", "Customer Support",
      "5upport", "Official", "Official Firoza", "Firoza Official",
      "Super Shop", "Shop Owner", "Rahim Store", "Verified Buyer",
      "যাচাইকৃত দোকান", "ফিরোজা সুপার শপ", "ফিরোজা", "ফিরোজা দোকান",
      "অ্যাডমিন", "এডমিন রহিম", "অপারেটর", "সাপোর্ট টিম", "অফিসিয়াল",
    ]) expect(isReservedName(n), n).toBe(true);
  });

  it("allows real personal names, incl. Firoza as a person's name", () => {
    for (const n of [
      "Firoza Begum", "Firoza Akter", "Firoza Khatun", "ফিরোজা বেগম",
      "Zakaria Islam Farhan", "Md Ifti Araf Prince", "Shopon Ahmed",
      "Badminton Fan", "Admina Khatun", "রহিম উদ্দিন", "Prince",
    ]) expect(isReservedName(n), n).toBe(false);
  });
});

describe("reserved names at signup + profile rename (server)", () => {
  const signup = (name: string, email: string) =>
    request(app).post("/api/auth/register").send({
      name, email, password: "secret123", confirmPassword: "secret123",
      updateConsent: true, marketingConsent: false,
    });

  it("signup with a reserved name is rejected and creates no account", async () => {
    for (const [i, name] of ["Verified Shop", "firoza super shop", "Admin",
      "Operator Rahim", "Support", "Official", "ফিরোজা সুপার শপ"].entries()) {
      const email = `reserved${i}@example.com`;
      const r = await signup(name, email);
      expect(r.status, name).toBe(400);
      expect(r.body.code).toBe("RESERVED_NAME");
      expect(r.body.message).toContain("This name cannot be used, please use your real name");
      expect(await User.countDocuments({ email })).toBe(0);
    }
  });

  it("signup with a real name still works; rename to reserved is blocked", async () => {
    const ok = await signup("Firoza Begum", "firoza-begum@example.com");
    expect(ok.status).toBe(201);
    const login = await request(app).post("/api/auth/login")
      .send({ email: "firoza-begum@example.com", password: "secret123" });
    expect(login.status).toBe(200);
    const token = login.body.token;
    for (const name of ["Verified Shop", "Admin", "Firoza Super Shop", "support"]) {
      const r = await request(app).patch("/api/auth/profile").set(auth(token)).send({ name });
      expect(r.status, name).toBe(400);
      expect(r.body.code).toBe("RESERVED_NAME");
    }
    const me = await request(app).get("/api/auth/me").set(auth(token));
    expect(me.body.user.name).toBe("Firoza Begum"); // unchanged by blocked renames
    const good = await request(app).patch("/api/auth/profile").set(auth(token))
      .send({ name: "Firoza Akter" });
    expect(good.status).toBe(200);
    expect(good.body.user.name).toBe("Firoza Akter");
  });

  it("existing account with a reserved name is untouched (same-name save passes)", async () => {
    // Pre-existing staff account named e.g. "Admin" (seed/legacy): keeping
    // the name while editing other profile fields must not break.
    const legacy: any = await User.create({
      name: "Admin", email: "legacy-admin@example.com", role: "admin",
      passwordHash: undefined,
    });
    const { signToken } = await import("../src/app");
    const token = await signToken(legacy);
    const same = await request(app).patch("/api/auth/profile").set(auth(token))
      .send({ name: "Admin", title: "মালিক / Owner" });
    expect(same.status).toBe(200);
    expect(same.body.user.name).toBe("Admin");
    // ...but changing to another reserved name is still blocked.
    const change = await request(app).patch("/api/auth/profile").set(auth(token))
      .send({ name: "Verified Shop" });
    expect(change.status).toBe(400);
    expect(change.body.code).toBe("RESERVED_NAME");
  });

  it("Google signup with a reserved display name gets a neutral name", async () => {
    googleProfile = { sub: "g-reserved", email: "g-reserved@example.com",
      email_verified: true, name: "Firoza Super Shop" };
    const start = await request(app)
      .get("/api/auth/google?return_to=https://firoza-super-shop.onrender.com&next=/orders");
    const state = new URL(start.headers.location).searchParams.get("state")!;
    const cookie = (start.headers["set-cookie"] as unknown as any[]).join(";").split(";")[0];
    const r = await request(app)
      .get(`/api/auth/google/callback?code=mock&state=${encodeURIComponent(state)}`)
      .set("Cookie", cookie);
    expect(r.status).toBe(302);
    expect(r.headers.location).toContain("#token=");
    const u: any = await User.findOne({ email: "g-reserved@example.com" });
    expect(u).toBeTruthy();
    expect(u.name).toBe("Customer");
    expect(u.role).toBe("customer");
  });

  it("UI wiring: register/admin pre-check + shop logo on review reply", () => {
    const register = readFileSync("../client/src/app/register/page.tsx", "utf8");
    expect(register).toContain("isReservedName(f.name)");
    expect(register).toContain("This name cannot be used, please use your real name");
    const adminProfile = readFileSync("../admin/src/app/profile/page.tsx", "utf8");
    expect(adminProfile).toContain("isReservedName(name)");
    for (const panel of ["client", "guest"]) {
      const comp = readFileSync(`../${panel}/src/components/ProductReviews.tsx`, "utf8");
      // Shop logo + Verified Shop only: no admin/operator name or role.
      expect(comp).toContain('src="/logo-mark.svg" alt="Firoza Super Shop logo"');
      expect(comp).toContain("Verified Shop");
      expect(comp).toContain("Firoza Super Shop");
      expect(comp).not.toContain("r.reply.byName");
      expect(comp).not.toContain("r.reply.byRole");
      expect(readFileSync(`../${panel}/public/logo-mark.svg`, "utf8")).toContain("<svg");
    }
  });
});
