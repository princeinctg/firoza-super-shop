import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, Order } from "../src/models";

let mongo: MongoMemoryServer, app: any, product: any;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri());
  await seedAll(); app = createApp();
  product = await Product.findOne({ isActive: true, price: { $lt: 1000 } }).sort({ price: 1 });
  await Product.findByIdAndUpdate(product._id, { stock: 500 });
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

let n = 0;
async function chargeFor(area: string, details: string, extra: any = {}) {
  n++;
  const r = await request(app).post("/api/guest/orders").send({
    updateConsent: true, paymentMethod: "COD", ...extra,
    address: { fullName: "Charge Test", phone: `01710000${String(100 + n)}`, area, details },
    items: [{ productId: String(product._id), quantity: 1 }],
  });
  expect(r.status).toBe(201);
  const o: any = await Order.findOne({ orderNumber: r.body.data.orderNumber }).lean();
  return o.deliveryCharge;
}

describe("King: Halishahar banan choto/boro holeo charge auto", () => {
  it.each([
    ["halishahar l block", "House 1, halishahar, l block, Chattogram", 0],
    ["HALISHAHAR L BLOCK", "HOUSE 1, HALISHAHAR, L BLOCK", 0],
    ["Halishahar L-Block", "House 1, Halishahar, L-Block", 0],
    ["Block L", "House 1, Block L, Halishahar, Chattogram", 0],
    ["extra spaces/punct", "House 1,,  Halishahar...  L   Block", 0],
    ["halisahar misspell L", "House 1, halisahar, l block", 0],
    ["halishar misspell L", "House 1, halishar, L Block", 0],
    ["Bangla", "বাসা ১, হালিশহর, এল ব্লক, চট্টগ্রাম", 0],
    ["Bangla block first", "বাসা ১, ব্লক এল, হালিশহর", 0],
    ["halishahar only", "House 1, halishahar, Chattogram", 40],
    ["HALISHAHAR only", "HOUSE 1, HALISHAHAR", 40],
    ["halisahar only", "House 1, halisahar", 40],
    ["Bangla halishahar only", "বাসা ১, হালিশহর, চট্টগ্রাম", 40],
    ["other area", "House 1, Agrabad, Chattogram", 60],
    ["L Block without Halishahar", "House 1, L Block, Agrabad", 60],
  ])("%s -> ৳%i", async (_name, details, expected) => {
    expect(await chargeFor("Other Area", details as string)).toBe(expected);
  });
  it("client cannot fake free delivery", async () => {
    expect(await chargeFor("Other Area", "House 1, Agrabad, Chattogram", { deliveryCharge: 0 })).toBe(60);
  });
});
