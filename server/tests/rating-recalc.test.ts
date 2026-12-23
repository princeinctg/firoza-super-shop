import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { readFileSync } from "fs";
import { createApp, signToken } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, User, Order, Review } from "../src/models";

// King: review/rating delete or hide hole product rating + Top Rated
// recalc — stale rating thakbe na (no stale rating may remain).
let mongo: MongoMemoryServer, app: any, product: any, other: any;
let tokenA = "", tokenAdmin = "", userA: any;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

async function makeOrder(n: string) {
  return Order.create({
    orderNumber: n, user: userA._id,
    items: [{ product: product._id, name: product.name, price: product.price, quantity: 1 }],
    subtotal: product.price, total: product.price, deliveryCharge: 0,
    address: { fullName: "T", phone: "01712345678", area: "Halishahar", details: "House 1" },
    paymentStatus: "Paid", status: "Delivered", paymentMethod: "COD",
  });
}
async function review(n: string, rating: number) {
  const o: any = await makeOrder(n);
  const r = await request(app).post(`/api/products/${product._id}/reviews`).set(auth(tokenA))
    .send({ rating, comment: "x", orderId: String(o._id), orderItemId: String(o.items[0]._id) });
  expect(r.status).toBe(201);
  return r.body.data._id as string;
}
const topRatedIds = async () =>
  (await request(app).get("/api/products?topRated=1&sort=rating&limit=50")).body.data
    .map((p: any) => String(p._id));
const listRow = async (id: any) =>
  (await request(app).get("/api/products?sort=rating&limit=60")).body.data
    .find((p: any) => String(p._id) === String(id));

beforeAll(async () => {
  mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri());
  await seedAll(); app = createApp();
  const rows = await Product.find({ isActive: true }).sort({ price: 1 }).limit(2);
  product = rows[0]; other = rows[1];
  userA = await User.create({ name: "Rating Buyer", email: "rating-buyer@example.com", role: "customer" });
  tokenA = await signToken(userA);
  const admin: any = await User.findOne({ role: "admin" });
  tokenAdmin = await signToken(admin);
  // Seeded products carry no fake rating.
  expect(product.rating).toBe(0); expect(product.reviewCount).toBe(0);
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("King: rating recalc on review delete/hide — no stale Top Rated", () => {
  it("delete recalculates product rating, Top Rated and stored cache", async () => {
    const r5 = await review("RATE-DEL-5", 5);
    const r1 = await review("RATE-DEL-1", 1);
    let row = await listRow(product._id);
    expect(row.rating).toBe(3); expect(row.reviewCount).toBe(2);
    expect(await topRatedIds()).toContain(String(product._id));

    // Customer deletes the 5-star: rating must drop to the remaining 1.
    const del = await request(app).delete(`/api/reviews/${r5}`).set(auth(tokenA));
    expect(del.status).toBe(200);
    expect(del.body.reviewSummary).toMatchObject({ average: 1, total: 1 });
    row = await listRow(product._id);
    expect(row.rating).toBe(1); expect(row.reviewCount).toBe(1);
    const stored: any = await Product.findById(product._id).lean();
    expect(stored.rating).toBe(1); expect(stored.reviewCount).toBe(1);
    const detail = await request(app).get(`/api/products/${product._id}`);
    expect(detail.body.data.rating).toBe(1); expect(detail.body.data.reviewCount).toBe(1);

    // Admin deletes the last review: rating 0, out of Top Rated entirely.
    const adel = await request(app).delete(`/api/admin/reviews/${r1}`).set(auth(tokenAdmin));
    expect(adel.status).toBe(200);
    expect(adel.body.reviewSummary).toMatchObject({ average: 0, total: 0 });
    row = await listRow(product._id);
    expect(row.rating).toBe(0); expect(row.reviewCount).toBe(0);
    expect(await topRatedIds()).not.toContain(String(product._id));
  });

  it("hide recalculates; unhide restores; edit recalculates", async () => {
    const r4 = await review("RATE-HIDE-4", 4);
    const r2 = await review("RATE-HIDE-2", 2);
    expect((await listRow(product._id)).rating).toBe(3);

    const hide = await request(app).patch(`/api/admin/reviews/${r4}`)
      .set(auth(tokenAdmin)).send({ status: "hidden" });
    expect(hide.status).toBe(200);
    expect(hide.body.reviewSummary).toMatchObject({ average: 2, total: 1 });
    let row = await listRow(product._id);
    expect(row.rating).toBe(2); expect(row.reviewCount).toBe(1);

    // Hide the last visible one too: no rating, no Top Rated row.
    await request(app).patch(`/api/admin/reviews/${r2}`).set(auth(tokenAdmin)).send({ status: "hidden" });
    row = await listRow(product._id);
    expect(row.rating).toBe(0); expect(row.reviewCount).toBe(0);
    expect(await topRatedIds()).not.toContain(String(product._id));

    // Unhide + edit: rating follows the visible reviews again.
    await request(app).patch(`/api/admin/reviews/${r4}`).set(auth(tokenAdmin)).send({ status: "visible" });
    row = await listRow(product._id);
    expect(row.rating).toBe(4); expect(row.reviewCount).toBe(1);
    expect(await topRatedIds()).toContain(String(product._id));
    const edit = await request(app).patch(`/api/reviews/${r4}`).set(auth(tokenA)).send({ rating: 5 });
    expect(edit.status).toBe(200);
    expect((await listRow(product._id)).rating).toBe(5);
  });

  it("legacy stale stored rating is healed on read and never Top Rated", async () => {
    // Simulate pre-fix drift: stored 4.9/99 with zero visible reviews.
    await Product.findByIdAndUpdate(other._id, { rating: 4.9, reviewCount: 99 });
    expect(await Review.countDocuments({ product: other._id, status: { $ne: "hidden" } })).toBe(0);
    const row = await listRow(other._id);
    expect(row.rating).toBe(0); expect(row.reviewCount).toBe(0);
    expect(await topRatedIds()).not.toContain(String(other._id));
    // Search-speed snapshot: display is never stale even while warm;
    // the stored-value heal runs on snapshot load (deploy/restart or
    // 15s refresh), simulated here with a fresh app instance.
    const fresh = createApp();
    await request(fresh).get("/api/products?sort=rating&limit=60");
    const stored: any = await Product.findById(other._id).lean();
    expect(stored.rating).toBe(0); expect(stored.reviewCount).toBe(0); // healed in DB
    const detail = await request(app).get(`/api/products/${other._id}`);
    expect(detail.body.data.rating).toBe(0); expect(detail.body.data.reviewCount).toBe(0);
  });

  it("reseed never overwrites a live rating; header summary wiring", async () => {
    await seedAll();
    const row = await listRow(product._id);
    expect(row.rating).toBe(5); expect(row.reviewCount).toBe(1);
    for (const panel of ["client", "guest"]) {
      const comp = readFileSync(`../${panel}/src/components/ProductReviews.tsx`, "utf8");
      expect(comp).toContain("onSummary?.(d.reviewSummary)");
      const page = readFileSync(`../${panel}/src/app/product/[id]/page.tsx`, "utf8");
      expect(page).toContain("onSummary={setSummary}");
      expect(readFileSync(`../${panel}/src/lib/api.ts`, "utf8")).not.toContain("rating: 4.5");
    }
    expect(readFileSync("../server/src/seed-data.ts", "utf8")).not.toContain("rating: 4.5");
  });
});
