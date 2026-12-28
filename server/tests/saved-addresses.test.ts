import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { readFileSync } from "fs";
import { createApp } from "../src/app";
import { seedAll } from "../src/seed-data";
import { Product, User, Order } from "../src/models";

let mongo: MongoMemoryServer, app: any, product: any, tokenA = "", tokenB = "";
const home = { label: "বাসা", fullName: "Addr Rahim", phone: "01712345678", email: "rahim@example.com", area: "Halishahar L Block", details: "House 1, Road 2, L Block", instructions: "Gate e call" };
const office = { label: "অফিস", fullName: "Addr Rahim Office", phone: "01812345678", email: "", area: "Halishahar", details: "Office 5, Road 9", instructions: "" };

beforeAll(async () => {
  mongo = await MongoMemoryServer.create(); await mongoose.connect(mongo.getUri());
  await seedAll(); app = createApp();
  product = await Product.findOne({ isActive: true }).sort({ price: 1 });
  const a = await request(app).post("/api/auth/register").send({
    name: "Addr A", email: "addr-a@example.com", phone: "01711111111", password: "secret123", updateConsent: true });
  tokenA = (await request(app).post("/api/auth/login").send({ email: "addr-a@example.com", password: "secret123" })).body.token;
  const b = await request(app).post("/api/auth/register").send({
    name: "Addr B", email: "addr-b@example.com", phone: "01722222222", password: "secret123", updateConsent: true });
  tokenB = (await request(app).post("/api/auth/login").send({ email: "addr-b@example.com", password: "secret123" })).body.token;
  expect(tokenA).toBeTruthy(); expect(tokenB).toBeTruthy();
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await mongo.stop(); });

const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

describe("King: saved delivery info multiple, update, default", () => {
  it("CRUD multiple + default + user-scoped", async () => {
    const r1 = await request(app).post("/api/addresses").set(auth(tokenA)).send(home);
    expect(r1.status).toBe(201);
    expect(r1.body.address.isDefault).toBe(true); // first = default
    expect(r1.body.address.email).toBe("rahim@example.com");
    const r2 = await request(app).post("/api/addresses").set(auth(tokenA)).send({ ...office, isDefault: true });
    expect(r2.status).toBe(201);
    expect(r2.body.addresses).toHaveLength(2);
    expect(r2.body.addresses.filter((x: any) => x.isDefault)).toHaveLength(1);
    expect(r2.body.addresses.find((x: any) => x.isDefault).label).toBe("অফিস");

    const list = await request(app).get("/api/addresses").set(auth(tokenA));
    expect(list.body.addresses).toHaveLength(2);
    const listB = await request(app).get("/api/addresses").set(auth(tokenB));
    expect(listB.body.addresses).toHaveLength(0); // B never sees A's info

    const homeId = r1.body.address._id;
    // B cannot edit/delete A's address
    expect((await request(app).patch(`/api/addresses/${homeId}`).set(auth(tokenB)).send({ area: "Hacked" })).status).toBe(404);
    expect((await request(app).delete(`/api/addresses/${homeId}`).set(auth(tokenB))).status).toBe(404);
    // unauth rejected
    expect((await request(app).get("/api/addresses")).status).toBe(401);

    // edit + make default
    const edit = await request(app).patch(`/api/addresses/${homeId}`).set(auth(tokenA))
      .send({ ...home, details: "House 99, Road 2, L Block", isDefault: true });
    expect(edit.status).toBe(200);
    expect(edit.body.address.details).toContain("House 99");
    expect(edit.body.addresses.filter((x: any) => x.isDefault)).toHaveLength(1);

    // invalid rejected
    expect((await request(app).post("/api/addresses").set(auth(tokenA)).send({ ...home, phone: "123", details: "Other house 3" })).status).toBe(400);
    expect((await request(app).post("/api/addresses").set(auth(tokenA)).send({ ...home, fullName: "", details: "Other house 4" })).status).toBe(400);

    // duplicate same info updates, no duplicate row
    const dup = await request(app).post("/api/addresses").set(auth(tokenA))
      .send({ ...home, details: "House 99, Road 2, L Block", instructions: "New note" });
    expect(dup.body.addresses).toHaveLength(2);
    expect(dup.body.address.instructions).toBe("New note");

    // delete default promotes another
    const del = await request(app).delete(`/api/addresses/${homeId}`).set(auth(tokenA));
    expect(del.status).toBe(200);
    expect(del.body.addresses).toHaveLength(1);
    expect(del.body.addresses[0].isDefault).toBe(true);
  });

  it("order time info saves; next order select + edit updates saved", async () => {
    const order1 = await request(app).post("/api/orders").set(auth(tokenB)).send({
      updateConsent: true, address: home, addressLabel: "বাসা", saveAddress: true, addressIsDefault: true,
      paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 1 }] });
    expect(order1.status).toBe(201);
    expect(order1.body.savedAddress.fullName).toBe(home.fullName);
    expect(order1.body.addresses).toHaveLength(1);
    const savedId = order1.body.savedAddress._id;

    // second order: select saved, edit name/details -> saved info updates, still 1
    const order2 = await request(app).post("/api/orders").set(auth(tokenB)).send({
      updateConsent: true, addressId: savedId, saveAddress: true,
      address: { ...home, fullName: "Addr Rahim Updated", details: "House 7, Road 2, L Block" },
      paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 1 }] });
    expect(order2.status).toBe(201);
    expect(order2.body.addresses).toHaveLength(1);
    expect(order2.body.savedAddress.fullName).toBe("Addr Rahim Updated");
    expect(order2.body.savedAddress.details).toContain("House 7");

    // new different info at order -> multiple (2)
    const order3 = await request(app).post("/api/orders").set(auth(tokenB)).send({
      updateConsent: true, address: office, addressLabel: "অফিস", saveAddress: true,
      paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 1 }] });
    expect(order3.status).toBe(201);
    expect(order3.body.addresses).toHaveLength(2);

    // saveAddress=false -> not saved
    const order4 = await request(app).post("/api/orders").set(auth(tokenB)).send({
      updateConsent: true, saveAddress: false,
      address: { ...office, details: "Temporary house 123" },
      paymentMethod: "COD", items: [{ productId: String(product._id), quantity: 1 }] });
    expect(order4.status).toBe(201);
    const list = await request(app).get("/api/addresses").set(auth(tokenB));
    expect(list.body.addresses).toHaveLength(2);
    // order snapshot immutable: editing saved info never rewrites past order
    const past: any = await Order.findOne({ orderNumber: order1.body.data.orderNumber });
    expect(past.address.fullName).toBe(home.fullName);
    expect(past.address.details).toBe(home.details);
    const dbUser: any = await User.findOne({ email: "addr-b@example.com" });
    expect(dbUser.addresses).toHaveLength(2);
  });

  it("client checkout/profile + guest local wired", () => {
    const checkout = readFileSync("../client/src/app/checkout/page.tsx", "utf8");
    expect(checkout).toMatch(/SavedAddressPicker/);
    expect(checkout).toMatch(/saveAddress/);
    expect(checkout).toMatch(/\/api\/addresses/);
    const profile = readFileSync("../client/src/app/profile/page.tsx", "utf8");
    // Separate-page profile (King): menu links to its own address page,
    // which renders AddressBookManager via ProfileSectionPage.
    expect(profile).toContain('"/profile/address"');
    const section = readFileSync("../client/src/components/ProfileSectionPage.tsx", "utf8");
    expect(section).toMatch(/AddressBookManager/);
    const addressPage = readFileSync("../client/src/app/profile/address/page.tsx", "utf8");
    expect(addressPage).toContain('section="address"');
    const comp = readFileSync("../client/src/components/SavedAddresses.tsx", "utf8");
    expect(comp).toMatch(/method: "PATCH"/); expect(comp).toMatch(/method: "DELETE"/);
    const guest = readFileSync("../guest/src/app/checkout/page.tsx", "utf8");
    expect(guest).toMatch(/firoza-guest-addresses/);
    // King: label chips only, no datalist overlay. Area selector
    // REMOVED (intentional): delivery charge auto-detected from the
    // written address text (Halishahar / L Block / other), no buttons.
    const guestPickers = readFileSync("../guest/src/components/SavedInfoPickers.tsx", "utf8");
    for (const src of [checkout, comp, guest, guestPickers]) {
      expect(src).not.toMatch(/<datalist/);
      expect(src).not.toMatch(/AreaChips/);
    }
    for (const src of [comp, guestPickers]) expect(src).toMatch(/LabelChips/);
    expect(checkout).toMatch(/<LabelChips/);
    expect(guest).toMatch(/<LabelChips/);
    for (const src of [checkout, guest]) {
      expect(src).toContain("no area buttons, charge auto from address");
      expect(src).toMatch(/isHalishaharL/);
      expect(src).toMatch(/areaCharge/);
      expect(src).toMatch(/Halishahar L Block/);
    }
  });
});
