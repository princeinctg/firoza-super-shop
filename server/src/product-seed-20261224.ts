import crypto from "crypto";
import { Brand, Category, Product, StoredImage, slugify } from "./models";

// King 2026-12-24: products with white-bg pics (80 items; last 58 are
// the PENDING-PRODUCTS.md queue). Idempotent + non-destructive: an
// existing product (same name) is SKIPPED entirely, so admin price /
// discount / pic / active edits and stock are never reverted on a
// server restart. Only missing products are created (stock 10).
// Pics go to MongoDB /api/images/. Images recompressed 2026-12-24
// (max 1600px WebP q82) to shrink seed/build; product data unchanged.
import { ITEMS_1 } from "./product-seed-20261224-part1";
import { ITEMS_2 } from "./product-seed-20261224-part2";
import { ITEMS_3 } from "./product-seed-20261224-part3";
import { ITEMS_4 } from "./product-seed-20261224-part4";
import { ITEMS_5 } from "./product-seed-20261224-part5";
import { ITEMS_6 } from "./product-seed-20261224-part6";
import { ITEMS_7 } from "./product-seed-20261224-part7";
import { ITEMS_8 } from "./product-seed-20261224-part8";
const ITEMS: any[] = [...ITEMS_1, ...ITEMS_2, ...ITEMS_3, ...ITEMS_4, ...ITEMS_5, ...ITEMS_6, ...ITEMS_7, ...ITEMS_8];

async function storeImage(data: Buffer): Promise<string> {
  const sha256 = crypto.createHash("sha256").update(data).digest("hex");
  let doc: any = await StoredImage.findOne({ sha256 }).select("_id").lean();
  if (!doc) {
    try { doc = await StoredImage.create({ data, contentType: "image/webp", size: data.length, sha256 }); }
    catch { doc = await StoredImage.findOne({ sha256 }).select("_id").lean(); }
  }
  if (!doc) throw new Error("image store failed");
  const configured = (process.env.PUBLIC_API_URL || "").replace(/\/$/, "");
  const base = (/onrender\.com/i.test(configured) ? "" : configured)
    || (process.env.NODE_ENV === "production" ? "https://firoza-api-backup.vercel.app" : "http://localhost:4000");
  return `${base}/api/images/${doc._id}`;
}

const CATEGORY_NAMES: Record<string, string> = {
  "chocolate-confectionery": "Chocolate & Confectionery",
  "beverages": "Beverages",
  "baby-care": "Baby Care",
  "perfumes-fragrances": "Perfumes & Fragrances",
  "grocery-pantry": "Grocery & Pantry",
  "imported-snacks": "Imported Snacks",
  "household": "Household",
  "noodles-ramen": "Noodles & Ramen",
  "biscuits-cookies": "Biscuits & Cookies",
  "bakery-cake": "Bakery & Cake",
  "snacks": "Snacks",
  "spices": "Spices",
};

export async function seedKingCadburySilk20261224() {
  let created = 0, skipped = 0, failed = 0;
  for (const item of ITEMS) {
    try {
      // Existing = admin-owned now; never clobber edits on restart.
      if (await Product.exists({ name: item.name })) { skipped++; continue; }
      const slug = (item as any).categorySlug || "chocolate-confectionery";
      // Find-or-create the REAL category — never silently file a
      // baby/beverage product under Chocolate if the slug is missing.
      const category: any = await Category.findOneAndUpdate(
        { slug },
        { $setOnInsert: { name: CATEGORY_NAMES[slug] || slug, slug, isActive: true } },
        { upsert: true, new: true });
      const brand: any = item.brandName ? await Brand.findOneAndUpdate(
        { slug: slugify(item.brandName) },
        { $setOnInsert: { name: item.brandName, slug: slugify(item.brandName), isActive: true } },
        { upsert: true, new: true }) : null;
      const image = await storeImage(Buffer.from(item.imageBase64, "base64"));
      const images = [image];
      for (const extra of ((item as any).extraImagesBase64 || [])) {
        images.push(await storeImage(Buffer.from(extra, "base64")));
      }
      const discount = (item as any).discountPrice;
      await Product.create({
        name: item.name,
        slug: slugify(item.name) + "-" + crypto.randomBytes(3).toString("hex"),
        description: item.description,
        category: category._id,
        brand: brand?._id,
        images,
        unit: "pcs",
        packageSize: item.packageSize,
        price: item.price,
        discountPrice: discount && discount < item.price ? discount : undefined,
        physicalStock: item.stock,
        tags: item.tags,
        isImported: (item as any).isImported !== false,
        isActive: true,
      });
      created++;
      console.log(`King product seed: created ${item.name}`);
    } catch (e: any) {
      failed++; // one bad item must not block the rest of the queue
      console.error(`King product seed: FAILED ${item.name}:`, e?.message || e);
    }
  }
  console.log(`King product seed: created=${created} skipped(existing)=${skipped} failed=${failed}`);
  return { created, skipped, failed };
}
