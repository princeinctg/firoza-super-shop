import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Coupon, Product, User } from "../src/models";
let mongod: any, app: any, adminToken = "";
beforeAll(async () => {
  mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri()); await seedAll(); app = createApp();
  const login = await request(app).post("/api/auth/login").send({ email: "admin@firoza.shop", password: "Admin123" });
  adminToken = login.body.token;
});
afterAll(async () => { await mongoose.disconnect(); await mongod.stop(); });
describe("coupon visibility + product coupons (King)", () => {
  it("no default coupon shown; hidden special codes still validate manually", async () => {
    const v = await request(app).get("/api/coupons/visible");
    expect(v.status).toBe(200);
    expect(v.body.data).toEqual([]); // FIROZA5 removed from customer panel
    const p: any = await Product.findOne().lean();
    const prod: any = await Product.create({ name: "Vis Test", slug: "vis-test", category: p.category, price: 1000, physicalStock: 5 });
    for (const [code, disc] of [["WELCOME10", 100], ["FIROZASTR", 200], ["FIROZA5", 50]] as const) {
      const r = await request(app).post("/api/guest/coupons/validate").send({ code, phone: "01711111111", items: [{ productId: String(prod._id), quantity: 1 }] });
      expect(r.status).toBe(200); expect(r.body.discount).toBe(disc);
    }
    const all: any[] = await Coupon.find({ code: { $in: ["FIROZA5", "WELCOME10", "FIROZASTR"] } }).lean();
    expect(all.every(c => !c.isVisible)).toBe(true);
    // King: Show/Hide toggle must work even with no product chosen.
    const f5: any = await Coupon.findOne({ code: "FIROZA5" }).lean();
    const shown = await request(app).patch(`/api/admin/coupons/${f5._id}`).set("Authorization", `Bearer ${adminToken}`)
      .send({ isVisible: true });
    expect(shown.body.data.isVisible).toBe(true);
    const vShown = await request(app).get("/api/coupons/visible");
    expect(vShown.body.data.map((c: any) => c.code)).toContain("FIROZA5"); // general coupon now shown at checkout
    const hid = await request(app).patch(`/api/admin/coupons/${f5._id}`).set("Authorization", `Bearer ${adminToken}`)
      .send({ isVisible: false });
    expect(hid.body.data.isVisible).toBe(false);
    const vHid = await request(app).get("/api/coupons/visible");
    expect(vHid.body.data.map((c: any) => c.code)).not.toContain("FIROZA5"); // hidden again = code-only
  });

  it("admin product coupon: customer sees it, discount only on chosen product", async () => {
    const p: any = await Product.findOne().lean();
    const chosen: any = await Product.create({ name: "Coupon Chosen", slug: "coupon-chosen", category: p.category, price: 1000, physicalStock: 5 });
    const other: any = await Product.create({ name: "Coupon Other", slug: "coupon-other", category: p.category, price: 1000, physicalStock: 5 });
    const created = await request(app).post("/api/admin/coupons").set("Authorization", `Bearer ${adminToken}`)
      .send({ code: "CHOSEN15", discountType: "percent", discountValue: 15, minOrder: 0, products: [String(chosen._id)] });
    expect(created.status).toBe(201);
    expect(created.body.data.isVisible).toBe(true); // admin adds product coupon -> customer sees

    const v = await request(app).get("/api/coupons/visible");
    expect(v.body.data.map((c: any) => c.code)).toEqual(["CHOSEN15"]);
    expect(v.body.data[0].productIds).toEqual([String(chosen._id)]);
    expect(v.body.data[0].productNames).toEqual(["Coupon Chosen"]);

    // product page shows the coupon
    const detail = await request(app).get(`/api/products/${chosen._id}`);
    expect(detail.body.coupons.map((c: any) => c.code)).toEqual(["CHOSEN15"]);

    // discount only on chosen product, not the whole cart
    const both = await request(app).post("/api/guest/coupons/validate")
      .send({ code: "CHOSEN15", phone: "01722222222", items: [{ productId: String(chosen._id), quantity: 1 }, { productId: String(other._id), quantity: 1 }] });
    expect(both.status).toBe(200); expect(both.body.discount).toBe(150); expect(both.body.eligibleSubtotal).toBe(1000);

    // wrong product in cart -> rejected with clear message
    const wrong = await request(app).post("/api/guest/coupons/validate")
      .send({ code: "CHOSEN15", phone: "01722222222", items: [{ productId: String(other._id), quantity: 1 }] });
    expect(wrong.status).toBe(400); expect(wrong.body.message).toMatch(/specific product/);

    // admin can reassign coupon to another product
    const coupon: any = await Coupon.findOne({ code: "CHOSEN15" }).lean();
    const patched = await request(app).patch(`/api/admin/coupons/${coupon._id}`).set("Authorization", `Bearer ${adminToken}`)
      .send({ products: [String(other._id)] });
    expect(patched.status).toBe(200);
    const v2 = await request(app).get("/api/coupons/visible");
    expect(v2.body.data[0].productNames).toEqual(["Coupon Other"]);
    const adminList = await request(app).get("/api/admin/coupons").set("Authorization", `Bearer ${adminToken}`);
    expect(adminList.body.data.find((c: any) => c.code === "CHOSEN15").products[0].name).toBe("Coupon Other");
    // King FAPORBAZ bug: saving a product coupon publishes it active+visible
    // even if flags were off, so checkout shows it and click applies.
    const off = await request(app).patch(`/api/admin/coupons/${coupon._id}`).set("Authorization", `Bearer ${adminToken}`)
      .send({ isActive: false, isVisible: false });
    expect(off.body.data.isActive).toBe(false); // deliberate toggle still works
    const republish = await request(app).patch(`/api/admin/coupons/${coupon._id}`).set("Authorization", `Bearer ${adminToken}`)
      .send({ products: [String(other._id)], isActive: false, isVisible: false });
    expect(republish.body.data.isActive).toBe(true);
    expect(republish.body.data.isVisible).toBe(true);
    const v3 = await request(app).get("/api/coupons/visible");
    expect(v3.body.data.map((c: any) => c.code)).toContain("CHOSEN15");
  });

  it("admin dustbin delete removes coupon permanently (King)", async () => {
    const created = await request(app).post("/api/admin/coupons").set("Authorization", `Bearer ${adminToken}`)
      .send({ code: "DELETEME", discountType: "percent", discountValue: 5, minOrder: 0 });
    expect(created.status).toBe(201);
    const id = created.body.data._id;
    // no login -> cannot delete
    expect((await request(app).delete(`/api/admin/coupons/${id}`)).status).toBe(401);
    const del = await request(app).delete(`/api/admin/coupons/${id}`).set("Authorization", `Bearer ${adminToken}`);
    expect(del.status).toBe(200);
    expect(await Coupon.findById(id)).toBeNull(); // gone from DB, not just inactive
    const list = await request(app).get("/api/admin/coupons").set("Authorization", `Bearer ${adminToken}`);
    expect(list.body.data.some((c: any) => c.code === "DELETEME")).toBe(false);
    // code no longer gives discount
    const p: any = await Product.findOne({ price: 1000 }).lean();
    const v = await request(app).post("/api/guest/coupons/validate")
      .send({ code: "DELETEME", phone: "01733333333", items: [{ productId: String(p._id), quantity: 1 }] });
    expect(v.status).toBe(400);
    // deleting again -> 404
    expect((await request(app).delete(`/api/admin/coupons/${id}`).set("Authorization", `Bearer ${adminToken}`)).status).toBe(404);
  });

  it("normal coupon once in life per customer; special code lifetime unlimited (King)", async () => {
    const p: any = await Product.findOne().lean();
    const prod: any = await Product.create({ name: "Once Life", slug: "once-life", category: p.category, price: 1000, physicalStock: 20 });
    const addr = (phone: string) => ({ fullName: "Test Buyer", phone, area: "Halishahar", details: "House 1, Road 2" });
    const order = (phone: string, code: string) => request(app).post("/api/guest/orders")
      .send({ updateConsent: true, marketingConsent: true, address: addr(phone), paymentMethod: "COD", couponCode: code, items: [{ productId: String(prod._id), quantity: 1 }] });
    // FIROZA5 normal: first ok, same phone again rejected, other customer ok
    expect((await order("01744444444", "FIROZA5")).status).toBe(201);
    const again = await order("01744444444", "FIROZA5");
    expect(again.status).toBe(400); expect(again.body.message).toMatch(/once in life/);
    expect((await order("01755555555", "FIROZA5")).status).toBe(201);
    const normal: any = await Coupon.findOne({ code: "FIROZA5" }).lean();
    expect(normal.isSpecial).toBeFalsy();
    expect(normal.usedByPhones).toEqual(expect.arrayContaining(["01744444444", "01755555555"]));
    // FIROZASTR special: same customer again and again, lifetime
    expect((await order("01744444444", "FIROZASTR")).status).toBe(201);
    expect((await order("01744444444", "FIROZASTR")).status).toBe(201);
    expect((await order("01744444444", "FIROZASTR")).status).toBe(201);
    const special: any = await Coupon.findOne({ code: "FIROZASTR" }).lean();
    expect(special.isSpecial).toBe(true);
    // admin can flag a new coupon special
    const made = await request(app).post("/api/admin/coupons").set("Authorization", `Bearer ${adminToken}`)
      .send({ code: "VIPFOREVER", discountType: "percent", discountValue: 7, isSpecial: true });
    expect(made.status).toBe(201); expect(made.body.data.isSpecial).toBe(true);
    expect((await order("01766666666", "VIPFOREVER")).status).toBe(201);
    expect((await order("01766666666", "VIPFOREVER")).status).toBe(201);
  });

  it("same product max 1 coupon; discounted product shows no coupon (King)", async () => {
    const p: any = await Product.findOne().lean();
    const plain: any = await Product.create({ name: "One Coupon Only", slug: "one-coupon-only", category: p.category, price: 1000, physicalStock: 5 });
    const disc: any = await Product.create({ name: "Already Discounted", slug: "already-discounted", category: p.category, price: 1000, discountPrice: 800, physicalStock: 5 });
    const post = (body: any) => request(app).post("/api/admin/coupons").set("Authorization", `Bearer ${adminToken}`).send(body);
    // first coupon on the product: ok
    expect((await post({ code: "ONLYONE", discountType: "percent", discountValue: 10, products: [String(plain._id)] })).status).toBe(201);
    // second coupon on same product: rejected (max 1)
    const second = await post({ code: "SECONDONE", discountType: "percent", discountValue: 20, products: [String(plain._id)] });
    expect(second.status).toBe(400); expect(second.body.message).toMatch(/maximum 1 coupon per product/);
    // coupon on already-discounted product: rejected
    const onDisc = await post({ code: "DISCCOUPON", discountType: "percent", discountValue: 10, products: [String(disc._id)] });
    expect(onDisc.status).toBe(400); expect(onDisc.body.message).toMatch(/Already discounted/);
    // legacy duplicate + discounted assignment in DB: customer still sees max 1 / none
    await Coupon.create({ code: "LEGACYDUP", discountType: "percent", discountValue: 5, isActive: true, isVisible: true, products: [plain._id] });
    await Coupon.create({ code: "LEGACYDISC", discountType: "percent", discountValue: 5, isActive: true, isVisible: true, products: [disc._id] });
    const v = await request(app).get("/api/coupons/visible");
    const forPlain = v.body.data.filter((c: any) => (c.productIds || []).includes(String(plain._id)));
    expect(forPlain).toHaveLength(1); // maximum 1 coupon shown for the product
    expect(v.body.data.map((c: any) => c.code)).not.toContain("LEGACYDISC"); // discounted: coupon not shown
    const detailPlain = await request(app).get(`/api/products/${plain._id}`);
    expect(detailPlain.body.coupons).toHaveLength(1);
    const detailDisc = await request(app).get(`/api/products/${disc._id}`);
    expect(detailDisc.body.coupons).toEqual([]); // already discounted -> no coupon on product page
    // typing the code on a discounted-only cart: no discount
    const typed = await request(app).post("/api/guest/coupons/validate")
      .send({ code: "LEGACYDISC", phone: "01777777777", items: [{ productId: String(disc._id), quantity: 1 }] });
    expect(typed.status).toBe(400); expect(typed.body.message).toMatch(/already discounted/);
    // product gains a discount later -> its coupon stops showing
    await Product.findByIdAndUpdate(plain._id, { discountPrice: 900 });
    const v2 = await request(app).get("/api/coupons/visible");
    expect(v2.body.data.some((c: any) => (c.productIds || []).includes(String(plain._id)))).toBe(false);
    const detail2 = await request(app).get(`/api/products/${plain._id}`);
    expect(detail2.body.coupons).toEqual([]);
  });
});
