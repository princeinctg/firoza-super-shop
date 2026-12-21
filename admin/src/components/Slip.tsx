"use client";
import { taka } from "@/lib/api";
import { PaymentLogo } from "@/components/PaymentLogo";

// Printable customer slip / invoice. Shows PAID or DUE clearly.
export function SlipModal({ order, onClose }: { order: any; onClose: () => void }) {
  if (!order) return null;
  const paid = order.paidAmount ?? (order.paymentStatus === "Paid" ? order.total : 0);
  const due = order.dueAmount ?? Math.max(0, order.total - paid);
  const isPaid = order.paymentStatus === "Paid";
  const isDue = order.paymentStatus === "Due" || due > 0;
  return (
    <div className="fixed inset-0 z-[80] bg-black/50 flex items-start sm:items-center justify-center p-3 overflow-y-auto print:bg-white print:p-0">
      <div className="bg-white text-slate-800 rounded-3xl w-full max-w-md min-w-0 p-4 sm:p-6 my-6 print:shadow-none print:my-0" id="firoza-slip">
        <div className="text-center border-b border-dashed pb-4">
          <p className="text-2xl font-black grad-text">FIROZA SUPER SHOP</p>
          <p className="text-xs text-slate-500">মালিক: Zakaria Islam Farhan • কাস্টমার স্লিপ / Customer Slip</p>
          <span className={`inline-block mt-3 px-5 py-1.5 rounded-full font-black text-white ${isPaid ? "bg-green-600" : "bg-red-600"}`}>
            {isPaid ? "✅ পরিশোধিত / PAID" : isDue ? "🔴 বাকি / DUE" : order.paymentStatus}
          </span>
        </div>
        <div className="text-sm py-3 space-y-1 border-b border-dashed">
          <p className="flex justify-between gap-3"><span>অর্ডার নম্বর</span><b className="min-w-0 break-all text-right">{order.orderNumber}</b></p>
          <p className="flex justify-between gap-3"><span>তারিখ</span><b>{order.createdAt ? new Date(order.createdAt).toLocaleString() : ""}</b></p>
          <p className="flex justify-between gap-3"><span>কাস্টমার</span><b>{order.guestName || order.address?.fullName || order.user?.name || ""}</b></p>
          <p className="flex justify-between gap-3"><span>মোবাইল</span><b>{order.guestPhone || order.address?.phone || order.user?.phone || ""}</b></p>
          <p className="flex justify-between items-center"><span>পেমেন্ট মাধ্যম</span><span className="inline-flex items-center gap-2"><PaymentLogo method={order.paymentMethod} height={28} /><b>{order.paymentMethod} • {order.paymentStatus}</b></span></p>
        </div>
        <div className="py-3 space-y-1.5 text-sm border-b border-dashed">
          {(order.items || []).map((x: any, i: number) => (
            <p key={i} className="flex justify-between gap-2">
              <span className="min-w-0 break-words">{x.name} <span className="text-slate-400">×{x.quantity}</span></span>
              <b className="shrink-0">{taka((x.price || 0) * x.quantity)}</b>
            </p>
          ))}
        </div>
        <div className="py-3 space-y-1 text-sm">
          <p className="flex justify-between gap-3"><span>সাবটোটাল</span><b className="shrink-0 whitespace-nowrap">{taka(order.subtotal)}</b></p>
          {order.discount > 0 && <p className="flex justify-between text-green-600"><span>কুপন ছাড়{order.couponCode ? ` (${order.couponCode})` : ""}</span><b className="shrink-0 whitespace-nowrap">-{taka(order.discount)}</b></p>}
          {order.discount > 0 && order.couponEligibleSubtotal !== undefined && <p className="text-xs text-slate-400">কুপন শুধু ছাড়বিহীন পণ্য {taka(order.couponEligibleSubtotal)}-এর উপর প্রযোজ্য</p>}
          <p className="flex justify-between gap-3"><span>ডেলিভারি</span><b className="shrink-0 whitespace-nowrap">{order.deliveryCharge === 0 ? "ফ্রি" : taka(order.deliveryCharge)}</b></p>
          <p className="flex justify-between text-lg border-t pt-2"><span>মোট খরচ</span><b className="text-purple-700 shrink-0 whitespace-nowrap">{taka(order.total)}</b></p>
          <p className="flex justify-between gap-3 text-green-700 font-bold"><span>পরিশোধিত (Paid)</span><b className="shrink-0 whitespace-nowrap">{taka(paid)}</b></p>
          <p className="flex justify-between gap-3 text-red-600 font-black text-lg"><span>বাকি (Due)</span><b className="shrink-0 whitespace-nowrap">{taka(due)}</b></p>
        </div>
        <p className="text-center text-xs text-slate-400 pt-2">ধন্যবাদ! আবার আসবেন 🛒</p>
        <div className="flex gap-2 mt-4 print:hidden">
          <button onClick={() => window.print()} className="grad text-white font-black flex-1 py-2.5 rounded-full">🖨️ প্রিন্ট / ডাউনলোড (PDF)</button>
          <button onClick={onClose} className="border font-bold px-5 py-2.5 rounded-full">বন্ধ</button>
        </div>
      </div>
      <style>{`@media print { body * { visibility: hidden; } #firoza-slip, #firoza-slip * { visibility: visible; } #firoza-slip { position: absolute; left: 0; top: 0; width: 100%; } }`}</style>
    </div>
  );
}

export function CostSummary({ summary }: { summary: any }) {
  if (!summary) return null;
  const cards = [
    ["মোট খরচ", taka(summary.totalCost), "text-purple-700"],
    ["পরিশোধিত (Paid)", taka(summary.paidAmount), "text-green-700"],
    ["বাকি (Due)", taka(summary.dueAmount), "text-red-600"],
    ["অপরিশোধিত (Unpaid)", taka(summary.unpaidAmount), "text-amber-600"],
  ];
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
      {cards.map(([label, val, cls]) => (
        <div key={label} className="bg-white rounded-3xl shadow-sm p-4">
          <p className="text-xs text-slate-500 font-bold">{label}</p>
          <p className={`text-xl sm:text-2xl font-black mt-1 ${cls}`}>{val}</p>
        </div>
      ))}
      <p className="col-span-2 lg:col-span-4 text-xs text-slate-500">
        মোট অর্ডার {summary.totalOrders} • Paid {summary.paidOrders} • Due {summary.dueOrders} • Unpaid {summary.unpaidOrders}
      </p>
    </div>
  );
}
