"use client";
import { useEffect, useRef, useState } from "react";
import { taka, isOperator, fmtDate, fmtDateTime } from "@/lib/api";
import { PaymentLogo } from "@/components/PaymentLogo";
import { CopyNumber } from "@/components/CopyNumber";
import { useLang, type TKey } from "@/lib/i18n";
// Printable customer slip / invoice — design by King (2026-12-21):
// gradient header, greeting box, info-card grid, bordered item table,
// soft totals box, pill buttons. Fully responsive (1 column on mobile).
export function SlipModal({ order, onClose }: { order: any; onClose: () => void }) {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  // King: one tap = one slip download. Lock the button while the print /
  // save-as-PDF sheet opens so double/triple taps cannot queue copies.
  const [downloading, setDownloading] = useState(false);
  const lastDownloadAt = useRef(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const open = !!order;
  // Focus trap: keep Tab inside the slip, Escape closes from anywhere,
  // and focus returns to the button that opened it on close.
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const node = dialogRef.current;
    node?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { closeRef.current(); return; }
      if (e.key !== "Tab" || !node) return;
      const focusables = Array.from(node.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )).filter(el => el.offsetParent !== null);
      if (!focusables.length) { e.preventDefault(); node.focus(); return; }
      const first = focusables[0], last = focusables[focusables.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === node)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey, true);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = prevOverflow;
      prev?.focus?.();
    };
  }, [open]);
  const downloadSlip = () => {
    const now = Date.now();
    if (downloading || now - lastDownloadAt.current < 2500) return;
    lastDownloadAt.current = now;
    setDownloading(true);
    window.print();
    setTimeout(() => setDownloading(false), 2500);
  };
  if (!order) return null;
  const statusLabel = (s: string) => (["Pending","Confirmed","Processing","Packed","Shipped","Delivered","Cancelled","ReturnRequested","Returned","Refunded"].includes(s) ? t(`status.${s}`as TKey) : s);
  const payLabel = (s: string) => (["Paid","Due","Unpaid","Pending","Failed","Refunded"].includes(s) ? t(`pay.${s}`as TKey) : s);
  const paid = order.paidAmount ?? (order.paymentStatus === "Paid" ? order.total : 0);
  const due = order.dueAmount ?? Math.max(0, order.total - paid);
  const isPaid = order.paymentStatus === "Paid";
  const name = order.guestName || order.address?.fullName || order.user?.name || "";
  const phone = order.guestPhone || order.address?.phone || order.user?.phone || "";
  const address = [order.address?.details || order.address?.address, order.address?.house, order.address?.road, order.address?.flat, order.address?.area, order.address?.upazila, order.address?.district, order.address?.division, order.address?.postalCode].filter(Boolean).join(", ");
  const info: [string, React.ReactNode][] = [
    [L("কাস্টমার", "Customer"), name],
    [L("মোবাইল", "Mobile"), (<span key="ph" className="inline-flex flex-wrap items-center gap-2"><span>{phone}</span><span className="print:hidden"><CopyNumber phone={phone} compact /></span></span>)],
    [L("অর্ডার নম্বর", "Order ID"), order.orderNumber],
    [L("তারিখ", "Date"), order.createdAt ? fmtDateTime(order.createdAt) : ""],
    ...(address ? [[L("ঠিকানা", "Address"), address] as [string, React.ReactNode]] : []),
    [L("অবস্থা", "Status"), (
      <span key="s">{statusLabel(order.status)}<br />
        <span className={`inline-block mt-1 px-3 py-1 rounded-full text-xs font-bold ${isPaid ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"}`}>
          {isPaid ? L("পরিশোধিত", "PAID") : `${L("বাকি", "Unpaid")} ${taka(due)}`}
        </span>
      </span>
    )],
    [L("পেমেন্ট", "Payment"), (<span key="p" className="inline-flex items-center gap-2"><PaymentLogo method={order.paymentMethod} height={28} /><span>{order.paymentMethod} • {payLabel(order.paymentStatus)}</span></span>)],
  ];
  return (
    <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={L("অর্ডার স্লিপ", "Order slip")}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      tabIndex={-1}
      className="fixed inset-0 z-[80] flex items-start sm:items-center justify-center overflow-y-auto p-3 sm:p-4 print:bg-white print:p-0"
      style={{ background: "linear-gradient(135deg, rgba(243,232,255,.96) 0%, rgba(252,231,243,.96) 100%)" }}>
      <div id="firoza-slip" className="my-4 w-full max-w-[680px] min-w-0 overflow-hidden rounded-[18px] border border-pink-600/10 bg-white text-[#1E1B4B] shadow-[0_12px_32px_rgba(109,40,217,0.14)] print:my-0 print:shadow-none">
        {/* Header */}
        <div className="px-5 py-6 text-center text-white print:[print-color-adjust:exact]"
          style={{ background: "linear-gradient(135deg, #6D28D9 0%, #9333EA 50%, #DB2777 100%)" }}>
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-wide">FIROZA SUPER SHOP</h2>
          <p className="mt-1 text-[13px] opacity-95">{L("অর্ডার স্লিপ", "Order Slip")}</p>
          <p className="text-xs opacity-80">{L("মালিক", "Owner")}: Zakaria Islam Farhan</p>
        </div>
        <div className="p-4 sm:p-5">
          {/* Greeting */}
          <div className="mb-4 rounded-lg border-l-4 border-pink-600 bg-[#F8F5FF] px-3.5 py-3 text-sm leading-relaxed">
            {L("আসসালামু আলাইকুম", "Assalamu Alaikum")} <strong>{name}</strong>,<br />
            {L("আপনার অর্ডারটি পেয়েছি। নিচে আপনার স্লিপ দেওয়া হলো।", "We have received your order. Your slip is below.")}
          </div>
          {/* Info grid */}
          <div className="mb-5 grid grid-cols-1 gap-3 min-[520px]:grid-cols-2">
            {info.map(([label, value]) => (
              <div key={label} className="rounded-[10px] border border-[#E2E8F0] bg-[#FAFAFA] px-3 py-2.5">
                <div className="mb-1 text-[11px] font-semibold uppercase text-[#64748B]">{label}</div>
                <div className="break-words text-[13px] font-bold">{value}</div>
              </div>
            ))}
          </div>
          {/* Items */}
          <div className="mb-4 overflow-x-auto rounded-xl border border-[#E2E8F0]">
            <table className="w-full min-w-[320px] border-collapse text-[13px]">
              <thead className="bg-[#F8F5FF]">
                <tr>
                  <th scope="col" className="px-3 py-2.5 text-left text-xs font-bold text-[#6D28D9]">{L("পণ্য", "Item")}</th>
                  <th scope="col" className="px-3 py-2.5 text-right text-xs font-bold text-[#6D28D9]">{L("পরিমাণ", "Quantity")}</th>
                  <th scope="col" className="px-3 py-2.5 text-right text-xs font-bold text-[#6D28D9]">{L("একক দাম", "Unit Price")}</th>
                  <th scope="col" className="px-3 py-2.5 text-right text-xs font-bold text-[#6D28D9]">{L("মূল্য", "Amount")}</th>
                </tr>
              </thead>
              <tbody>
                {(order.items || []).map((x: any, i: number) => (
                  <tr key={i} className="border-b border-[#E2E8F0] last:border-0">
                    <td className="break-words px-3 py-2.5">{x.name}{x.packageSize ? <span className="text-slate-400"> ({x.packageSize})</span> : ""}</td>
                    <td className="px-3 py-2.5 text-right">{x.quantity}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">{taka(x.price)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right font-bold">{taka((x.price || 0) * x.quantity)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Totals */}
          <div className="rounded-xl border border-violet-700/15 bg-[#F8F5FF] px-4 py-3.5 text-[13px]">
            <p className="mb-1.5 flex justify-between gap-3 text-[#64748B]"><span>{L("উপমোট", "Subtotal")}</span><b className="whitespace-nowrap text-[#1E1B4B]">{taka(order.subtotal)}</b></p>
            {order.discount > 0 && <p className="mb-1.5 flex justify-between gap-3 text-green-600"><span>{L("কুপন ছাড়", "Coupon discount")}{order.couponCode ? ` (${order.couponCode})` : ""}</span><b className="whitespace-nowrap">-{taka(order.discount)}</b></p>}
            {order.discount > 0 && order.couponEligibleSubtotal !== undefined && <p className="mb-1.5 text-xs text-slate-400">{L(`কুপন শুধু ছাড়বিহীন পণ্য ${taka(order.couponEligibleSubtotal)}-এর উপর প্রযোজ্য`, `Coupon applies only to non-discounted items worth ${taka(order.couponEligibleSubtotal)}`)}</p>}
            <p className="mb-1.5 flex justify-between gap-3 text-[#64748B]"><span>{L("ডেলিভারি চার্জ", "Delivery Charge")}</span><b className="whitespace-nowrap text-[#1E1B4B]">{order.deliveryCharge === 0 ? L("ফ্রি", "FREE") : taka(order.deliveryCharge)}</b></p>
            <p className="mt-2 flex justify-between gap-3 border-t border-dashed border-slate-300 pt-2.5 text-base font-extrabold text-[#6D28D9]"><span>{L("মোট প্রদেয়", "Total Due")}</span><span className="whitespace-nowrap">{taka(order.total)}</span></p>
            <p className="mt-1.5 flex justify-between gap-3 font-bold text-green-700"><span>{L("পরিশোধিত", "Paid")}</span><b className="whitespace-nowrap">{taka(paid)}</b></p>
            <p className="mt-1 flex justify-between gap-3 text-base font-black text-red-600"><span>{L("বাকি", "Due")}</span><b className="whitespace-nowrap">{taka(due)}</b></p>
          </div>
          {/* Actions */}
          <div className="mt-4 flex flex-wrap gap-2.5 print:hidden">
            {!isOperator() && <button type="button" disabled={downloading} onClick={downloadSlip} className="min-w-[140px] flex-1 rounded-full px-4 py-3 text-sm font-bold text-white shadow-[0_4px_14px_rgba(219,39,119,0.28)] transition active:scale-[0.98] disabled:opacity-60"
              style={{ background: "linear-gradient(135deg, #6D28D9 0%, #9333EA 50%, #DB2777 100%)" }}>{L("ডাউনলোড", "Download")}</button>}
            <button onClick={onClose} className="min-w-[140px] flex-1 rounded-full border border-[#E2E8F0] bg-white px-4 py-3 text-sm font-bold transition active:scale-[0.98]">{L("ফিরে যান", "Go Back")}</button>
          </div>
        </div>
        <div className="border-t border-[#E2E8F0] bg-[#FAFAFA] px-5 py-3.5 text-center text-xs text-[#64748B]">
          {L("১০০% অরিজিনাল পণ্য • দ্রুত ডেলিভারি • Firoza Super Shop-এর সাথে থাকার জন্য ধন্যবাদ!", "100% original products • Fast delivery • Thank you for shopping with Firoza Super Shop!")}
        </div>
      </div>
      <style>{`@media print { body * { visibility: hidden; } #firoza-slip, #firoza-slip * { visibility: visible; } #firoza-slip { position: absolute; left: 0; top: 0; width: 100%; max-width: 100%; } }`}</style>
    </div>
  );
}

export function CostSummary({ summary }: { summary: any }) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  if (!summary) return null;
  const cards = [
    [L("মোট খরচ", "Total Cost"), taka(summary.totalCost), "text-purple-700"],
    [L("পরিশোধিত", "Paid"), taka(summary.paidAmount), "text-green-700"],
    [L("বাকি", "Due"), taka(summary.dueAmount), "text-red-600"],
    [L("অপরিশোধিত", "Unpaid"), taka(summary.unpaidAmount), "text-amber-600"],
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
        {L("মোট অর্ডার", "Total orders")} {summary.totalOrders} • {L("পরিশোধিত", "Paid")} {summary.paidOrders} • {L("বাকি", "Due")} {summary.dueOrders} • {L("অপরিশোধিত", "Unpaid")} {summary.unpaidOrders}
      </p>
    </div>
  );
}
