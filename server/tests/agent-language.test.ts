import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { seedAll } from "../src/seed-data";
import { agentReply, detectLanguage } from "../src/whatsapp-agent";

let mongo: MongoMemoryServer;
const BN = /[\u0980-\u09F2\u09F4-\u09FF]/; // Bengali script excluding ৳ taka sign

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedAll();
}, 120000);
afterAll(async () => { vi.unstubAllGlobals(); delete process.env.GEMINI_API_KEY; await mongoose.disconnect(); await mongo.stop(); });

describe("detectLanguage (King's rule)", () => {
  it("Bengali script -> bn, English -> en, Roman Bangla -> bn, ambiguous -> bn default", () => {
    expect(detectLanguage("Ferrero Rocher-এর দাম কত?")).toBe("bn");
    expect(detectLanguage("আসসালামু আলাইকুম")).toBe("bn");
    expect(detectLanguage("What is the price of Ferrero Rocher?")).toBe("en");
    expect(detectLanguage("Do you have chocolate available?")).toBe("en");
    expect(detectLanguage("hello")).toBe("en");
    expect(detectLanguage("Ferrero Rocher er dam koto? stock ache?")).toBe("bn");
    expect(detectLanguage("delivery charge koto hobe?")).toBe("bn");
    expect(detectLanguage("price koto?")).toBe("bn");
    expect(detectLanguage("assalamu alaikum")).toBe("bn");
    expect(detectLanguage("Ferrero Rocher")).toBe("bn"); // product name only -> default
    expect(detectLanguage("")).toBe("bn");
  });
});

describe("agentReply language templates (facts from DB)", () => {
  it("Bengali script question -> Bengali script reply with DB price/stock", async () => {
    const r = await agentReply("Ferrero Rocher-এর দাম কত?");
    expect(r.escalated).toBe(false);
    expect(r.reply).toMatch(BN);
    expect(r.reply).toContain("আপনার জন্য এই প্রোডাক্টগুলো পেয়েছি");
    expect(r.reply).toMatch(/Ferrero/);
    expect(r.reply).toMatch(/৳/);
    expect(r.reply).toMatch(/স্টকে আছে|স্টক শেষ/);
    expect(r.products.length).toBeGreaterThanOrEqual(1);
    expect(r.products[0].price).toBeGreaterThan(0);
  });

  it("Roman Bangla question -> Bengali script reply (never Banglish template)", async () => {
    const r = await agentReply("Ferrero Rocher er dam koto? stock ache?");
    expect(r.reply).toMatch(BN);
    expect(r.reply).toContain("আপনার জন্য এই প্রোডাক্টগুলো পেয়েছি");
    expect(r.reply).not.toContain("Here is what I found");
    expect(r.reply).toMatch(/Ferrero/);
    expect(r.reply).toMatch(/৳/);
  });

  it("English question -> English reply, no Bengali script", async () => {
    const r = await agentReply("What is the price of Ferrero Rocher?");
    expect(r.reply).toContain("Here is what I found");
    expect(r.reply).toMatch(/Ferrero/);
    expect(r.reply).toMatch(/৳/);
    expect(r.reply).not.toMatch(BN);
  });

  it("greetings and delivery info follow the same rule", async () => {
    expect((await agentReply("assalamu alaikum")).reply).toContain("আসসালামু আলাইকুম");
    expect((await agentReply("hello")).reply).toContain("Welcome to Firoza Super Shop");
    const bnDelivery = await agentReply("delivery charge koto hobe?");
    expect(bnDelivery.reply).toContain("ডেলিভারি");
    expect(bnDelivery.reply).toContain("ক্যাশ অন ডেলিভারি");
    const enDelivery = await agentReply("How much is the delivery charge?");
    expect(enDelivery.reply).toContain("Delivery:");
    expect(enDelivery.reply).not.toMatch(BN);
  });

  it("escalation reply language matches input, owner named", async () => {
    const bn = await agentReply("ovijog ache, taka ferot chai", "01711111111");
    expect(bn.escalated).toBe(true);
    expect(bn.reply).toMatch(BN);
    expect(bn.reply).toContain("Zakaria Islam Farhan");
    const en = await agentReply("I want to complain about a damaged parcel, refund please", "01711111111");
    expect(en.escalated).toBe(true);
    expect(en.reply).not.toMatch(BN);
    expect(en.reply).toContain("Zakaria Islam Farhan");
  });

  it("Gemini prompt carries language rule; wrong-language Gemini reply falls back to rule template", async () => {
    process.env.GEMINI_API_KEY = "test-key-not-real";
    let capturedBody = "";
    const geminiStub = (text: string) => vi.fn(async (_url: string, opts: any) => {
      capturedBody = opts.body;
      return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) };
    });
    try {
      vi.stubGlobal("fetch", geminiStub("Ferrero Rocher-এর দাম উপরে দেওয়া আছে। ক্যাশ অন ডেলিভারি সুবিধা আছে।"));
      const bn = await agentReply("Ferrero Rocher er dam koto?");
      expect(bn.source).toBe("gemini");
      expect(bn.reply).toMatch(BN);
      expect(capturedBody).toContain("Reply ONLY in Bengali script");

      vi.stubGlobal("fetch", geminiStub("The price is listed above. Cash on Delivery available."));
      const fallback = await agentReply("Ferrero Rocher er dam koto?");
      expect(fallback.source).toBe("rule"); // English Gemini answer rejected for Roman Bangla input
      expect(fallback.reply).toContain("আপনার জন্য এই প্রোডাক্টগুলো পেয়েছি");

      vi.stubGlobal("fetch", geminiStub("Here is the Ferrero Rocher price from our shop. Cash on Delivery available."));
      const en = await agentReply("What is the price of Ferrero Rocher?");
      expect(en.source).toBe("gemini");
      expect(capturedBody).toContain("Reply in English only");
    } finally {
      vi.unstubAllGlobals();
      delete process.env.GEMINI_API_KEY;
    }
  });
});
