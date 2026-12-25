import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createServer, parseProductDetails } from "../index.mjs";

process.env.JWT_SECRET = "test-secret-only";
process.env.GEMINI_API_KEY = "test-key-only";
process.env.ALLOWED_ORIGINS = "https://firoza-super-shop.vercel.app";

const token = (role, exp = Math.floor(Date.now() / 1000) + 3600) => {
  const h = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const p = Buffer.from(JSON.stringify({ sub: "u1", role, typ: "access", exp })).toString("base64url");
  const s = crypto.createHmac("sha256", process.env.JWT_SECRET).update(`${h}.${p}`).digest("base64url");
  return `${h}.${p}.${s}`;
};
const img = "data:image/png;base64,iVBORw0KGgo=";
let mode = "ok";
const fakeFetch = async (url, opts) => {
  const body = JSON.parse(opts.body);
  const isExtract = JSON.stringify(body).includes("Read this product packet");
  if (mode === "quota") return { ok: false, status: 429, text: async () => "{}", json: async () => ({}) };
  if (mode === "fail") return { ok: false, status: 500, text: async () => "{}", json: async () => ({}) };
  if (isExtract) return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({
    name: "Dabur Honey", brand: "Dabur", category: "Grocery Essentials", packageSize: "50gm",
    suggestedPrice: 80, priceEvidence: "MRP Tk 80", isImported: false,
    originEvidence: "Product of Bangladesh",
    confidence: { name: 0.95, brand: 0.95, category: 0.9, packageSize: 0.9, isImported: 0.9, suggestedPrice: 0.9 } }) }] } }] }) };
  return { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [
    { inlineData: { mimeType: "image/png", data: "aGVsbG8=" } }] } }] }) };
};

let server, base;
before(async () => {
  server = createServer({ fetchFn: fakeFetch });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const post = (tok, body = { dataUrl: img }) => fetch(`${base}/api/admin/product-image/enhance`, {
  method: "POST", headers: { "Content-Type": "application/json",
    ...(tok ? { Authorization: `Bearer ${tok}` } : {}) },
  body: JSON.stringify(body),
});

test("health 200, no secret values", async () => {
  const r = await fetch(`${base}/api/health`);
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.ok, true); assert.equal(j.geminiConfigured, true);
  assert.ok(!JSON.stringify(j).includes("test-key"));
});
test("unauth 401", async () => assert.equal((await post(null)).status, 401));
test("customer role 403", async () => assert.equal((await post(token("customer"))).status, 403));
test("expired token 401", async () =>
  assert.equal((await post(token("admin", Math.floor(Date.now() / 1000) - 10))).status, 401));
test("bad image 400", async () =>
  assert.equal((await post(token("admin"), { dataUrl: "nope" })).status, 400));
test("admin ok: white-bg dataUrl + details with gm + MRP", async () => {
  mode = "ok";
  const r = await post(token("operator"));
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.success, true);
  assert.ok(j.dataUrl.startsWith("data:image/png;base64,"));
  assert.equal(j.details.name, "Dabur Honey 50gm");
  assert.equal(j.details.suggestedPrice, 80);
});
test("gemini quota 429 honest, fallback original, no fake image", async () => {
  mode = "quota";
  const r = await post(token("admin"));
  assert.equal(r.status, 429);
  const j = await r.json();
  assert.equal(j.fallback, "original"); assert.equal(j.dataUrl, undefined);
  mode = "ok";
});
test("gemini fail 502 honest", async () => {
  mode = "fail";
  const r = await post(token("admin"));
  assert.equal(r.status, 502);
  assert.equal((await r.json()).dataUrl, undefined);
  mode = "ok";
});
test("parseProductDetails drops foreign-currency price", () => {
  const d = parseProductDetails(JSON.stringify({ name: "X 10gm", suggestedPrice: 99,
    priceEvidence: "MRP ₹99", confidence: {} }));
  assert.equal(d.suggestedPrice, null);
});
test("unknown route 404", async () =>
  assert.equal((await fetch(`${base}/api/orders`)).status, 404));
