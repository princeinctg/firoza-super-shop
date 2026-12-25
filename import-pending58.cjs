// King 2026-12-24: import pending 58 products via live Admin API.
// Run ONLY in a trusted terminal with an Admin/Operator session token:
//   FIROZA_ADMIN_TOKEN=... node import-pending58.cjs --apply
// Token is read from env, never printed. Without --apply: dry run only.
// Idempotent: products already live (same name) are skipped, nothing deleted,
// existing stock/price never touched.
const fs = require("fs");
const path = require("path");
const API = "https://firoza-super-shop-server.onrender.com";
const apply = process.argv.includes("--apply");
const token = process.env.FIROZA_ADMIN_TOKEN || "";

function loadItems() {
  let items = [];
  for (let i = 1; i <= 8; i++) {
    let src = fs.readFileSync(path.join(__dirname, "server/src", `product-seed-20261224-part${i}.ts`), "utf8");
    src = src.replace(/export const ITEMS_\d+: any\[\] =/, "module.exports =");
    const tmp = path.join(require("os").tmpdir(), `firoza-seed-part${i}.cjs`);
    fs.writeFileSync(tmp, src);
    items = items.concat(require(tmp));
  }
  return items;
}
async function jget(p) { const r = await fetch(API + p); if (!r.ok) throw new Error(p + " HTTP " + r.status); return r.json(); }
// Public /api/products caps limit at 60 — page through ALL live products,
// else a rerun after import "finds" 30+ missing and duplicates them.
async function allLiveProducts() {
  const out = [];
  for (let page = 1; page <= 50; page++) {
    const d = await jget(`/api/products?limit=60&page=${page}`);
    out.push(...(d.data || []));
    if (!d.pagination?.hasMore) break;
  }
  return out;
}
const CATEGORY_NAMES = {
  "chocolate-confectionery": "Chocolate & Confectionery", "beverages": "Beverages",
  "baby-care": "Baby Care", "perfumes-fragrances": "Perfumes & Fragrances",
  "grocery-pantry": "Grocery & Pantry", "imported-snacks": "Imported Snacks",
  "household": "Household", "noodles-ramen": "Noodles & Ramen",
  "biscuits-cookies": "Biscuits & Cookies", "bakery-cake": "Bakery & Cake",
  "snacks": "Snacks", "spices": "Spices",
};
async function jpost(p, body) {
  const r = await fetch(API + p, { method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
    body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(p + " HTTP " + r.status + " " + (d.message || ""));
  return d;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const items = loadItems();
  const liveData = await allLiveProducts();
  const liveNames = new Set(liveData.map((p) => p.name));
  const missing = items.filter((it) => !liveNames.has(it.name));
  console.log(`live=${liveData.length} seed=${items.length} missing=${missing.length}`);
  if (!apply) { missing.forEach((m) => console.log("PENDING:", m.name, m.price)); console.log("DRY RUN"); return; }
  if (!token) { console.error("FIROZA_ADMIN_TOKEN env nai - Admin login session token lagbe (chat e pathabe na)"); process.exit(1); }
  const cats = await jget("/api/categories");
  const catBySlug = new Map(cats.data.map((c) => [c.slug, c._id]));
  // Create only the missing categories the pending products need
  // (existing categories are never touched/reactivated).
  for (const slug of [...new Set(missing.map((m) => m.categorySlug || "chocolate-confectionery"))]) {
    if (catBySlug.has(slug)) continue;
    const created = await jpost("/api/admin/categories", { name: CATEGORY_NAMES[slug] || slug, slug, isActive: true });
    catBySlug.set(slug, created.data?._id || created.data?.id);
    console.log("CATEGORY CREATED:", slug);
  }
  let created = 0, failed = 0;
  for (const item of missing) {
    try {
      const catSlug = item.categorySlug || "chocolate-confectionery";
      const category = catBySlug.get(catSlug);
      if (!category) throw new Error("category slug live-e nai: " + catSlug + " (age Admin theke category banate hobe)");
      const images = [];
      for (const b64 of [item.imageBase64, ...(item.extraImagesBase64 || [])]) {
        const up = await jpost("/api/admin/upload/image", { dataUrl: "data:image/webp;base64," + b64 });
        images.push(up.data?.url || up.url || up.data);
        await sleep(2100); // upload rate limit 30/min
      }
      const body = { name: item.name, description: item.description, category,
        brand: item.brandName || undefined, images, unit: "pcs",
        packageSize: item.packageSize, price: item.price,
        discountPrice: item.discountPrice && item.discountPrice < item.price ? item.discountPrice : undefined,
        physicalStock: item.stock, tags: item.tags,
        isImported: item.isImported !== false, isActive: true };
      const p = await jpost("/api/admin/products", body);
      created++; console.log("CREATED:", item.name, p.data?.slug || "");
    } catch (e) { failed++; console.log("FAILED:", item.name, "-", e.message); }
  }
  const after = await allLiveProducts();
  console.log(`created=${created} failed=${failed} live-after=${after.length}`);
})().catch((e) => { console.error("ERROR:", e.message); process.exit(1); });
