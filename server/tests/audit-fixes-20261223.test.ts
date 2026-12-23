import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Order, User } from "../src/models";

// King audit 2026-12-23 fixes: profile password/email bypass, face OFF
// confirmation, ledger refunded/failed, payment-method partial update.
let mongod: any, app: any, adminToken = "", custToken = "";
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await seedAll(); app = createApp();
  adminToken = (await request(app).post("/api/auth/login")
    .send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
  custToken = (await request(app).post("/api/auth/login")
    .send({ email: "customer@firoza.shop", password: "Customer123" })).body.token;
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongod.stop(); });

describe("audit fixes 2026-12-23", () => {
  it("profile route cannot change customer/admin password (face+approval bypass closed)", async () => {
    for (const [token, cur] of [[custToken, "Customer123"], [adminToken, "Admin123"]] as const) {
      const r = await request(app).patch("/api/auth/profile").set(auth(token))
        .send({ currentPassword: cur, newPassword: "Hacked12345" });
      expect(r.status).toBe(403);
      expect(r.body.code).toBe("USE_SECURITY_PASSWORD_CHANGE");
    }
    // old passwords still work
    expect((await request(app).post("/api/auth/login")
      .send({ email: "customer@firoza.shop", password: "Customer123" })).status).toBe(200);
  });

  it("email change needs password + code emailed to current address", async () => {
    const noCode = await request(app).patch("/api/auth/profile").set(auth(custToken))
      .send({ email: "newmail@example.com", currentPassword: "Customer123" });
    expect(noCode.status).toBe(400);
    expect(noCode.body.code).toBe("SETTINGS_CONFIRMATION_REQUIRED");
    const wrongPw = await request(app).post("/api/auth/security/confirm-code")
      .set(auth(custToken)).send({ action: "change-email", currentPassword: "wrong" });
    expect(wrongPw.status).toBe(400);
    const code = await request(app).post("/api/auth/security/confirm-code")
      .set(auth(custToken)).send({ action: "change-email", currentPassword: "Customer123" });
    expect(code.status).toBe(200);
    expect(code.body.devCode).toMatch(/^\d{6}$/);
    const ok = await request(app).patch("/api/auth/profile").set(auth(custToken))
      .send({ email: "newmail@example.com", currentPassword: "Customer123",
        confirmationToken: code.body.confirmationToken, confirmCode: code.body.devCode });
    expect(ok.status).toBe(200);
    expect(ok.body.user.email).toBe("newmail@example.com");
    custToken = ok.body.token;
    // code is single-use: replaying it for another change fails
    const replay = await request(app).patch("/api/auth/profile").set(auth(custToken))
      .send({ email: "again@example.com", currentPassword: "Customer123",
        confirmationToken: code.body.confirmationToken, confirmCode: code.body.devCode });
    expect(replay.status).toBe(400);
  });

  it("face OFF / consent withdraw needs password + email code", async () => {
    await User.updateOne({ email: "admin@firoza.shop" },
      { $set: { "security.faceEnabled": true, "security.faceConsentAt": new Date(),
        "security.faceProvider": "open-source-face-api", "security.email2faEnabled": true } });
    const bare = await request(app).patch("/api/auth/security/face").set(auth(adminToken))
      .send({ enabled: false });
    expect(bare.status).toBe(400);
    expect(bare.body.code).toBe("SETTINGS_CONFIRMATION_REQUIRED");
    const bareConsent = await request(app).patch("/api/auth/security/face").set(auth(adminToken))
      .send({ consent: false });
    expect(bareConsent.status).toBe(400);
    const code = await request(app).post("/api/auth/security/confirm-code")
      .set(auth(adminToken)).send({ action: "disable-face", currentPassword: "Admin123" });
    expect(code.status).toBe(200);
    const ok = await request(app).patch("/api/auth/security/face").set(auth(adminToken))
      .send({ enabled: false, confirmationToken: code.body.confirmationToken,
        confirmCode: code.body.devCode });
    expect(ok.status).toBe(200);
    expect(ok.body.data.faceEnabled).toBe(false);
  });

  it("ledger: refunded not paid, failed counts unpaid not paid", async () => {
    const base = { items: [], subtotal: 1000, total: 1000, deliveryCharge: 0,
      address: { fullName: "Ledger Guest", phone: "01755555555", area: "Halishahar", details: "House 1" },
      guestName: "Ledger Guest", guestPhone: "01755555555" };
    await Order.create({ ...base, orderNumber: "AUDIT-REFUND-1", status: "Refunded",
      paymentStatus: "Refunded", paidAmount: 1000, dueAmount: 0, paidMethod: "bKash" });
    await Order.create({ ...base, orderNumber: "AUDIT-FAILED-1", status: "Confirmed",
      paymentStatus: "Failed", paidAmount: 1000, dueAmount: 0, paidMethod: "bKash" });
    await Order.create({ ...base, orderNumber: "AUDIT-PAID-1", status: "Delivered",
      paymentStatus: "Paid", paidAmount: 1000, dueAmount: 0, paidMethod: "COD" });
    const led = await request(app).get("/api/admin/ledger").set(auth(adminToken));
    expect(led.status).toBe(200);
    const c = led.body.data.customers.find((x: any) => x.phone === "01755555555");
    expect(c).toBeTruthy();
    expect(c.paid).toBe(1000); // only the real Paid order
    expect(c.unpaid).toBe(1000); // failed payment is unpaid
    expect(c.total).toBe(2000); // refunded excluded entirely
    expect(c.paidOrders).toBe(1);
    expect(led.body.data.paidByMethod.find((m: any) => m.method === "bKash")).toBeUndefined();
  });

  it("frontend: pie percent-only, profile single scroll owner, call reveals via audited POST", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const read = (p: string) => fs.readFileSync(path.join(process.cwd(), "..", p), "utf8");
    for (const f of ["admin/src/components/DashboardCharts.tsx",
      "admin/src/components/LedgerCharts.tsx",
      "operator/src/components/LedgerCharts.tsx"]) {
      const src = read(f);
      expect(src, f).not.toContain("truncLabel(name, 12)} ${(percent");
      expect(src, f).toContain("label={({ percent }: any)");
    }
    const profile = read("client/src/app/profile/page.tsx");
    // Separate-page profile: menu routes to own pages, no hash scrolling,
    // so no competing scroll owners. AutoScrollClicked still honours
    // data-no-scroll for components that scroll themselves.
    expect(profile).not.toContain('location.hash = "security-');
    expect(profile).not.toContain('href="#security');
    for (const href of ["/profile/password", "/profile/face", "/profile/twofa", "/profile/address"])
      expect(profile).toContain(`"${href}"`);
    const section = read("client/src/components/ProfileSectionPage.tsx");
    expect(section).toContain("SecuritySettings");
    expect(section).toContain("AddressBookManager");
    expect(read("client/src/components/AutoScrollClicked.tsx")).toContain("data-no-scroll");
    for (const f of ["operator/src/app/orders/page.tsx", "admin/src/app/orders/page.tsx"]) {
      const src = read(f);
      expect(src, f).not.toContain("callPhone");
      expect(src, f).toContain("/call`");
    }
    // Guest: English-default title, /login+/register real redirects, no auth form.
    const guestLayout = read("guest/src/app/layout.tsx");
    expect(guestLayout).toContain('title: "Firoza Super Shop (Guest) — No Login Needed"');
    expect(guestLayout).not.toContain("ফিরোজা সুপার শপ (অতিথি)");
    const guestCfg = read("guest/next.config.mjs");
    expect(guestCfg).toContain('{ source: "/login", destination: "/", permanent: false }');
    expect(guestCfg).toContain('{ source: "/register", destination: "/", permanent: false }');
    for (const f of ["guest/src/app/login/page.tsx", "guest/src/app/register/page.tsx"]) {
      const src = read(f);
      expect(src, f).toContain('redirect("/")');
      expect(src, f).not.toContain("<form");
      expect(src, f).not.toContain("password");
    }
    const settings = read("admin/src/app/settings/page.tsx");
    expect(settings).not.toContain('"/api/auth/profile", { method: "PATCH", body: JSON.stringify({ currentPassword: curPass, newPassword: newPass }) }');
    expect(settings).toContain("/api/auth/security/password-change");
  });
});
