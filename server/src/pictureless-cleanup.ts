import { Cart, Coupon, InventoryTx, Order, Product, Review, User } from "./models";

// King 2026-12-24: "Je sob product er pic nai she gula bad daw"
// Remove every product with no picture, safely:
// - no order/review/coupon history -> hard delete
// - linked to orders/reviews/coupons -> deactivate (hidden from
//   customer/guest/shop/search/category), order history preserved.
// Idempotent: runs at startup, pictureless active products only get
// processed once; already-hidden linked products stay hidden.
export async function removePicturelessProducts() {
  const pictureless: any[] = await Product.find({
    $or: [{ images: { $exists: false } }, { images: { $size: 0 } }, { images: [null] }, { images: [""] }],
  }).select("_id name isActive soldCount reviewCount").lean();
  let deleted = 0;
  let hidden = 0;
  const deletedNames: string[] = [];
  const hiddenNames: string[] = [];
  for (const p of pictureless) {
    const fresh: any = await Product.findById(p._id).select("images name isActive").lean();
    if (!fresh) continue;
    const imgs = (fresh.images || []).filter((i: any) => typeof i === "string" && i.trim());
    if (imgs.length) continue; // got a picture meanwhile
    const [orders, reviews, coupons] = await Promise.all([
      Order.countDocuments({ "items.product": p._id }),
      Review.countDocuments({ product: p._id }),
      Coupon.countDocuments({ products: p._id }),
    ]);
    if (orders || reviews || coupons) {
      // Unlink coupons so no visible coupon points at a removed product.
      const linkedCoupons: any[] = await Coupon.find({ products: p._id }).select("_id").lean();
      await Coupon.updateMany({ products: p._id }, { $pull: { products: p._id } });
      if (linkedCoupons.length) {
        await Coupon.updateMany(
          { _id: { $in: linkedCoupons.map((c) => c._id) }, products: { $size: 0 } },
          { isVisible: false });
      }
      if (fresh.isActive !== false) {
        await Product.findByIdAndUpdate(p._id, { isActive: false });
        hidden++;
        hiddenNames.push(`${fresh.name} (orders:${orders} reviews:${reviews} coupons:${coupons})`);
      }
      continue;
    }
    // No history: remove from carts/wishlists/inventory log, then delete.
    await Promise.all([
      Cart.updateMany({}, { $pull: { items: { product: p._id } } }),
      User.updateMany({}, { $pull: { wishlist: p._id } }),
      InventoryTx.deleteMany({ product: p._id }),
    ]);
    await Product.findByIdAndDelete(p._id);
    deleted++;
    deletedNames.push(fresh.name);
  }
  if (deleted || hidden) {
    console.log(`Pictureless cleanup: deleted ${deleted} [${deletedNames.join(", ")}], hidden ${hidden} [${hiddenNames.join(", ")}]`);
  }
  return { deleted, hidden, deletedNames, hiddenNames };
}
