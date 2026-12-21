import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Coupon, Product } from "../src/models";
let mongod: any, app: any;
beforeAll(async () => { mongod = await MongoMemoryServer.create(); await mongoose.connect(mongod.getUri()); await seedAll(); app = createApp(); });
afterAll(async () => { await mongoose.disconnect(); await mongod.stop(); });
describe("coupon visibility", () => {
  it("only FIROZA5 visible, hidden 10/20 still validate", async () => {
    const v = await request(app).get("/api/coupons/visible");
    expect(v.status).toBe(200);
    expect(v.body.data.map((c:any)=>c.code)).toEqual(["FIROZA5"]);
    const p:any = await Product.findOne({ discountPrice: { $exists: false } }).lean() || await Product.findOne().lean();
    // use a fresh non-discounted product
    const prod:any = await Product.create({ name:"Vis Test", slug:"vis-test", category:p.category, price:1000, physicalStock:5 });
    for (const [code,disc] of [["WELCOME10",100],["FIROZASTR",200],["FIROZA5",50]] as const) {
      const r = await request(app).post("/api/guest/coupons/validate").send({ code, phone:"01711111111", items:[{productId:String(prod._id),quantity:1}] });
      expect(r.status).toBe(200); expect(r.body.discount).toBe(disc);
    }
    const all:any[] = await Coupon.find({code:{$in:["FIROZA5","WELCOME10","FIROZASTR"]}}).lean();
    expect(all.find(c=>c.code==="FIROZA5").isVisible).toBe(true);
    expect(all.find(c=>c.code==="WELCOME10").isVisible).toBe(false);
    expect(all.find(c=>c.code==="FIROZASTR").isVisible).toBe(false);
  });
});
