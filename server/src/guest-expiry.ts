// Fake guest orders must not reserve stock forever (audit 2026-12-24).
// A guest (no account) Pending order that is still unpaid after 6 hours
// is auto-cancelled, reserved stock and coupon claim released exactly
// once. Registered customers, paid/due orders and accepted orders are
// never touched.
import { Order, Product, Coupon, InventoryTx, Notification } from "./models";

export const GUEST_ORDER_EXPIRY_MS = 6 * 60 * 60 * 1000;

export async function expireStaleGuestOrders(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - GUEST_ORDER_EXPIRY_MS);
  const stale: any[] = await Order.find({
    user: null, status: "Pending",
    paymentStatus: { $in: ["Unpaid", "Pending", "Failed"] },
    paidAmount: { $not: { $gt: 0 } },
    createdAt: { $lte: cutoff },
  }).limit(100);
  let expired = 0;
  for (const o of stale) {
    // Atomic claim: staff accepting at the same moment wins, we skip.
    const claimed: any = await Order.findOneAndUpdate(
      { _id: o._id, status: "Pending", user: null },
      { $set: { status: "Cancelled",
          cancellation: { byRole: "system", byName: "Auto-expire (guest unpaid 6h)",
            reason: "Guest order unpaid for 6 hours — stock released", previousStatus: "Pending", at: now } },
        $push: { statusHistory: { status: "Cancelled", note: "Auto-expired: guest unpaid 6h" } } },
      { new: true });
    if (!claimed) continue;
    expired++;
    if (claimed.stockReserved) {
      const rel = await Order.updateOne(
        { _id: claimed._id, stockReserved: true }, { $set: { stockReserved: false } });
      if (rel.modifiedCount) {
        for (const i of claimed.items || []) {
          if (!i.product) continue;
          await Product.findByIdAndUpdate(i.product, { $inc: { reservedStock: -i.quantity } });
          await InventoryTx.create({ product: i.product, type: "Release",
            quantity: i.quantity, orderNumber: claimed.orderNumber }).catch(() => {});
        }
      }
    }
    if (claimed.couponCode && !claimed.couponReleased) {
      const rel = await Order.updateOne(
        { _id: claimed._id, couponReleased: { $ne: true } }, { $set: { couponReleased: true } });
      if (rel.modifiedCount)
        await Coupon.updateOne({ code: claimed.couponCode, usedCount: { $gt: 0 } },
          { $inc: { usedCount: -1 },
            $pull: { ...(claimed.guestPhone ? { usedByPhones: claimed.guestPhone } : {}) } })
          .catch(() => {});
    }
    await Notification.create({
      audience: "admin", recipientRoles: ["admin", "manager", "operator"],
      type: "order-auto-expired", category: "orders",
      title: "⏰ Guest order auto-cancelled / গেস্ট অর্ডার বাতিল",
      message: `${claimed.orderNumber} • unpaid guest order expired after 6 hours, stock released`,
      link: "/orders?search=" + encodeURIComponent(claimed.orderNumber),
      order: claimed._id, orderNumber: claimed.orderNumber,
      dedupeKey: `guest-expire:${claimed._id}`,
    }).catch(() => {});
  }
  return expired;
}

export function startGuestExpiryScheduler() {
  const tick = () => { expireStaleGuestOrders().catch(e => console.error("Guest expiry:", e?.message)); };
  tick();
  setInterval(tick, 15 * 60_000).unref?.();
}
