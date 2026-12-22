import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { readFileSync } from "fs";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, User, Order, Review } from "../src/models";

let mongo: MongoMemoryServer, app: any, product: any;
let tokenA = "", tokenB = "", tokenAdmin = "", userA: any, userB: any;
let paidOrder: any, unpaidOrder: any, reviewId = "";
const IMG = "data:image/png;base64,iVBORw0KGgo=";
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

async function register(email: string, phone: string) {
  await request(app).post("/api/auth/register").send({ name: email.split("@")[0], email, phone, password: "secret123", updateConsent: true });
  return (await request(app).post("/api/auth/login").send({ email, password: "secret123" })).body.token;
}
async function makeOrder(user: any, paymentStatus: string, n: string) {
  return Order.create({
    orderNumber: n, user: user._id,
    items: [{ product: product._id, name: product.name, price: product.price, quantity: 1 }],
    subtotal: product.price, total: product.price, deliveryCharge: 0,
    address: { fullName: "T", phone: "01712345678", area: "Halishahar", details: "House 1" },
    paymentStatus, status: "Delivered",
  });
}

beforeAll(async () => {
  mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri());
  await seedAll(); app = createApp();
  product = await Product.findOne({ isActive: true }).sort({ price: 1 });
  tokenA = await register("rev-a@example.com", "01711111112");
  tokenB = await register("rev-b@example.com", "01722222223");
  userA = await User.findOne({ email: "rev-a@example.com" });
  userB = await User.findOne({ email: "rev-b@example.com" });
  const admin: any = await User.findOne({ role: "admin" });
  tokenAdmin = (await request(app).post("/api/auth/login")
    .send({ email: admin.email, password: process.env.ADMIN_PASSWORD || "admin123" })).body.token;
  paidOrder = await makeOrder(userA, "Paid", "REV-PAID-1");
  unpaidOrder = await makeOrder(userA, "Unpaid", "REV-UNPAID-1");
  expect(tokenA && tokenB).toBeTruthy();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

describe("King: verified purchase reviews only", () => {
  it("non-buyer, unpaid, unauth and staff cannot review", async () => {
    const itemId = String(paidOrder.items[0]._id);
    // unauth
    expect((await request(app).post(`/api/products/${product._id}/reviews`)
      .send({ rating: 5, orderId: String(paidOrder._id), orderItemId: itemId })).status).toBe(401);
    // B did not buy (uses A's order)
    expect((await request(app).post(`/api/products/${product._id}/reviews`).set(auth(tokenB))
      .send({ rating: 5, orderId: String(paidOrder._id), orderItemId: itemId })).status).toBe(403);
    // A but payment not Paid
    expect((await request(app).post(`/api/products/${product._id}/reviews`).set(auth(tokenA))
      .send({ rating: 5, orderId: String(unpaidOrder._id), orderItemId: String(unpaidOrder.items[0]._id) })).status).toBe(403);
    // eligibility: A has exactly the paid item, B none
    const eligA = await request(app).get(`/api/products/${product.slug || product._id}/reviews/eligibility`).set(auth(tokenA));
    expect(eligA.body.eligible).toHaveLength(1);
    expect(eligA.body.eligible[0].orderNumber).toBe("REV-PAID-1");
    const eligB = await request(app).get(`/api/products/${product._id}/reviews/eligibility`).set(auth(tokenB));
    expect(eligB.body.eligible).toHaveLength(0);
  });

  it("paid buyer reviews once with image; duplicate blocked; summary/distribution/sort", async () => {
    const r = await request(app).post(`/api/products/${product.slug || product._id}/reviews`).set(auth(tokenA))
      .send({ rating: 5, comment: "খুব ভালো", images: [IMG], orderId: String(paidOrder._id), orderItemId: String(paidOrder.items[0]._id) });
    expect(r.status).toBe(201);
    expect(r.body.data.verifiedPurchase).toBe(true);
    expect(r.body.data.images).toHaveLength(1);
    reviewId = r.body.data._id;
    // duplicate same order item
    expect((await request(app).post(`/api/products/${product._id}/reviews`).set(auth(tokenA))
      .send({ rating: 1, orderId: String(paidOrder._id), orderItemId: String(paidOrder.items[0]._id) })).status).toBe(409);
    // bad image rejected on a fresh paid order
    const o2 = await makeOrder(userA, "Paid", "REV-PAID-2");
    expect((await request(app).post(`/api/products/${product._id}/reviews`).set(auth(tokenA))
      .send({ rating: 4, images: ["https://evil.example/x.png"], orderId: String(o2._id), orderItemId: String(o2.items[0]._id) })).status).toBe(400);
    const r2 = await request(app).post(`/api/products/${product._id}/reviews`).set(auth(tokenA))
      .send({ rating: 2, comment: "মোটামুটি", orderId: String(o2._id), orderItemId: String(o2.items[0]._id) });
    expect(r2.status).toBe(201);
    // public list + summary
    const pub = await request(app).get(`/api/products/${product.slug || product._id}/reviews?sort=highest`);
    expect(pub.body.data.map((x: any) => x.rating)).toEqual([5, 2]);
    expect(pub.body.reviewSummary.total).toBe(2);
    expect(pub.body.reviewSummary.average).toBe(3.5);
    expect(pub.body.reviewSummary.distribution["5"]).toBe(1);
    const low = await request(app).get(`/api/products/${product._id}/reviews?sort=lowest`);
    expect(low.body.data.map((x: any) => x.rating)).toEqual([2, 5]);
    // product detail carries summary + verified badge data
    const detail = await request(app).get(`/api/products/${product.slug || product._id}`);
    expect(detail.body.reviewSummary.total).toBe(2);
    expect(detail.body.reviews[0].verifiedPurchase).toBe(true);
    const p: any = await Product.findById(product._id);
    expect(p.reviewCount).toBe(2); expect(p.rating).toBe(3.5);
  });

  it("own edit/delete only; report; admin moderation hide/show/delete", async () => {
    // B cannot edit/delete A's review
    expect((await request(app).patch(`/api/reviews/${reviewId}`).set(auth(tokenB)).send({ rating: 1 })).status).toBe(404);
    expect((await request(app).delete(`/api/reviews/${reviewId}`).set(auth(tokenB))).status).toBe(404);
    // A edits own
    const edit = await request(app).patch(`/api/reviews/${reviewId}`).set(auth(tokenA)).send({ rating: 4, comment: "ভালো" });
    expect(edit.status).toBe(200); expect(edit.body.data.rating).toBe(4);
    // B reports, duplicate report idempotent, own report blocked
    expect((await request(app).post(`/api/reviews/${reviewId}/report`).set(auth(tokenA)).send({})).status).toBe(400);
    expect((await request(app).post(`/api/reviews/${reviewId}/report`).set(auth(tokenB)).send({ reason: "spam" })).status).toBe(200);
    const again = await request(app).post(`/api/reviews/${reviewId}/report`).set(auth(tokenB)).send({});
    expect(again.body.alreadyReported).toBe(true);
    // customer cannot moderate
    expect((await request(app).get("/api/admin/reviews").set(auth(tokenB))).status).toBe(403);
    if (tokenAdmin) {
      const list = await request(app).get("/api/admin/reviews?reported=1").set(auth(tokenAdmin));
      expect(list.status).toBe(200);
      expect(list.body.data.some((x: any) => String(x._id) === reviewId)).toBe(true);
      // hide -> disappears publicly, rating recomputed
      expect((await request(app).patch(`/api/admin/reviews/${reviewId}`).set(auth(tokenAdmin)).send({ status: "hidden" })).status).toBe(200);
      const pub = await request(app).get(`/api/products/${product._id}/reviews`);
      expect(pub.body.data.some((x: any) => String(x._id) === reviewId)).toBe(false);
      expect(pub.body.reviewSummary.total).toBe(1);
      // show again
      await request(app).patch(`/api/admin/reviews/${reviewId}`).set(auth(tokenAdmin)).send({ status: "visible" });
      expect((await request(app).get(`/api/products/${product._id}/reviews`)).body.reviewSummary.total).toBe(2);
    }
    // A deletes own
    expect((await request(app).delete(`/api/reviews/${reviewId}`).set(auth(tokenA))).status).toBe(200);
    expect(await Review.findById(reviewId)).toBeNull();
  });

  it("client+guest product page: redesign + share + reviews wired", () => {
    for (const panel of ["client", "guest"]) {
      const page = readFileSync(`../${panel}/src/app/product/[id]/page.tsx`, "utf8");
      expect(page).toContain("ProductReviews");
      expect(page).toContain("ShareButton");
      expect(page).toContain("/product/${p.slug || p._id}");
      const comp = readFileSync(`../${panel}/src/components/ProductReviews.tsx`, "utf8");
      expect(comp).toContain("Verified Purchase");
      expect(comp).toContain("distribution");
    }
    const guestPage = readFileSync("../guest/src/app/product/[id]/page.tsx", "utf8");
    expect(guestPage).toContain("guest />");
    const adminPage = readFileSync("../admin/src/app/reviews/page.tsx", "utf8");
    expect(adminPage).toContain("/api/admin/reviews");
  });
});
