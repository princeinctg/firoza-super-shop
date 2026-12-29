import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { classifyBrevoError, recordBrevoResult, brevoStatus } from "../src/brevo-health";
import { sendMail, processEmailQueue } from "../src/email";
import { EmailLog, EmailQueue, Notification, User } from "../src/models";

// King 2026-12-29 "Brevo shes hole?": quota/fail -> Admin in-app
// notification (Brevo charai), critical bug email queue + retry,
// no fake sent claim.
let mongo: MongoMemoryServer;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  process.env.BREVO_API_KEY = "test-key";
  process.env.EMAIL_FROM = "shop@example.com";
  await User.create({ name: "Admin", email: "admin@example.com", phone: "01700000001", password: "x", role: "admin" });
});
afterAll(async () => { vi.unstubAllGlobals(); await mongoose.disconnect(); await mongo.stop(); });

describe("Brevo quota safeguard", () => {
  it("classifies quota / auth-ip / transient / not-configured", () => {
    expect(classifyBrevoError("Brevo 429: daily limit exceeded, quota")).toBe("quota");
    expect(classifyBrevoError("Brevo 401: unauthorized, IP not authorised")).toBe("auth-ip");
    expect(classifyBrevoError("Brevo 503: unavailable")).toBe("transient");
    expect(classifyBrevoError("BREVO_API_KEY + EMAIL_FROM not set")).toBe("not-configured");
  });
  it("quota failure: not sent, Admin in-app notification, bug email queued", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(
      JSON.stringify({ message: "daily limit exceeded" }), { status: 429 })));
    const r = await sendMail("admin@example.com", "Bug alert test", "<p>x</p>", "x",
      { type: "bug-alert", dedupeKey: "email:bug:quota-test:admin@example.com" });
    expect(r.status).toBe("failed"); // fake sent na
    await new Promise(res => setTimeout(res, 300));
    const notes = await Notification.find({ type: "brevo-alert" }).lean();
    expect(notes.length).toBeGreaterThanOrEqual(1);
    expect(notes[0].message).toContain("Admin app notifications");
    const queued = await EmailQueue.findOne({ dedupeKey: "email:bug:quota-test:admin@example.com" }).lean();
    expect(queued?.status).toBe("pending");
    const st = await brevoStatus();
    expect(st.dailyLimit).toBe(300);
    expect(st.level).toBe("exhausted");
  });
  it("queue retries and sends when Brevo returns", async () => {
    await EmailQueue.updateOne({}, { $set: { nextRetryAt: new Date(Date.now() - 1000) } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 201 })));
    const out = await processEmailQueue();
    expect(out.sent).toBe(1);
    expect((await EmailQueue.findOne({}).lean())?.status).toBe("sent");
    expect(await EmailLog.countDocuments({ status: "sent" })).toBeGreaterThanOrEqual(1);
  });
  it("same quota failure same day does not spam Admin", async () => {
    const before = await Notification.countDocuments({ type: "brevo-alert" });
    await recordBrevoResult({ ok: false, type: "otp-email", error: "Brevo 429: quota limit exceeded" });
    await recordBrevoResult({ ok: false, type: "otp-email", error: "Brevo 429: quota limit exceeded" });
    expect(await Notification.countDocuments({ type: "brevo-alert" })).toBe(before);
  });
});
