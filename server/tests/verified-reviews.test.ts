import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { readFileSync } from "fs";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, User, Order, Review, Notification } from "../src/models";

let mongo: MongoMemoryServer, app: any, product: any;
let tokenA = "", tokenB = "", tokenAdmin = "", userA: any, userB: any;
let paidOrder: any, unpaidOrder: any, reviewId = "";
const IMG = "data:image/png;base64,iVBORw0KGgo=";
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

async function register(email: string, phone: string) {
  await request(app).post("/api/auth/register").send({ name: email.split("@")[0], email, phone, password: "secret123", updateConsent: true });
  return (await request(app).post("/api/auth/login").send({ email, password: "secret123" })).body.token;
}
async function makeOrder(user: any, paymentStatus: string, n: string, status = "Delivered", paymentMethod = "COD") {
  return Order.create({
    orderNumber: n, user: user._id,
    items: [{ product: product._id, name: product.name, price: product.price, quantity: 1 }],
    subtotal: product.price, total: product.price, deliveryCharge: 0,
    address: { fullName: "T", phone: "01712345678", area: "Halishahar", details: "House 1" },
    paymentStatus, status, paymentMethod,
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
    .send({ email: admin.email, password: process.env.ADMIN_PASSWORD || "Admin123" })).body.token
    || (await request(app).post("/api/auth/login")
      .send({ email: admin.email, password: "admin123" })).body.token;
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
    expect(guestPage).toContain("guest onSummary={setSummary} />");
    const adminPage = readFileSync("../admin/src/app/reviews/page.tsx", "utf8");
    expect(adminPage).toContain("/api/admin/reviews");
  });
  it("Paid only: Confirmed/Processing/Shipped Paid can review; Cancelled/Refunded cannot", async () => {
    for (const [status, n] of [["Confirmed", "REV-CONFIRMED-PAID"], ["Processing", "REV-PROCESSING-PAID"], ["Shipped", "REV-SHIPPED-PAID"]] as const) {
      const o = await makeOrder(userB, "Paid", n, status);
      const elig = await request(app).get(`/api/products/${product._id}/reviews/eligibility`).set(auth(tokenB));
      expect(elig.body.eligible.some((e: any) => e.orderNumber === n)).toBe(true);
      expect((await request(app).post(`/api/products/${product._id}/reviews`).set(auth(tokenB))
        .send({ rating: 5, orderId: String(o._id), orderItemId: String(o.items[0]._id) })).status).toBe(201);
    }
    for (const [status, n] of [["Cancelled", "REV-CANCELLED-PAID"], ["Refunded", "REV-REFUNDED-PAID"]] as const) {
      const o = await makeOrder(userB, "Paid", n, status);
      expect((await request(app).post(`/api/products/${product._id}/reviews`).set(auth(tokenB))
        .send({ rating: 5, orderId: String(o._id), orderItemId: String(o.items[0]._id) })).status).toBe(403);
      const elig = await request(app).get(`/api/products/${product._id}/reviews/eligibility`).set(auth(tokenB));
      expect(elig.body.eligible.some((e: any) => e.orderNumber === n)).toBe(false);
    }
    // My Orders history: Confirmed+Paid item shows Write a Review state.
    const histB = await request(app).get("/api/orders/history").set(auth(tokenB));
    const cancelled = histB.body.data.orders.find((o: any) => o.orderNumber === "REV-CANCELLED-PAID");
    expect(cancelled.items[0].reviewReady).toBe(false);
    expect(cancelled.items[0].reviewEligible).toBe(false);
  });

  it("auto dedup 'Write a Review' notification on Paid (any status), deep link #ratings", async () => {
    expect(tokenAdmin).toBeTruthy();
    const tokenC = await register("rev-c@example.com", "01733333334");
    const userC: any = await User.findOne({ email: "rev-c@example.com" });
    // COD shipped/unpaid -> admin Delivered auto-Paids -> one notification
    const cod = await makeOrder(userC, "Unpaid", "REV-NOTIF-COD", "Shipped", "COD");
    expect(await Notification.countDocuments({ user: userC._id, title: "Write a Review" })).toBe(0);
    const st = await request(app).patch(`/api/admin/orders/${cod._id}/status`).set(auth(tokenAdmin)).send({ status: "Delivered" });
    expect(st.status).toBe(200);
    let notes: any[] = await Notification.find({ user: userC._id, title: "Write a Review" }).lean();
    expect(notes).toHaveLength(1);
    expect(notes[0].title).toBe("Write a Review"); // exact
    expect(notes[0].link).toBe(`/product/${product.slug || product._id}?reviewOrder=${cod._id}&reviewItem=${cod.items[0]._id}#review-form`);
    expect(notes[0].type).toBe("review-request");
    // repeat payment Paid tap must not duplicate (dedupeKey)
    await request(app).patch(`/api/admin/orders/${cod._id}/payment`).set(auth(tokenAdmin)).send({ paymentStatus: "Paid" });
    expect(await Notification.countDocuments({ user: userC._id, title: "Write a Review" })).toBe(1);
    // Due delivered -> no notification until Paid
    const due = await makeOrder(userC, "Due", "REV-NOTIF-DUE", "Shipped", "COD");
    await request(app).patch(`/api/admin/orders/${due._id}/status`).set(auth(tokenAdmin)).send({ status: "Delivered" });
    expect(await Notification.countDocuments({ user: userC._id, title: "Write a Review" })).toBe(1);
    await request(app).patch(`/api/admin/orders/${due._id}/payment`).set(auth(tokenAdmin)).send({ paymentStatus: "Paid" });
    notes = await Notification.find({ user: userC._id, title: "Write a Review" }).lean();
    expect(notes).toHaveLength(2);
    expect(new Set(notes.map((n: any) => n.dedupeKey)).size).toBe(2);
    // Confirmed + Paid (not delivered) also notifies exactly once.
    const confirmed = await makeOrder(userC, "Unpaid", "REV-NOTIF-CONFIRMED", "Confirmed", "COD");
    await request(app).patch(`/api/admin/orders/${confirmed._id}/payment`).set(auth(tokenAdmin)).send({ paymentStatus: "Paid" });
    await request(app).patch(`/api/admin/orders/${confirmed._id}/payment`).set(auth(tokenAdmin)).send({ paymentStatus: "Paid" });
    expect(await Notification.countDocuments({ user: userC._id, title: "Write a Review" })).toBe(3);
    // eligibility now lists all three items for C
    const elig = await request(app).get(`/api/products/${product._id}/reviews/eligibility`).set(auth(tokenC));
    expect(elig.body.eligible).toHaveLength(3);
  });

  it("admin filter product/rating + verified info + averages + approve/hide/delete", async () => {
    expect(tokenAdmin).toBeTruthy();
    const all = await request(app).get("/api/admin/reviews").set(auth(tokenAdmin));
    expect(all.status).toBe(200);
    expect(all.body.summary.total).toBeGreaterThanOrEqual(1);
    expect(all.body.summary.verified).toBe(all.body.summary.total);
    const pa = all.body.productAverages.find((x: any) => String(x.product._id) === String(product._id));
    expect(pa).toBeTruthy(); expect(pa.average).toBeGreaterThan(0);
    const byProduct = await request(app).get(`/api/admin/reviews?product=${product.slug || product._id}`).set(auth(tokenAdmin));
    expect(byProduct.body.data.every((r: any) => String(r.product._id) === String(product._id))).toBe(true);
    expect(byProduct.body.data[0].order.orderNumber).toBeTruthy();
    expect(["Delivered", "Confirmed", "Processing", "Shipped"]).toContain(byProduct.body.data[0].order.status);
    expect(byProduct.body.data[0].order.paymentStatus).toBe("Paid");
    expect(byProduct.body.data[0].verifiedPurchase).toBe(true);
    const rating = byProduct.body.data[0].rating;
    const byRating = await request(app).get(`/api/admin/reviews?product=${product._id}&rating=${rating}`).set(auth(tokenAdmin));
    expect(byRating.body.data.length).toBeGreaterThanOrEqual(1);
    expect(byRating.body.data.every((r: any) => r.rating === rating)).toBe(true);
    expect((await request(app).get("/api/admin/reviews?rating=9").set(auth(tokenAdmin))).status).toBe(400);
    const unknown = await request(app).get("/api/admin/reviews?product=no-such-product-xyz").set(auth(tokenAdmin));
    expect(unknown.body.data).toHaveLength(0);
    // approve alias: hide then approve -> visible again
    const target = byProduct.body.data[0];
    expect((await request(app).patch(`/api/admin/reviews/${target._id}`).set(auth(tokenAdmin)).send({ status: "hidden" })).status).toBe(200);
    const approved = await request(app).patch(`/api/admin/reviews/${target._id}`).set(auth(tokenAdmin)).send({ status: "approved" });
    expect(approved.status).toBe(200); expect(approved.body.data.status).toBe("visible");
  });

  it("orders page: no corner WhatsApp/call/chat floating logos (client+guest)", () => {
    for (const panel of ["client", "guest"]) {
      for (const comp of ["ContactButtons", "ChatWidget"]) {
        const src = readFileSync(`../${panel}/src/components/${comp}.tsx`, "utf8");
        expect(src, `${panel}/${comp}`).toContain('pathname === "/orders"');
      }
      const reviews = readFileSync(`../${panel}/src/components/ProductReviews.tsx`, "utf8");
      expect(reviews).toContain("payment for this product is Paid");
      expect(reviews).toContain("Write a Review");
      const page = readFileSync(`../${panel}/src/app/product/[id]/page.tsx`, "utf8");
      expect(page).toContain("#ratings");
    }
    const adminPage = readFileSync("../admin/src/app/reviews/page.tsx", "utf8");
    expect(adminPage).toContain("productAverages");
    expect(adminPage).toContain("Approve");
    expect(adminPage).toContain("Paid orders can review");
  });


  it("My Orders + guest history: product pic/slug/click data + per-item review state", async () => {
    await Product.findByIdAndUpdate(product._id, { images: ["https://example.com/product.jpg"] });
    const hist = await request(app).get("/api/orders/history").set(auth(tokenA));
    expect(hist.status).toBe(200);
    const paid = hist.body.data.orders.find((o: any) => o.orderNumber === "REV-PAID-2");
    expect(paid.items[0].image).toBe("https://example.com/product.jpg");
    expect(paid.items[0].productSlug).toBe(product.slug);
    expect(paid.items[0].productId).toBe(String(product._id));
    expect(paid.items[0].reviewed).toBe(true);
    expect(paid.items[0].reviewEligible).toBe(false);
    const unpaid = hist.body.data.orders.find((o: any) => o.orderNumber === "REV-UNPAID-1");
    expect(unpaid.items[0].reviewReady).toBe(false);
    expect(unpaid.items[0].reviewEligible).toBe(false);
    // Fresh Paid item is eligible and history backfills one
    // deduped review notification for it.
    const fresh = await makeOrder(userA, "Paid", "REV-HISTORY-FRESH", "Confirmed");
    const before = await Notification.countDocuments({ user: userA._id, title: "Write a Review" });
    const hist2 = await request(app).get("/api/orders/history").set(auth(tokenA));
    const row = hist2.body.data.orders.find((o: any) => o.orderNumber === "REV-HISTORY-FRESH");
    expect(row.items[0].reviewEligible).toBe(true);
    expect(row.items[0].reviewReady).toBe(true);
    await request(app).get("/api/orders/history").set(auth(tokenA));
    expect(await Notification.countDocuments({ user: userA._id, title: "Write a Review" })).toBe(before + 1);
    const note: any = await Notification.findOne({ dedupeKey: `review-request:${fresh._id}:${fresh.items[0]._id}` }).lean();
    expect(note.link).toContain(`reviewOrder=${fresh._id}&reviewItem=${fresh.items[0]._id}#review-form`);
    // Guest track/history carry the same pic + slug + review-ready flag.
    const guestOrder = await Order.create({
      orderNumber: "REV-GUEST-1", guestName: "Guest", guestPhone: "01799999999",
      items: [{ product: product._id, name: product.name, price: product.price, quantity: 2 }],
      subtotal: product.price * 2, total: product.price * 2, deliveryCharge: 0,
      address: { fullName: "Guest", phone: "01799999999", area: "Halishahar", details: "House 2" },
      paymentStatus: "Paid", status: "Processing", paymentMethod: "COD",
    });
    const track = await request(app).post("/api/guest/orders/track")
      .send({ orderNumber: guestOrder.orderNumber, phone: "01799999999" });
    expect(track.body.data.items[0].image).toBe("https://example.com/product.jpg");
    expect(track.body.data.items[0].productSlug).toBe(product.slug);
    expect(track.body.data.items[0].reviewReady).toBe(true);
    expect(track.body.data.items[0].reviewEligible).toBe(false); // guest: login required to submit
    const guestHist = await request(app).post("/api/guest/orders/history")
      .send({ orderNumber: guestOrder.orderNumber, phone: "01799999999" });
    expect(guestHist.body.data.orders[0].items[0].productSlug).toBe(product.slug);
    // UI wiring: clickable pic/name + per-item Write a Review both panels.
    const clientOrders = readFileSync("../client/src/app/orders/page.tsx", "utf8");
    expect(clientOrders).toContain("x.productSlug || x.productId || x.product");
    expect(clientOrders).toContain("x.reviewEligible");
    expect(clientOrders).toContain("Write a Review");
    expect(clientOrders).toContain("reviewOrder=${o._id}&reviewItem=${x._id}#review-form");
    const guestTrack = readFileSync("../guest/src/app/track/page.tsx", "utf8");
    expect(guestTrack).toContain("x.productSlug || x.productId || x.product");
    expect(guestTrack).toContain("x.reviewReady");
    expect(guestTrack).toContain("See Reviews");
    for (const panel of ["client", "guest"]) {
      const comp = readFileSync(`../${panel}/src/components/ProductReviews.tsx`, "utf8");
      expect(comp).toContain('q?.get("reviewOrder")'); // deep-link preselect
      expect(comp).toContain('q?.get("reviewItem")');
    }
  });

  it("King: top rated first (real ratings only) + Top Rated section/badge wiring", async () => {
    const { readFileSync } = await import("fs");
    for (const panel of ["client", "guest"]) {
      expect(readFileSync(`../${panel}/src/app/shop/page.tsx`, "utf8")).toContain(': "rating")');
      expect(readFileSync(`../${panel}/src/app/page.tsx`, "utf8")).toContain("topRated=1&sort=rating");
      expect(readFileSync(`../${panel}/src/app/page.tsx`, "utf8")).toContain("Top Rated Products");
      expect(readFileSync(`../${panel}/src/components/ui.tsx`, "utf8")).toContain("Top Rated");
    }
    const rated = await request(app).get("/api/products?topRated=1&sort=rating&limit=10");
    expect(rated.status).toBe(200);
    for (const p of rated.body.data) { expect(p.reviewCount).toBeGreaterThan(0); expect(p.rating).toBeGreaterThan(0); }
    const ratings = rated.body.data.map((p: any) => p.rating);
    expect(ratings).toEqual([...ratings].sort((a: number, b: number) => b - a));
  });

  it("King: admin+operator shop reply with verified badge, customer notified, operator audited", async () => {
    expect(tokenAdmin).toBeTruthy();
    const o = await makeOrder(userA, "Paid", "REV-REPLY-1", "Confirmed");
    const created = await request(app).post(`/api/products/${product._id}/reviews`).set(auth(tokenA))
      .send({ rating: 4, comment: "ভালো, ধন্যবাদ", orderId: String(o._id), orderItemId: String(o.items[0]._id) });
    expect(created.status).toBe(201);
    const rid = created.body.data._id;
    // admin+operator bell notification for the new review
    const staffNote: any = await Notification.findOne({ dedupeKey: `review-new:${rid}` }).lean();
    expect(staffNote).toBeTruthy();
    expect(staffNote.recipientRoles).toEqual(expect.arrayContaining(["admin", "operator"]));
    // customer cannot reply
    expect((await request(app).put(`/api/staff/reviews/${rid}/reply`).set(auth(tokenA)).send({ text: "hi" })).status).toBe(403);
    expect((await request(app).get("/api/staff/reviews").set(auth(tokenA))).status).toBe(403);
    // admin replies -> public shows verified shop reply, customer notified
    const notesBefore = await Notification.countDocuments({ user: userA._id, type: "review-reply" });
    const rep = await request(app).put(`/api/staff/reviews/${rid}/reply`).set(auth(tokenAdmin))
      .send({ text: "ধন্যবাদ King-এর কাস্টমার! আবার আসবেন।" });
    expect(rep.status).toBe(200);
    expect(rep.body.data.reply.byRole).toBe("admin");
    let pub = await request(app).get(`/api/products/${product._id}/reviews`);
    let row = pub.body.data.find((x: any) => String(x._id) === rid);
    expect(row.reply.text).toContain("ধন্যবাদ");
    expect(row.reply.byRole).toBeUndefined(); // King: only Verified Shop, no admin/operator mention
    expect(row.reply.byName).toBeUndefined();
    expect(row.reply.by).toBeUndefined(); // staff id not public
    expect(row.reports).toBeUndefined();
    expect(row.verifiedPurchase).toBe(true);
    expect(await Notification.countDocuments({ user: userA._id, type: "review-reply" })).toBe(notesBefore + 1);
    const note: any = await Notification.findOne({ user: userA._id, type: "review-reply" }).sort({ createdAt: -1 }).lean();
    expect(note.link).toContain("#reviews");
    // operator: list masked, cannot edit admin reply, cannot moderate
    const opCreate = await request(app).post("/api/admin/operators").set(auth(tokenAdmin))
      .send({ name: "Reply Op", email: "reply-op@test.shop", password: "Operator123", phones: "01911111111" });
    expect(opCreate.status).toBe(201);
    const opToken = (await request(app).post("/api/auth/login").send({ email: "reply-op@test.shop", password: "Operator123" })).body.token;
    expect(opToken).toBeTruthy();
    const staffList = await request(app).get("/api/staff/reviews").set(auth(opToken));
    expect(staffList.status).toBe(200);
    const opRow = staffList.body.data.find((x: any) => String(x._id) === rid);
    expect(opRow.user.email).toBeUndefined();
    expect(opRow.user.phone).toBeUndefined();
    expect((await request(app).put(`/api/staff/reviews/${rid}/reply`).set(auth(opToken)).send({ text: "hack" })).status).toBe(403);
    expect((await request(app).patch(`/api/admin/reviews/${rid}`).set(auth(opToken)).send({ status: "hidden" })).status).toBe(403);
    // admin deletes reply, operator posts own -> admin audit notification
    expect((await request(app).delete(`/api/staff/reviews/${rid}/reply`).set(auth(tokenAdmin))).status).toBe(200);
    const auditBefore = await Notification.countDocuments({ type: "review-reply", audience: "admin" });
    const opRep = await request(app).put(`/api/staff/reviews/${rid}/reply`).set(auth(opToken))
      .send({ text: "অপারেটর থেকে ধন্যবাদ!" });
    expect(opRep.status).toBe(200);
    expect(opRep.body.data.reply.byRole).toBe("operator");
    expect(await Notification.countDocuments({ type: "review-reply", audience: "admin" })).toBeGreaterThan(auditBefore);
    // operator edits + deletes own reply
    const opEdit = await request(app).put(`/api/staff/reviews/${rid}/reply`).set(auth(opToken)).send({ text: "আপডেট ধন্যবাদ!" });
    expect(opEdit.status).toBe(200);
    expect(opEdit.body.data.reply.editedAt).toBeTruthy();
    pub = await request(app).get(`/api/products/${product._id}/reviews`);
    row = pub.body.data.find((x: any) => String(x._id) === rid);
    expect(row.reply.text).toBe("আপডেট ধন্যবাদ!");
    expect(row.reply.byRole).toBeUndefined(); // only Verified Shop to customer
    expect(row.reply.byName).toBeUndefined();
    expect((await request(app).delete(`/api/staff/reviews/${rid}/reply`).set(auth(opToken))).status).toBe(200);
    pub = await request(app).get(`/api/products/${product._id}/reviews`);
    expect(pub.body.data.find((x: any) => String(x._id) === rid).reply?.text).toBeFalsy();
    // UI wiring: verified shop badge both panels, operator page+nav
    for (const panel of ["client", "guest"]) {
      const comp = readFileSync(`../${panel}/src/components/ProductReviews.tsx`, "utf8");
      expect(comp).toContain("Verified Shop");
      expect(comp).toContain('src="/logo-mark.svg"'); // shop logo on reply (King)
      expect(comp).toContain("Verified Purchase");
      expect(comp).toContain("r.reply.text");
      expect(comp).not.toContain("r.reply.byName");
      expect(comp).not.toContain("r.reply.byRole");
    }
    expect(readFileSync("../admin/src/app/reviews/page.tsx", "utf8")).toContain("/api/staff/reviews/");
    expect(readFileSync("../operator/src/app/reviews/page.tsx", "utf8")).toContain("/api/staff/reviews");
    expect(readFileSync("../operator/src/components/Shell.tsx", "utf8")).toContain('"/reviews"');
  });
});
