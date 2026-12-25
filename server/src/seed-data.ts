import bcrypt from "bcryptjs";
import { User, Category, Brand, Product, Coupon, slugify } from "./models";

export const CATEGORIES = [
  "Chocolate & Confectionery", "Biscuits & Cookies", "Imported Snacks", "Chips & Crisps",
  "Beverages", "Instant & Ready Food", "Grocery Essentials", "Breakfast Products",
  "Dairy Products", "Cosmetics & Beauty", "Skin Care", "Hair Care",
  "Perfumes & Fragrances", "Personal Care", "Hygiene Products", "Baby Care",
  "Health & Wellness", "Home & Cleaning", "Kitchen Products", "Home Appliances",
  "Stationery & Office", "Gifts & Lifestyle", "Imported Products", "All Brands",
];
const ICONS = ["🍫","🍪","🍿","🥔","🥤","🍜","🛒","🥣","🧀","💄","🧴","💇","🌸","🧼","🪥","👶","💊","🧹","🍳","🔌","✏️","🎁","🌍","🏷️"];
const BRANDS = ["Ferrero", "Lindt", "KitKat", "Cadbury", "Nestlé", "L'Oréal", "CeraVe", "Maybelline", "Nivea", "Pran", "Square", "Unilever"];

// name, categoryIdx, brand, price, discountPrice, stock, unit/package, imported, flash, best
const PRODUCTS: any[] = [
  ["Ferrero Rocher 16 Pcs", 0, "Ferrero", 1790, 1250, 40, "box", true, true, true],
  ["Lindt Lindor Milk Chocolate 200g", 0, "Lindt", 1190, 890, 35, "200g", true, true, true],
  ["KitKat Chunky Chocolate Bar", 0, "KitKat", 490, 320, 120, "40g", true, true, false],
  ["Cadbury Dairy Milk Silk", 0, "Cadbury", 650, 520, 80, "150g", true, false, true],
  ["Oreo Cookies Family Pack", 1, "Nestlé", 450, 380, 90, "300g", true, false, true],
  ["Pran Butter Cookies", 1, "Pran", 180, 150, 150, "250g", false, false, false],
  ["Imported Potato Chips Sea Salt", 3, "Pran", 350, 290, 70, "150g", true, true, false],
  ["Coca-Cola Can 330ml (6 Pack)", 4, "Nestlé", 420, 360, 100, "6x330ml", false, false, true],
  ["Nescafé Gold Instant Coffee", 7, "Nestlé", 1450, 1190, 45, "200g", true, true, true],
  ["Nido Full Cream Milk Powder", 8, "Nestlé", 1600, 1120, 60, "900g", false, false, true],
  ["Basmati Rice Premium", 6, "Pran", 850, 685, 80, "5kg", false, false, true],
  ["Olive Oil Extra Virgin", 6, "Nestlé", 1150, 780, 30, "500ml", true, false, false],
  ["L'Oréal Revitalift Serum", 10, "L'Oréal", 2400, 1450, 25, "30ml", true, true, true],
  ["CeraVe Hydrating Cleanser", 10, "CeraVe", 1850, 1490, 40, "236ml", true, false, true],
  ["Maybelline Lash Sensational Mascara", 9, "Maybelline", 1440, 1150, 35, "9.5ml", true, true, false],
  ["Nivea Soft Moisturizing Cream", 10, "Nivea", 465, 420, 90, "200ml", false, false, true],
  ["L'Oréal Elvive Shampoo", 11, "L'Oréal", 950, 790, 55, "400ml", true, false, false],
  ["Luxury Perfume Eau de Parfum", 12, "L'Oréal", 3500, 2790, 15, "100ml", true, true, false],
  ["Huggies Dry Pants Large", 15, "Unilever", 1150, 899, 65, "22pcs", false, false, true],
  ["Dettol Antiseptic Liquid", 16, "Square", 320, 275, 110, "250ml", false, false, false],
  ["Vim Dishwash Liquid", 17, "Unilever", 240, 199, 130, "500ml", false, false, false],
  ["Non-Stick Frying Pan", 18, "Square", 1650, 1290, 20, "28cm", false, false, false],
  ["Electric Kettle 1.8L", 19, "Square", 2450, 1890, 18, "1.8L", false, true, false],
  ["Premium Notebook A5 (3 Pack)", 20, "Square", 380, 299, 75, "3pcs", false, false, false],
  ["Gift Hamper Chocolate & Perfume", 21, "Ferrero", 4200, 3490, 12, "box", true, true, false],
  ["Instant Noodles Spicy (12 Pack)", 5, "Pran", 480, 399, 95, "12pcs", false, false, true],
];

export async function seedAll() {
  if ((process.env.NODE_ENV === "production" || process.env.RENDER) && process.env.ALLOW_SEED !== "true")
    throw new Error("Seeding is disabled in production (set ALLOW_SEED=true only for a deliberate first seed)");
  const cats: any[] = [];
  for (let i = 0; i < CATEGORIES.length; i++) {
    cats.push(await Category.findOneAndUpdate(
      { slug: slugify(CATEGORIES[i]) },
      { $setOnInsert: { name: CATEGORIES[i], slug: slugify(CATEGORIES[i]), icon: ICONS[i], sortOrder: i, isActive: true } },
      { upsert: true, new: true }));
  }
  const brandMap: Record<string, any> = {};
  for (const b of BRANDS)
    brandMap[b] = await Brand.findOneAndUpdate({ slug: slugify(b) }, { $setOnInsert: { name: b, slug: slugify(b), isActive: true } }, { upsert: true, new: true });

  for (const [name, ci, brand, price, discountPrice, stock, pkg, imported, flash, best] of PRODUCTS) {
    await Product.findOneAndUpdate(
      { slug: slugify(name) },
      { $set: {
        name, slug: slugify(name), sku: "FSS-" + slugify(name).slice(0, 18).toUpperCase(),
        description: `${name} — 100% original product from Firoza Super Shop. Quality guaranteed, fast delivery across Bangladesh.`,
        category: cats[ci]._id, brand: brandMap[brand]._id,
        images: [], unit: "pcs", packageSize: pkg,
        purchasePrice: Math.round(price * 0.7), price, discountPrice,
        physicalStock: stock, reservedStock: 0,
        isImported: imported, isFlashSale: flash, isBestSeller: best, isActive: true,
        // King: rating comes only from real reviews — seed sets 0 on
        // insert and never overwrites a live rating on reseed.
      }, $setOnInsert: { rating: 0, reviewCount: 0 } },
      { upsert: true, new: true });
  }
  await Coupon.findOneAndUpdate({ code: "FIROZA200" },
    { code: "FIROZA200", discountType: "fixed", discountValue: 200, minOrder: 1500, isActive: true, isVisible: false }, { upsert: true });
  for (const c of [
    { code: "WELCOME10", discountType: "percent", discountValue: 10, minOrder: 0, isActive: true, isVisible: false, isSpecial: true },
    { code: "FIROZA10", discountType: "percent", discountValue: 10, minOrder: 0, isActive: true, isVisible: false },
    { code: "FIROZASTR", discountType: "percent", discountValue: 20, minOrder: 0, isActive: true, isVisible: false, isSpecial: true },
    { code: "FIROZA5", discountType: "percent", discountValue: 5, minOrder: 0, isActive: true, isVisible: false },
  ]) await Coupon.findOneAndUpdate({ code: c.code }, c, { upsert: true });

  if (!(await User.findOne({ email: "admin@firoza.shop" }))) {
    // Never create a production admin with the well-known dev password.
    if ((process.env.NODE_ENV === "production" || process.env.RENDER) && !process.env.SEED_ADMIN_PASSWORD)
      throw new Error("SEED_ADMIN_PASSWORD is required to seed the admin in production");
    await User.create({ name: "Firoza Admin", email: "admin@firoza.shop", phone: "01700000000", passwordHash: await bcrypt.hash(process.env.SEED_ADMIN_PASSWORD || "Admin123", 10), role: "admin", emailVerified: true, phoneVerified: true });
  }
  if (!(await User.findOne({ email: "customer@firoza.shop" })))
    await User.create({ name: "Demo Customer", email: "customer@firoza.shop", phone: "01800000000", passwordHash: await bcrypt.hash(process.env.SEED_CUSTOMER_PASSWORD || "Customer123", 10), role: "customer", emailVerified: true });
  return { categories: cats.length, brands: BRANDS.length, products: PRODUCTS.length };
}
