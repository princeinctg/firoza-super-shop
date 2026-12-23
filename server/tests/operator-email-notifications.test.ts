import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { EmailLog, Order, Product, User } from "../src/models";
import { emailOperatorOrder } from "../src/email";

// Operator order emails via existing Brevo infra (fetch stubbed, payloads
// captured): new customer/guest order, cancel, due/paid/payment, status.
// Assigned operator only, else all active operators; dedupe per
// event+recipient; masked mobile/email, no extra PII.
let mongo: MongoMemoryServer, app: any, productId = "";
let admin = "", op1 = "", op2 = "", cust = "";
let op1Id = "", op2Id = "";
const sent: any[] = [];
const prevEnv = { key: process.env.BREVO_API_KEY, from: process.env.EMAIL_FROM,
  wa: process.env.WHATSAPP_TOKEN, tw: process.env.TWILIO_ACCOUNT_SID };
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
const login = async (email: string, password: string) =>
  (await request(app).post("/api/auth/login").send({ email, password })).body.token;
// Operator mails only (admin/customer slips share the same Brevo stub).
const opMails = (email: string, orderNumber?: string) => sent.filter(m =>
  m.to?.[0]?.email === email && String(m.subject).startsWith("Firoza Operator")
  && (!orderNumber || String(m.subject).includes(orderNumber)));
const guestOrder = async (phone: string, email: string) => {
  const r = await request(app).post("/api/guest/orders").send({
    updateConsent: true, marketingConsent: false, paymentMethod: "COD",
    address: { fullName: "Guest Buyer", phone, email, area: "Halishahar L Block",
      details: "Secret House 99, Hidden Road", instructions: "Call 01799999999 first" },
    items: [{ productId, quantity: 1 }] });
  expect(r.status).toBe(201);
  return r.body.data;
};
const custOrder = async () => {
  const r = await request(app).post("/api/orders").set(auth(cust)).send({
    updateConsent: true, paymentMethod: "COD",
    address: { fullName: "Cust Buyer", phone: "01812345678", email: "cust-buyer@example.com",
      area: "Halishahar L Block", details: "Secret Flat 7" },
    items: [{ productId, quantity: 1 }] });
  expect(r.status).toBe(201);
  return r.body.data;
};
const assign = async (oid: string, operatorId: string | null) => {
  const r = await request(app).patch(`/api/admin/orders/${oid}/assign`).set(auth(admin)).send({ operatorId });
  expect(r.status).toBe(200);
};

beforeAll(async () => {
  process.env.BREVO_API_KEY = "test-brevo-key";
  process.env.EMAIL_FROM = "shop@example.com";
  delete process.env.WHATSAPP_TOKEN; delete process.env.TWILIO_ACCOUNT_SID;
  vi.stubGlobal("fetch", vi.fn(async (url: string, opts: any) => {
    if (String(url).includes("api.brevo.com")) sent.push(JSON.parse(opts.body));
    return { ok: true, status: 201, text: async () => "{}" };
  }));
  mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri());
  await seedAll(); app = createApp();
  admin = await login("admin@firoza.shop", "Admin123");
  for (const [n, email] of [[1, "opmail1@firoza.shop"], [2, "opmail2@firoza.shop"], [3, "opmail3@firoza.shop"]] as const) {
    const r = await request(app).post("/api/admin/operators").set(auth(admin))
      .send({ name: `Op Mail ${n}`, email, password: "Operator123", phone: `0175555555${n}` });
    expect(r.status).toBe(201);
  }
  // op3 blocked: never an "active operator" recipient.
  await User.updateOne({ email: "opmail3@firoza.shop" }, { $set: { isBlocked: true } });
  op1 = await login("opmail1@firoza.shop", "Operator123");
  op2 = await login("opmail2@firoza.shop", "Operator123");
  op1Id = String((await User.findOne({ email: "opmail1@firoza.shop" }))!._id);
  op2Id = String((await User.findOne({ email: "opmail2@firoza.shop" }))!._id);
  await request(app).post("/api/auth/register").send({
    name: "Cust Buyer", email: "cust-buyer@example.com", phone: "01812345678",
    password: "secret123", updateConsent: true });
  cust = await login("cust-buyer@example.com", "secret123");
  const p: any = await Product.findOne({ isActive: true }).sort({ physicalStock: -1 });
  productId = String(p._id);
  expect(admin && op1 && op2 && cust && productId).toBeTruthy();
}, 120000);
afterAll(async () => {
  vi.unstubAllGlobals();
  for (const [k, v] of [["BREVO_API_KEY", prevEnv.key], ["EMAIL_FROM", prevEnv.from],
    ["WHATSAPP_TOKEN", prevEnv.wa], ["TWILIO_ACCOUNT_SID", prevEnv.tw]] as const)
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  await mongoose.disconnect(); await mongo.stop();
});

describe("Operator email notifications (Brevo, masked, deduped)", () => {
  it("new guest order -> all active operators, blocked excluded, PII masked, no address", async () => {
    const o = await guestOrder("01712345679", "guest-buyer@example.com");
    const m1 = opMails("opmail1@firoza.shop", o.orderNumber);
    const m2 = opMails("opmail2@firoza.shop", o.orderNumber);
    expect(m1.length).toBe(1); expect(m2.length).toBe(1);
    expect(opMails("opmail3@firoza.shop", o.orderNumber).length).toBe(0);
    const body = `${m1[0].subject}\n${m1[0].htmlContent}\n${m1[0].textContent}`;
    expect(body).toContain("New order");
    expect(body).toContain("Guest");
    expect(body).toContain("017****679"); // masked mobile
    expect(body).toContain("gu****@example.com"); // masked email
    expect(body).not.toContain("01712345679");
    expect(body).not.toContain("guest-buyer@example.com");
    expect(body).not.toContain("Secret House 99"); // no delivery address
    expect(body).not.toContain("01799999999"); // no instructions PII
    expect(body).toContain("/orders?search=" + encodeURIComponent(o.orderNumber));
    const logs = await EmailLog.find({ type: "operator-order-new-order", orderNumber: o.orderNumber });
    expect(logs.length).toBe(2);
    expect(logs.every((l: any) => l.status === "sent" && l.dedupeKey)).toBe(true);
  });

  it("new customer order -> all active operators", async () => {
    const o = await custOrder();
    expect(opMails("opmail1@firoza.shop", o.orderNumber).length).toBe(1);
    expect(opMails("opmail2@firoza.shop", o.orderNumber).length).toBe(1);
    const body = opMails("opmail1@firoza.shop", o.orderNumber)[0].textContent;
    expect(body).toContain("Customer");
    expect(body).toContain("018****678");
    expect(body).not.toContain("01812345678");
    expect(body).not.toContain("Secret Flat 7");
  });

  it("assigned: status + Due + Paid go to assigned only; repeats send nothing", async () => {
    const o = await custOrder();
    await assign(o._id, op1Id);
    const before1 = opMails("opmail1@firoza.shop", o.orderNumber).length;
    const before2 = opMails("opmail2@firoza.shop", o.orderNumber).length;

    let r = await request(app).patch(`/api/admin/orders/${o._id}/status`).set(auth(admin))
      .send({ status: "Confirmed" });
    expect(r.status).toBe(200);
    expect(opMails("opmail1@firoza.shop", o.orderNumber).length).toBe(before1 + 1);
    expect(opMails("opmail2@firoza.shop", o.orderNumber).length).toBe(before2);
    expect(opMails("opmail1@firoza.shop", o.orderNumber).at(-1).textContent)
      .toContain("Pending -> Confirmed");
    // Same status again: no transition, no email.
    r = await request(app).patch(`/api/admin/orders/${o._id}/status`).set(auth(admin))
      .send({ status: "Confirmed" });
    expect(r.status).toBe(200);
    expect(opMails("opmail1@firoza.shop", o.orderNumber).length).toBe(before1 + 1);

    const partial = Math.floor(o.total / 2);
    r = await request(app).patch(`/api/admin/orders/${o._id}/payment`).set(auth(admin))
      .send({ paymentStatus: "Due", paidAmount: partial, transactionId: "TXN-SECRET-1" });
    expect(r.status).toBe(200);
    expect(opMails("opmail1@firoza.shop", o.orderNumber).length).toBe(before1 + 2);
    expect(opMails("opmail2@firoza.shop", o.orderNumber).length).toBe(before2);
    const dueMail = opMails("opmail1@firoza.shop", o.orderNumber).at(-1);
    expect(dueMail.textContent).toContain("Unpaid -> Due");
    expect(dueMail.textContent).not.toContain("TXN-SECRET-1"); // no txn id PII
    // Identical payment re-submit: not a change, no operator email.
    r = await request(app).patch(`/api/admin/orders/${o._id}/payment`).set(auth(admin))
      .send({ paymentStatus: "Due", paidAmount: partial, transactionId: "TXN-SECRET-1" });
    expect(r.status).toBe(200);
    expect(opMails("opmail1@firoza.shop", o.orderNumber).length).toBe(before1 + 2);

    r = await request(app).patch(`/api/admin/orders/${o._id}/payment`).set(auth(admin))
      .send({ paymentStatus: "Paid" });
    expect(r.status).toBe(200);
    expect(opMails("opmail1@firoza.shop", o.orderNumber).length).toBe(before1 + 3);
    expect(opMails("opmail1@firoza.shop", o.orderNumber).at(-1).textContent).toContain("Due -> Paid");

    // Unassign: next status change reaches every active operator again.
    await assign(o._id, null);
    r = await request(app).patch(`/api/admin/orders/${o._id}/status`).set(auth(admin))
      .send({ status: "Processing" });
    expect(r.status).toBe(200);
    expect(opMails("opmail1@firoza.shop", o.orderNumber).length).toBe(before1 + 4);
    expect(opMails("opmail2@firoza.shop", o.orderNumber).length).toBe(before2 + 1);
  });

  it("operator actor never emails themselves; other operators still hear it", async () => {
    const o = await custOrder(); // unassigned
    const b1 = opMails("opmail1@firoza.shop", o.orderNumber).length;
    const b2 = opMails("opmail2@firoza.shop", o.orderNumber).length;
    let r = await request(app).patch(`/api/admin/orders/${o._id}/status`).set(auth(op1))
      .send({ status: "Confirmed" });
    expect(r.status).toBe(200);
    expect(opMails("opmail1@firoza.shop", o.orderNumber).length).toBe(b1);
    expect(opMails("opmail2@firoza.shop", o.orderNumber).length).toBe(b2 + 1);
    r = await request(app).patch(`/api/admin/orders/${o._id}/payment`).set(auth(op2))
      .send({ paymentStatus: "Due", paidAmount: 10 });
    expect(r.status).toBe(200);
    expect(opMails("opmail1@firoza.shop", o.orderNumber).length).toBe(b1 + 1);
    expect(opMails("opmail2@firoza.shop", o.orderNumber).length).toBe(b2 + 1);
  });

  it("cancels: customer->assigned only, guest->all active, admin->assigned, operator->others", async () => {
    const o1 = await custOrder();
    await assign(o1._id, op2Id);
    const c1 = opMails("opmail1@firoza.shop", o1.orderNumber).length;
    const c2 = opMails("opmail2@firoza.shop", o1.orderNumber).length;
    let r = await request(app).post(`/api/orders/${o1._id}/cancel`).set(auth(cust))
      .send({ reason: "Call me 01712345679 or cust-buyer@example.com" });
    expect(r.status).toBe(200);
    expect(opMails("opmail1@firoza.shop", o1.orderNumber).length).toBe(c1);
    expect(opMails("opmail2@firoza.shop", o1.orderNumber).length).toBe(c2 + 1);
    const cancelMail = opMails("opmail2@firoza.shop", o1.orderNumber).at(-1);
    expect(cancelMail.textContent).toContain("Order cancelled");
    expect(cancelMail.textContent).not.toContain("01712345679"); // reason scrubbed
    expect(cancelMail.textContent).not.toContain("cust-buyer@example.com");

    const o2 = await guestOrder("01712345670", "guest2@example.com");
    const g1 = opMails("opmail1@firoza.shop", o2.orderNumber).length;
    const g2 = opMails("opmail2@firoza.shop", o2.orderNumber).length;
    r = await request(app).post("/api/guest/orders/cancel")
      .send({ orderNumber: o2.orderNumber, phone: "01712345670", reason: "Changed mind" });
    expect(r.status).toBe(200);
    expect(opMails("opmail1@firoza.shop", o2.orderNumber).length).toBe(g1 + 1);
    expect(opMails("opmail2@firoza.shop", o2.orderNumber).length).toBe(g2 + 1);

    const o3 = await custOrder();
    await assign(o3._id, op1Id);
    const a1 = opMails("opmail1@firoza.shop", o3.orderNumber).length;
    const a2 = opMails("opmail2@firoza.shop", o3.orderNumber).length;
    r = await request(app).patch(`/api/admin/orders/${o3._id}/status`).set(auth(admin))
      .send({ status: "Cancelled", note: "Admin decision" });
    expect(r.status).toBe(200);
    expect(opMails("opmail1@firoza.shop", o3.orderNumber).length).toBe(a1 + 1);
    expect(opMails("opmail2@firoza.shop", o3.orderNumber).length).toBe(a2);

    const o4 = await custOrder(); // unassigned, operator cancels
    const d1 = opMails("opmail1@firoza.shop", o4.orderNumber).length;
    const d2 = opMails("opmail2@firoza.shop", o4.orderNumber).length;
    r = await request(app).patch(`/api/admin/orders/${o4._id}/status`).set(auth(op1))
      .send({ status: "Cancelled", note: "No stock" });
    expect(r.status).toBe(200);
    expect(opMails("opmail1@firoza.shop", o4.orderNumber).length).toBe(d1);
    expect(opMails("opmail2@firoza.shop", o4.orderNumber).length).toBe(d2 + 1);
  });

  it("delivered + return-requested status emails reach assigned operator", async () => {
    const o = await custOrder();
    await assign(o._id, op1Id);
    const b1 = opMails("opmail1@firoza.shop", o.orderNumber).length;
    let r = await request(app).patch(`/api/admin/orders/${o._id}/status`).set(auth(admin))
      .send({ status: "Delivered" });
    expect(r.status).toBe(200);
    expect(opMails("opmail1@firoza.shop", o.orderNumber).length).toBe(b1 + 1);
    // COD auto-Paid rides in the status email (single mail, Paid line).
    expect(opMails("opmail1@firoza.shop", o.orderNumber).at(-1).textContent).toContain("COD / Paid");
    r = await request(app).post(`/api/orders/${o._id}/return`).set(auth(cust))
      .send({ productId, quantity: 1, reason: "Damaged" });
    expect(r.status).toBe(201);
    expect(opMails("opmail1@firoza.shop", o.orderNumber).length).toBe(b1 + 2);
    expect(opMails("opmail1@firoza.shop", o.orderNumber).at(-1).textContent)
      .toContain("Delivered -> ReturnRequested");
  });

  it("assigned operator blocked later -> falls back to remaining active operators", async () => {
    const o = await custOrder();
    await assign(o._id, op1Id);
    await User.updateOne({ _id: op1Id }, { $set: { isBlocked: true } });
    try {
      const b1 = opMails("opmail1@firoza.shop", o.orderNumber).length;
      const b2 = opMails("opmail2@firoza.shop", o.orderNumber).length;
      const r = await request(app).patch(`/api/admin/orders/${o._id}/status`).set(auth(admin))
        .send({ status: "Confirmed" });
      expect(r.status).toBe(200);
      expect(opMails("opmail1@firoza.shop", o.orderNumber).length).toBe(b1);
      expect(opMails("opmail2@firoza.shop", o.orderNumber).length).toBe(b2 + 1);
    } finally {
      await User.updateOne({ _id: op1Id }, { $set: { isBlocked: false } });
    }
  });

  it("dedupe per event+recipient under concurrent duplicate calls", async () => {
    const o: any = await Order.findOne().sort({ createdAt: -1 });
    const event = { kind: "status" as const, eventKey: `status:${o._id}:dedupe-probe`,
      actor: { role: "admin", name: "Admin" }, previousStatus: "Pending" };
    const before = sent.filter(m => String(m.subject).startsWith("Firoza Operator")).length;
    const [r1, r2] = await Promise.all([emailOperatorOrder(o, event), emailOperatorOrder(o, event)]);
    const statuses = [...r1, ...r2].map(r => r.status).sort();
    // Assigned-or-all resolution: each recipient sent once, duplicate once.
    expect(statuses.filter(s => s === "sent").length).toBeGreaterThan(0);
    expect(statuses.filter(s => s === "duplicate").length)
      .toBe(statuses.filter(s => s === "sent").length);
    const after = sent.filter(m => String(m.subject).startsWith("Firoza Operator")).length;
    expect(after - before).toBe(statuses.filter(s => s === "sent").length);
    const logs = await EmailLog.find({ dedupeKey: new RegExp(`dedupe-probe`) });
    expect(logs.length).toBe(statuses.filter(s => s === "sent").length);
    expect(logs.every((l: any) => l.status === "sent")).toBe(true);
    // A third call is fully duplicate, sends nothing.
    const r3 = await emailOperatorOrder(o, event);
    expect(r3.every(r => r.status === "duplicate")).toBe(true);
  });

  it("Brevo not configured: honest not-configured log, still deduped, order unaffected", async () => {
    const o = await custOrder();
    delete process.env.BREVO_API_KEY; delete process.env.EMAIL_FROM;
    try {
      const r = await request(app).patch(`/api/admin/orders/${o._id}/status`).set(auth(admin))
        .send({ status: "Confirmed" });
      expect(r.status).toBe(200);
      const logs = await EmailLog.find({ type: "operator-order-accepted", orderNumber: o.orderNumber });
      expect(logs.length).toBe(2);
      expect(logs.every((l: any) => l.status === "not-configured")).toBe(true);
    } finally {
      process.env.BREVO_API_KEY = "test-brevo-key";
      process.env.EMAIL_FROM = "shop@example.com";
    }
  });
});
