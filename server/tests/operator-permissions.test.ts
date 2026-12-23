import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, Notification, EmailLog, ActivityLog } from "../src/models";

let mongo: MongoMemoryServer, app: any, adminToken = "", opToken = "";
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

beforeAll(async () => {
  process.env.BREVO_API_KEY = "test-key"; process.env.EMAIL_FROM = "shop@test.shop";
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: any, opts: any) =>
    String(url).includes("api.brevo.com")
      ? new Response(JSON.stringify({ messageId: "test" }), { status: 201, headers: { "Content-Type": "application/json" } })
      : realFetch(url, opts));
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
  app = createApp();
  adminToken = (await request(app).post("/api/auth/login").send({ email: "admin@firoza.shop", password: "Admin123" })).body.token;
  const created = await request(app).post("/api/admin/operators").set(auth(adminToken))
    .send({ name: "Op Test", email: "op@test.shop", password: "Operator123", phones: "01711111111, 01822222222" });
  expect(created.status).toBe(201);
  opToken = (await request(app).post("/api/auth/login").send({ email: "op@test.shop", password: "Operator123" })).body.token;
  expect(opToken).toBeTruthy();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("Operator power = everything except Dashboard, Statement, Settings, Coupons", () => {
  it("can use Products/Orders/Customers/Ledger/Categories/Reminders/Marketing", async () => {
    for (const url of ["/api/admin/products", "/api/admin/orders", "/api/admin/customers",
      "/api/admin/ledger", "/api/admin/categories",
      "/api/admin/reminders", "/api/admin/settings/marketing",
      "/api/admin/marketing/audience", "/api/admin/search?q=a"]) {
      const r = await request(app).get(url).set(auth(opToken));
      expect(r.status, url).toBe(200);
    }
    // Marketing is view-only for operators: changing Pixel/Page settings
    // is admin/manager only.
    const mkt = await request(app).post("/api/admin/settings/marketing").set(auth(opToken)).send({});
    expect(mkt.status).toBe(403);
    const mktAdmin = await request(app).post("/api/admin/settings/marketing").set(auth(adminToken)).send({});
    expect(mktAdmin.status).toBe(200);
  });

  it("King: stock update request operator-only, admin notified, admin panel has none", async () => {
    const { readFileSync } = await import("fs");
    expect(readFileSync("../admin/src/app/support/page.tsx", "utf8")).not.toContain("stock-requests");
    expect(readFileSync("../operator/src/app/support/page.tsx", "utf8")).toContain("stock-requests");
    expect((await request(app).post("/api/admin/stock-requests").set(auth(adminToken))
      .send({ productName: "ACI Salt" })).status).toBe(403);
    const before = await Notification.countDocuments({ type: "stock-request" });
    expect((await request(app).post("/api/admin/stock-requests").set(auth(opToken))
      .send({ productName: "ACI Salt", note: "stock sesh" })).status).toBe(201);
    const notes: any[] = await Notification.find({ type: "stock-request" }).lean();
    expect(notes.length).toBe(before + 1);
    expect(notes[notes.length - 1].recipientRoles).toEqual(expect.arrayContaining(["admin"]));
    expect(notes[notes.length - 1].message).toContain("ACI Salt");
  });

  it("operator cannot change own name/email/phone/password via profile route", async () => {
    for (const body of [{ name: "Hacked" }, { email: "hacked@test.shop" },
      { phone: "01799999999" }, { phones: ["01799999999"] },
      { currentPassword: "Operator123", newPassword: "Hacked123" }]) {
      const r = await request(app).patch("/api/auth/profile").set(auth(opToken)).send(body);
      expect(r.status, JSON.stringify(body)).toBe(403);
    }
    const me = await request(app).get("/api/auth/me").set(auth(opToken));
    expect(me.body.user.name).toBe("Op Test");
    expect(me.body.user.email).toBe("op@test.shop");
    // password unchanged: original login still works (single-session:
    // this login revokes opToken, so refresh it)
    const relogin = await request(app).post("/api/auth/login")
      .send({ email: "op@test.shop", password: "Operator123" });
    expect(relogin.status).toBe(200);
    opToken = relogin.body.token;
  });

  it("can change order Paid/Due", async () => {
    const p: any = await Product.findOne({ isActive: true, physicalStock: { $gt: 2 } });
    const order = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: { fullName: "Guest Op", phone: "01712345678", area: "Halishahar L Block", details: "House 1" },
      paymentMethod: "COD", items: [{ productId: String(p._id), quantity: 1 }],
    });
    expect(order.status).toBe(201);
    const list = await request(app).get("/api/admin/orders").set(auth(opToken));
    const found = list.body.data.find((o: any) => o.orderNumber === order.body.data.orderNumber);
    const pay = await request(app).patch(`/api/admin/orders/${found._id}/payment`).set(auth(opToken))
      .send({ paymentStatus: "Paid", paidAmount: found.total });
    expect(pay.status).toBe(200);
    expect(pay.body.data.paymentStatus).toBe("Paid");

  });

  it("cannot use Dashboard, Statement, Settings or Coupons", async () => {
    const blocked: [string, string, any?][] = [
      ["get", "/api/admin/stats"],
      ["get", "/api/admin/statements/preview?period=monthly"],
      ["post", "/api/admin/statements/send", { period: "monthly" }],
      ["post", "/api/admin/settings/notifications", { notificationEmail: "x@y.com" }],
      ["post", "/api/admin/settings/payment-methods", { methods: { COD: true } }],
      ["post", "/api/admin/settings/delivery-areas", { areas: [] }],
      ["post", "/api/admin/settings/payment-qr", {}],
      ["get", "/api/admin/operators"],
      ["post", "/api/admin/operators", { name: "X Y", email: "x@y.com", password: "secret1" }],
      ["patch", "/api/admin/operators/507f1f77bcf86cd799439011", { name: "X Y" }],
      ["patch", "/api/admin/operators/507f1f77bcf86cd799439011/block", { blocked: true }],
      ["delete", "/api/admin/operators/507f1f77bcf86cd799439011"],
      ["get", "/api/admin/backup"],
      ["get", "/api/admin/email-logs"],
      ["get", "/api/admin/coupons"],
      ["post", "/api/admin/coupons", { code: "OPNO5", discountType: "percent", discountValue: 5 }],
      ["patch", "/api/admin/coupons/507f1f77bcf86cd799439011", { isActive: false }],
      ["delete", "/api/admin/coupons/507f1f77bcf86cd799439011"],
    ];
    for (const [method, url, body] of blocked) {
      const r = await (request(app) as any)[method](url).set(auth(opToken)).send(body || {});
      expect(r.status, `${method} ${url}`).toBe(403);
    }
  });
  it("cannot download customer/ledger/marketing info — attempt alerts admin web+email, hidden from operator", async () => {
    for (const url of ["/api/admin/customers/export.csv",
      "/api/admin/customers/507f1f77bcf86cd799439011/export.csv",
      "/api/admin/marketing/export.csv"]) {
      const r = await request(app).get(url).set(auth(opToken));
      expect(r.status, url).toBe(403);
    }
    // screenshot/print attempt report endpoint
    const shot = await request(app).post("/api/admin/security/screenshot-attempt")
      .set(auth(opToken)).send({ event: "printscreen", path: "/ledger" });
    expect(shot.status).toBe(200);
    expect(shot.body.data.reported).toBe(true);
    // admin sees security notifications; operator never does
    const adminNotifs = await request(app).get("/api/notifications").set(auth(adminToken));
    expect(adminNotifs.body.data.some((n: any) => n.type === "security")).toBe(true);
    const opNotifs = await request(app).get("/api/notifications").set(auth(opToken));
    expect(opNotifs.body.data.some((n: any) => n.type === "security")).toBe(false);
    expect(await Notification.countDocuments({ type: "security", adminOnly: true })).toBeGreaterThan(0);
    // email attempt logged to admin recipient (Brevo unset in tests = not-configured, never faked sent)
    const logs = await EmailLog.find({ type: "security-alert" });
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.some((l: any) => l.status === "sent")).toBe(true); // Brevo mocked in this suite
    // admin can still download
    const ok = await request(app).get("/api/admin/customers/export.csv").set(auth(adminToken));
    expect(ok.status).toBe(200);
    // alert carries operator name + email
    const sec: any = await Notification.findOne({ type: "security" }).sort({ createdAt: -1 });
    expect(sec.message).toContain("Op Test");
    expect(sec.message).toContain("op@test.shop");
    expect(sec.message).toContain("01711111111");
    expect(sec.message).toContain("01822222222");
    // King (latest): watermark/alert ONLY on Customers, Customer Ledger,
    // Orders, Marketing — alert names the webpage; other pages are free.
    expect(sec.message).toContain("কাস্টমার হিসাব পেজ");
    expect(sec.message).toContain("/ledger");
    for (const [p, label] of [["/orders", "অর্ডার পেজ"], ["/customers", "কাস্টমার পেজ"], ["/marketing", "মার্কেটিং পেজ"]] as const) {
      const s = await request(app).post("/api/admin/security/screenshot-attempt")
        .set(auth(opToken)).send({ event: "blur", path: p, queued: true });
      expect(s.status, p).toBe(200);
      expect(s.body.data.reported, p).toBe(true);
      const n: any = await Notification.findOne({ type: "security" }).sort({ createdAt: -1 });
      expect(n.message).toContain(label);
      expect(n.message).toContain(p);
      expect(n.message).toContain("Op Test");
    }
    // Free pages: no watermark, screenshot report ignored, no new alert.
    const secCount = await Notification.countDocuments({ type: "security" });
    for (const p of ["/products", "/categories", "/reminders", "/"]) {
      const s = await request(app).post("/api/admin/security/screenshot-attempt")
        .set(auth(opToken)).send({ event: "blur", path: p, queued: true });
      expect(s.status, p).toBe(200);
      expect(s.body.data.reported, p).toBe(false);
    }
    expect(await Notification.countDocuments({ type: "security" })).toBe(secCount);
    // King (2026-12-23, latest): admin screenshot is NORMAL — no watermark,
    // no black overlay, no block, never recorded/alerted on ANY page
    // (protected or free). Even a stale queued report is ignored.
    const secCountBeforeAdmin = await Notification.countDocuments({ type: "security" });
    for (const p of ["/products", "/", "/customers", "/ledger", "/orders", "/marketing", "/login"]) {
      const s = await request(app).post("/api/admin/security/screenshot-attempt")
        .set(auth(adminToken)).send({ event: "blur", path: p, queued: true });
      expect(s.status, p).toBe(200);
      expect(s.body.data.reported, p).toBe(false);
    }
    expect(await Notification.countDocuments({ type: "security" })).toBe(secCountBeforeAdmin);
    // operator adds own number (multiple), cannot delete/update via admin route
    const addNum = await request(app).post("/api/admin/operator/phones")
      .set(auth(opToken)).send({ phone: "01933333333" });
    expect(addNum.status).toBe(200);
    expect(addNum.body.data.phones).toEqual(["01711111111", "01822222222", "01933333333"]);
    const opsBefore = await request(app).get("/api/admin/operators").set(auth(adminToken));
    const opId0 = opsBefore.body.data.find((o: any) => o.email === "op@test.shop").id;
    expect((await request(app).patch(`/api/admin/operators/${opId0}/phones`)
      .set(auth(opToken)).send({ phones: [] })).status).toBe(403);
    // admin updates/deletes numbers
    const upd = await request(app).patch(`/api/admin/operators/${opId0}/phones`)
      .set(auth(adminToken)).send({ phones: "01644444444" });
    expect(upd.status).toBe(200);
    expect(upd.body.data.phones).toEqual(["01644444444"]);
    // admin blocks operator: existing session + new login both stop at once
    const ops = await request(app).get("/api/admin/operators").set(auth(adminToken));
    const opId = ops.body.data.find((o: any) => o.email === "op@test.shop").id;
    const blocked = await request(app).patch(`/api/admin/operators/${opId}/block`)
      .set(auth(adminToken)).send({ blocked: true });
    expect(blocked.status).toBe(200);
    expect(blocked.body.data.isBlocked).toBe(true);
    expect((await request(app).get("/api/notifications").set(auth(opToken))).status).toBe(401);
    expect((await request(app).post("/api/auth/login")
      .send({ email: "op@test.shop", password: "Operator123" })).status).toBe(403);
    await request(app).patch(`/api/admin/operators/${opId}/block`)
      .set(auth(adminToken)).send({ blocked: false });
  });

  it("admin edits operator name/email/password/numbers from Operator Control; operator cannot", async () => {
    const ops = await request(app).get("/api/admin/operators").set(auth(adminToken));
    const opId = ops.body.data.find((o: any) => o.email === "op@test.shop").id;
    // block revoked the old session; operator logs in again after unblock
    opToken = (await request(app).post("/api/auth/login").send({ email: "op@test.shop", password: "Operator123" })).body.token;
    expect(opToken).toBeTruthy();
    // operator cannot edit own info via admin route
    expect((await request(app).patch(`/api/admin/operators/${opId}`)
      .set(auth(opToken)).send({ name: "Hacked Name" })).status).toBe(403);
    // admin renames + changes email/password/numbers
    const edit = await request(app).patch(`/api/admin/operators/${opId}`)
      .set(auth(adminToken))
      .send({ name: "Op Renamed", email: "op2@test.shop", password: "NewPass123", phones: "01555555555, 01666666666" });
    expect(edit.status).toBe(200);
    expect(edit.body.data.name).toBe("Op Renamed");
    expect(edit.body.data.email).toBe("op2@test.shop");
    expect(edit.body.data.phones).toEqual(["01555555555", "01666666666"]);
    // old login fails, new login works
    expect((await request(app).post("/api/auth/login")
      .send({ email: "op@test.shop", password: "Operator123" })).status).not.toBe(200);
    const relogin = await request(app).post("/api/auth/login")
      .send({ email: "op2@test.shop", password: "NewPass123" });
    expect(relogin.status).toBe(200);
    expect(relogin.body.token).toBeTruthy();
    // duplicate email rejected
    const dup = await request(app).patch(`/api/admin/operators/${opId}`)
      .set(auth(adminToken)).send({ email: "admin@firoza.shop" });
    expect(dup.status).toBe(409);
    // email+password change killed the pre-edit operator session
    expect((await request(app).get("/api/auth/me").set(auth(opToken))).status).toBe(401);
    // audit + email alerts (old + new address, no password in mail)
    const mails: any[] = await EmailLog.find({ type: "operator-account-change" }).lean();
    expect(mails.map(m => m.to)).toEqual(expect.arrayContaining(["op@test.shop", "op2@test.shop"]));
    expect(JSON.stringify(mails)).not.toContain("NewPass123");
    expect(await Notification.countDocuments({ type: "operator-account-change" })).toBeGreaterThan(0);
    expect(await ActivityLog.countDocuments({ action: "operator-edit" })).toBeGreaterThan(0);
    // phone uniqueness: another operator's number cannot be taken
    const other = await request(app).post("/api/admin/operators").set(auth(adminToken))
      .send({ name: "Op Other", email: "op-other@test.shop", password: "Operator123", phones: "01922222222" });
    expect(other.status).toBe(201);
    expect((await request(app).patch(`/api/admin/operators/${opId}`)
      .set(auth(adminToken)).send({ phones: "01922222222" })).status).toBe(409);
    // name-only edit keeps session alive
    const sess = (await request(app).post("/api/auth/login").send({ email: "op2@test.shop", password: "NewPass123" })).body.token;
    expect((await request(app).patch(`/api/admin/operators/${opId}`)
      .set(auth(adminToken)).send({ name: "Op Renamed 2" })).status).toBe(200);
    expect((await request(app).get("/api/auth/me").set(auth(sess))).status).toBe(200);
    // restore name for later tests
    await request(app).patch(`/api/admin/operators/${opId}`).set(auth(adminToken)).send({ name: "Op Renamed" });
  });

  it("operator sees customer name + order id clear, phone/email middle masked everywhere", async () => {
    opToken = (await request(app).post("/api/auth/login")
      .send({ email: "op2@test.shop", password: "NewPass123" })).body.token;
    const p: any = await Product.findOne({ isActive: true, physicalStock: { $gt: 2 } });
    const order = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: { fullName: "Mask Guest", phone: "01712345678", email: "maskguest@gmail.com",
        area: "Halishahar L Block", details: "House 9, Road 2" },
      paymentMethod: "COD", items: [{ productId: String(p._id), quantity: 1 }],
    });
    expect(order.status).toBe(201);
    const orderNumber = order.body.data.orderNumber;
    const secrets = ["01712345678", "maskguest@gmail.com", "customer@firoza.shop", "01800000000"];
    const noSecrets = (body: any, label: string) => {
      const text = JSON.stringify(body);
      for (const secret of secrets) expect(text, `${label} leaked ${secret}`).not.toContain(secret);
      return text;
    };
    // Orders list: name + order id clear, masked phone/email, opaque key
    const opOrders = await request(app).get("/api/admin/orders").set(auth(opToken));
    // King: callPhone (tel: button only, any state) is the ONE allowed
    // place the number appears; every displayed field stays masked.
    const stripped = JSON.parse(JSON.stringify(opOrders.body));
    stripped.data.forEach((o: any) => delete o.callPhone);
    const opText = noSecrets(stripped, "operator orders");
    expect(opText).toContain("Mask Guest");
    expect(opText).toContain(orderNumber);
    expect(opText).toContain("017****678");
    expect(opText).toContain("ma****@gmail.com");
    const mine = opOrders.body.data.find((o: any) => o.orderNumber === orderNumber);
    expect(mine.callPhone).toBe("01712345678");
    expect(mine.customerKey).toMatch(/^guest-[a-f0-9]{20}$/);
    // Name + delivery address stay clear for the operator (King)
    expect(mine.address.fullName).toBe("Mask Guest");
    expect(mine.address.details).toBe("House 9, Road 2");
    expect(mine.address.area).toBe("Halishahar L Block");
    // Admin still sees everything clear
    const adminOrders = await request(app).get("/api/admin/orders").set(auth(adminToken));
    expect(JSON.stringify(adminOrders.body)).toContain("01712345678");
    expect(JSON.stringify(adminOrders.body)).toContain("maskguest@gmail.com");
    // Customers list + detail (via opaque key) + ledger
    const opCustomers = await request(app).get("/api/admin/customers").set(auth(opToken));
    const custText = noSecrets(opCustomers.body, "operator customers");
    expect(custText).toContain("Demo Customer");
    expect(custText).toContain("cu****@firoza.shop");
    expect(custText).toContain("018****000");
    const detail = await request(app).get(`/api/admin/customers/${mine.customerKey}`).set(auth(opToken));
    expect(detail.status).toBe(200);
    noSecrets(detail.body, "operator customer detail");
    expect(detail.body.data.customer.name).toBe("Mask Guest");
    expect(JSON.stringify(detail.body.data.customer.addresses)).toContain("House 9, Road 2");
    expect(JSON.stringify(detail.body.data.customer.addresses)).toContain("Halishahar L Block");
    expect(detail.body.data.orders[0].orderNumber).toBe(orderNumber);
    const ledger = await request(app).get("/api/admin/ledger").set(auth(opToken));
    noSecrets(ledger.body, "operator ledger");
    // Slip + payment response + notifications masked
    const slip = await request(app).get(`/api/admin/orders/${mine._id}/slip`).set(auth(opToken));
    noSecrets(slip.body, "operator slip");
    expect(slip.body.data.orderNumber).toBe(orderNumber);
    const pay = await request(app).patch(`/api/admin/orders/${mine._id}/payment`)
      .set(auth(opToken)).send({ paymentStatus: "Due", paidAmount: 0 });
    expect(pay.status).toBe(200);
    noSecrets(pay.body, "operator payment");
    const notifs = await request(app).get("/api/notifications").set(auth(opToken));
    noSecrets(notifs.body, "operator notifications");
    // Search: name/order id work, phone/email cannot be used as an oracle
    const byName = await request(app).get("/api/admin/search?q=Mask").set(auth(opToken));
    noSecrets(byName.body, "operator search by name");
    expect(byName.body.data.orders.some((o: any) => o.orderNumber === orderNumber)).toBe(true);
    const byPhone = await request(app).get("/api/admin/search?q=0171234").set(auth(opToken));
    expect(byPhone.body.data.orders).toHaveLength(0);
    expect(byPhone.body.data.customers).toHaveLength(0);
    const custSearch = await request(app).get("/api/admin/customers?search=01800000000").set(auth(opToken));
    expect(custSearch.body.data).toHaveLength(0);
    const adminSearch = await request(app).get("/api/admin/search?q=0171234").set(auth(adminToken));
    expect(adminSearch.body.data.orders.length).toBeGreaterThan(0);
  });

  it("operator accepts + delivers; call button in ANY state, masked display, every tap alerts admin", async () => {
    opToken = (await request(app).post("/api/auth/login")
      .send({ email: "op2@test.shop", password: "NewPass123" })).body.token;
    expect(opToken).toBeTruthy();
    const p: any = await Product.findOne({ isActive: true, physicalStock: { $gt: 2 } });
    const phone = "01987654321";
    const order = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: { fullName: "Call Guest", phone, area: "Halishahar L Block", details: "House 7" },
      paymentMethod: "COD", items: [{ productId: String(p._id), quantity: 1 }],
    });
    expect(order.status).toBe(201);
    const orderNumber = order.body.data.orderNumber;
    const mineOf = async () => {
      const list = await request(app).get("/api/admin/orders").set(auth(opToken));
      return list.body.data.find((o: any) => o.orderNumber === orderNumber);
    };
    let mine = await mineOf();
    expect(mine.status).toBe("Pending");
    // King: call button in any state; displayed fields stay masked ****
    expect(mine.callPhone).toBe(phone);
    expect(mine.address.phone).toBe("019****321");
    const early = await request(app).post(`/api/admin/orders/${mine._id}/call`).set(auth(opToken)).send({});
    expect(early.status).toBe(200);
    expect(early.body.data.phone).toBe(phone);
    expect(early.body.data.reported).toBe(true);
    // Operator accepts and walks the whole delivery chain
    for (const status of ["Confirmed", "Processing", "Packed"]) {
      const r = await request(app).patch(`/api/admin/orders/${mine._id}/status`)
        .set(auth(opToken)).send({ status });
      expect(r.status, status).toBe(200);
      expect(r.body.data.status).toBe(status);
      expect(JSON.stringify(r.body)).not.toContain(phone);
    }
    mine = await mineOf();
    expect(mine.callPhone).toBe(phone);
    const shipped = await request(app).patch(`/api/admin/orders/${mine._id}/status`)
      .set(auth(opToken)).send({ status: "Shipped" });
    expect(shipped.status).toBe(200);
    // Shipped too: callPhone present; masked fields stay ****
    mine = await mineOf();
    expect(mine.callPhone).toBe(phone);
    expect(mine.address.phone).toBe("019****321");
    // Call tap: number returned + admin web/email/activity alert, masked there
    const call = await request(app).post(`/api/admin/orders/${mine._id}/call`).set(auth(opToken)).send({});
    expect(call.status).toBe(200);
    expect(call.body.data.phone).toBe(phone);
    expect(call.body.data.reported).toBe(true);
    const notif: any = await Notification.findOne({ type: "operator-call" }).sort({ createdAt: -1 });
    expect(notif).toBeTruthy();
    expect(notif.adminOnly).toBe(true);
    expect(notif.message).toContain("Op Renamed");
    expect(notif.message).toContain(orderNumber);
    expect(notif.message).not.toContain(phone);
    expect(await EmailLog.countDocuments({ type: "operator-call", orderNumber, status: "sent" })).toBeGreaterThan(0);
    expect(call.body.data.emailDelivered).toBe(true);
    // Queue retry with same auditId: no duplicate bell or email (King call-mail bug)
    const auditCall = await request(app).post(`/api/admin/orders/${mine._id}/call`).set(auth(opToken)).send({ auditId: "call-test-1" });
    expect(auditCall.status).toBe(200);
    const bellCount = await Notification.countDocuments({ dedupeKey: "operator-call:call-test-1" });
    const mailCount = await EmailLog.countDocuments({ dedupeKey: /^operator-call:call-test-1:/ });
    const auditRetry = await request(app).post(`/api/admin/orders/${mine._id}/call`).set(auth(opToken)).send({ auditId: "call-test-1", queued: true });
    expect(auditRetry.status).toBe(200);
    expect(await Notification.countDocuments({ dedupeKey: "operator-call:call-test-1" })).toBe(bellCount);
    expect(await EmailLog.countDocuments({ dedupeKey: /^operator-call:call-test-1:/ })).toBe(mailCount);
    await new Promise(r => setTimeout(r, 300));
    expect(await ActivityLog.countDocuments({ action: "operator-call" })).toBeGreaterThan(0);
    // Operator never sees the call alert; admin does
    const opNotifs = await request(app).get("/api/notifications").set(auth(opToken));
    expect(opNotifs.body.data.some((n: any) => n.type === "operator-call")).toBe(false);
    const adminNotifs = await request(app).get("/api/notifications").set(auth(adminToken));
    expect(adminNotifs.body.data.some((n: any) => n.type === "operator-call")).toBe(true);
    // Operator delivers; call button STAYS (King: any state)
    const delivered = await request(app).patch(`/api/admin/orders/${mine._id}/status`)
      .set(auth(opToken)).send({ status: "Delivered" });
    expect(delivered.status).toBe(200);
    mine = await mineOf();
    expect(mine.status).toBe("Delivered");
    expect(mine.callPhone).toBe(phone);
    expect(mine.address.phone).toBe("019****321");
    const late = await request(app).post(`/api/admin/orders/${mine._id}/call`).set(auth(opToken)).send({});
    expect(late.status).toBe(200);
    expect(late.body.data.phone).toBe(phone);
    // Offline tap queued, flushed later: audit recorded for admin
    const queued = await request(app).post(`/api/admin/orders/${mine._id}/call`)
      .set(auth(opToken)).send({ queued: true, at: Date.now() - 10 * 60_000 });
    expect(queued.status).toBe(200);
    expect(queued.body.data.reported).toBe(true);
    expect(queued.body.data.phone).toBe(phone);
    // Cancelled order: call button still there (King: any state)
    const order2 = await request(app).post("/api/guest/orders").send({ updateConsent: true, marketingConsent: true, address: { fullName: "Call Guest 2", phone, area: "Halishahar L Block", details: "House 8" },
      paymentMethod: "COD", items: [{ productId: String(p._id), quantity: 1 }],
    });
    expect(order2.status).toBe(201);
    const list2 = await request(app).get("/api/admin/orders").set(auth(opToken));
    const mine2 = list2.body.data.find((o: any) => o.orderNumber === order2.body.data.orderNumber);
    const cancelled = await request(app).patch(`/api/admin/orders/${mine2._id}/status`)
      .set(auth(opToken)).send({ status: "Cancelled" });
    expect(cancelled.status).toBe(200);
    const list3 = await request(app).get("/api/admin/orders").set(auth(opToken));
    const mine3 = list3.body.data.find((o: any) => o.orderNumber === order2.body.data.orderNumber);
    expect(mine3.status).toBe("Cancelled");
    expect(mine3.callPhone).toBe(phone);
    const cancelCall = await request(app).post(`/api/admin/orders/${mine3._id}/call`).set(auth(opToken)).send({});
    expect(cancelCall.status).toBe(200);
    expect(cancelCall.body.data.phone).toBe(phone);
  });

  it("operator persistent multi-device: new login keeps old device; logout revokes this device", async () => {
    const first = await request(app).post("/api/auth/login").send({ email: "op2@test.shop", password: "NewPass123" });
    expect(first.status).toBe(200); expect(first.body.refreshToken).toBeTruthy();
    const second = await request(app).post("/api/auth/login").send({ email: "op2@test.shop", password: "NewPass123" });
    expect(second.status).toBe(200); expect(second.body.refreshToken).toBeTruthy();
    // both devices stay logged in (King persistent login)
    expect((await request(app).get("/api/auth/me").set(auth(first.body.token))).status).toBe(200);
    expect((await request(app).get("/api/auth/me").set(auth(second.body.token))).status).toBe(200);
    // manual logout revokes only this device session
    expect((await request(app).post("/api/auth/logout").set(auth(second.body.token))
      .send({ refreshToken: second.body.refreshToken })).status).toBe(200);
    expect((await request(app).get("/api/auth/me").set(auth(second.body.token))).status).toBe(401);
    expect((await request(app).get("/api/auth/me").set(auth(first.body.token))).status).toBe(200);
  });

  it("admin changes own password with current password; old sessions die", async () => {
    const wrong = await request(app).patch("/api/auth/profile").set(auth(adminToken))
      .send({ currentPassword: "wrong-password", newPassword: "StrongPass123" });
    expect(wrong.status).toBe(400);
    const changed = await request(app).patch("/api/auth/profile").set(auth(adminToken))
      .send({ currentPassword: "Admin123", newPassword: "StrongPass123" });
    expect(changed.status).toBe(200);
    expect(changed.body.token).toBeTruthy();
    // old admin token revoked, returned token works
    expect((await request(app).get("/api/auth/me").set(auth(adminToken))).status).toBe(401);
    expect((await request(app).get("/api/auth/me").set(auth(changed.body.token))).status).toBe(200);
    // old password no longer logs in, new one does
    expect((await request(app).post("/api/auth/login")
      .send({ email: "admin@firoza.shop", password: "Admin123" })).status).not.toBe(200);
    const relogin = await request(app).post("/api/auth/login")
      .send({ email: "admin@firoza.shop", password: "StrongPass123" });
    expect(relogin.status).toBe(200);
    // restore original password for any later suite reuse
    const restored = await request(app).patch("/api/auth/profile").set(auth(relogin.body.token))
      .send({ currentPassword: "StrongPass123", newPassword: "Admin123" });
    expect(restored.status).toBe(200);
    adminToken = restored.body.token;
  });
});
