"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Reveal } from "@/components/ui";
import { api, taka, fmtDate, fmtDateTime } from "@/lib/api";
import { useLang, statusLabel, paymentLabel } from "@/lib/i18n";
import { SlipModal, CostSummary } from "@/components/Slip";
import TrackTimeline from "@/components/TrackTimeline";
import { Package, Search, ShoppingBag, Star, ReceiptText, CircleX, ChevronRight, ArrowRight } from "lucide-react";
import { optimizedImage } from "@/lib/image";

const color: any = { Pending: "bg-amber-100 text-amber-700", Confirmed: "bg-blue-100 text-blue-700", Delivered: "bg-green-100 text-green-700", Cancelled: "bg-red-100 text-red-600", Shipped: "bg-purple-100 text-purple-700" };

export default function TrackOrder() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [form, setForm] = useState({ orderNumber: "", phone: "" });
  const [order, setOrder] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<any>(null);
  const [slip, setSlip] = useState<any>(null);
  async function openSlip(o: any) {
    setSlip(o);
    try {
      const d = await api("/api/guest/orders/slip", { method: "POST", body: JSON.stringify({ orderNumber: o.orderNumber, phone: form.phone || o.guestPhone || o.address?.phone }) });
      setSlip(d.data);
      const h = await api("/api/guest/orders/history", { method: "POST", body: JSON.stringify({ phone: form.phone || o.guestPhone, orderNumber: o.orderNumber }) });
      setHistory(h.data);
    } catch {}
  }

  async function track(orderNumberRaw: string, phoneRaw: string) {
    const orderNumber = orderNumberRaw.trim().toUpperCase(); const phone = phoneRaw.trim();
    setBusy(true); setMsg(""); setOrder(null);
    try {
      const d = await api("/api/orders/track", {
        method: "POST",
        body: JSON.stringify({ orderNumber, phone }),
      });
      setOrder(d.data);
      api("/api/guest/orders/history", { method: "POST", body: JSON.stringify({ phone, orderNumber }) }).then(h => setHistory(h.data)).catch(() => {});
    } catch (e: any) {
      setMsg(/order not found/i.test(e.message || "")
        ? L("অর্ডার পাওয়া যায়নি — অর্ডার কোড আর মোবাইল নম্বর ঠিক আছে কিনা দেখুন।", "Order not found. Check the order code and mobile number.")
        : /enter your order/i.test(e.message || "")
        ? L("অর্ডার কোড আর মোবাইল নম্বর দিন।", "Enter your order code and mobile number.")
        : e.message);
    }
    setBusy(false);
  }
  useEffect(() => {
    // Prefill from checkout success link (?order=...) + last order saved this session.
    const q = new URLSearchParams(window.location.search).get("order") || "";
    let saved: any = {};
    try { saved = JSON.parse(localStorage.getItem("firoza-last-order") || sessionStorage.getItem("firoza-last-order") || "{}"); } catch {}
    const orderNumber = q || saved.orderNumber || "";
    const phone = saved.phone || "";
    if (orderNumber || phone) setForm({ orderNumber, phone });
    if (orderNumber && phone) track(orderNumber, phone);
  }, []);

  const input = "w-full border rounded-xl px-4 py-2.5 outline-none focus:border-purple-500 bg-white";
  return (
    <div className="pt-6 max-w-4xl mx-auto">
      <h1 className="text-3xl font-black mb-5 inline-flex items-center gap-2"><Package size={28} className="text-purple-600" aria-hidden="true" />{t("trackTitle")}</h1>
      <Reveal>
        <div className="bg-white rounded-3xl shadow-sm p-5 mb-5">
          <h2 className="font-black text-lg inline-flex items-center gap-1.5"><Search size={18} className="text-purple-600" aria-hidden="true" />{t("trackYourOrder")}</h2>
          <p className="text-sm text-slate-500 mt-1">{t("trackHelp")}</p>
          <form className="grid sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-3 mt-4"
            onSubmit={e => { e.preventDefault(); track(form.orderNumber, form.phone); }}>
            <input required placeholder={t("orderNumber")} value={form.orderNumber}
              onChange={e => setForm({ ...form, orderNumber: e.target.value })} className={input} />
            <input required type="tel" inputMode="tel" placeholder={t("mobileNumber")} value={form.phone}
              onChange={e => setForm({ ...form, phone: e.target.value })} className={input} />
            <button disabled={busy} className="grad text-white font-black px-6 py-2.5 rounded-full disabled:opacity-40 inline-flex items-center justify-center gap-1.5">
              <Search size={16} aria-hidden="true" />{busy ? t("checking") : t("track")}
            </button>
          </form>
          {msg && <p className="text-sm bg-red-50 text-red-600 rounded-xl p-3 mt-3">{msg}</p>}
        </div>
      </Reveal>

      {order && (
        <Reveal>
          <div className="bg-white rounded-3xl shadow-sm p-5 mb-5">
            <div className="flex flex-wrap gap-2 items-center">
              <b className="break-all">{order.orderNumber}</b>
              <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-green-100 text-green-700">{t("guestOrder")}</span>
              <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${color[order.status] || "bg-slate-100"}`}>{statusLabel(order.status, lang)}</span>
              {order.createdAt && <span className="text-xs font-bold text-slate-600">{L("অর্ডারের সময়", "Order time")}: {fmtDateTime(order.createdAt)}</span>}
              <b className="ml-auto text-purple-700">{taka(order.total)}</b>
            </div>
            {order.orderName && <p className="text-sm mt-2"><b>{L("অর্ডারের নাম", "Order name")}:</b> {order.orderName}</p>}
            <TrackTimeline order={order} />
            <div className="mt-3 space-y-2">
              {(order.items || []).map((x: any, i: number) => {
                const productHref = `/product/${x.productSlug || x.productId || x.product}`;
                return (
                  <div key={x._id || i} className="flex flex-wrap items-center gap-3 rounded-2xl bg-slate-50 p-2.5 min-w-0">
                    <Link href={productHref} className="flex items-center gap-3 min-w-[170px] flex-1" aria-label={x.productName || x.name}>
                      {x.image
                        ? <img decoding="async" src={optimizedImage(x.image, 192)} alt={x.productName || x.name} className="w-14 h-14 rounded-xl object-cover bg-white shrink-0" loading="lazy" />
                        : <span className="w-14 h-14 rounded-xl bg-purple-100 grid place-items-center text-purple-400 shrink-0" aria-hidden="true"><ShoppingBag size={24} strokeWidth={1.6} /></span>}
                      <span className="min-w-0">
                        <span className="block font-bold text-sm break-words">{x.productName || x.name}</span>
                        <span className="block text-xs text-slate-500">×{x.quantity}</span>
                      </span>
                    </Link>
                    {x.price != null && <b className="shrink-0">{taka(x.price * x.quantity)}</b>}
                    {x.reviewReady && (
                      <Link href={`${productHref}#ratings`} className="grad text-white font-black text-xs sm:text-sm px-3 py-2 rounded-full shrink-0 inline-flex items-center gap-1"><Star size={14} fill="currentColor" aria-hidden="true" />{L("রিভিউ দেখুন", "See Reviews")}</Link>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="text-sm mt-3 border-t pt-3 space-y-1">
              {order.subtotal != null && <p className="flex justify-between"><span>{t("subtotal")}</span><b>{taka(order.subtotal)}</b></p>}
              {order.discount > 0 && <p className="flex justify-between text-green-600"><span>{t("discount")}</span><b>-{taka(order.discount)}</b></p>}
              {order.deliveryCharge != null && <p className="flex justify-between"><span>{t("delivery")}</span><b>{order.deliveryCharge === 0 ? t("free") : taka(order.deliveryCharge)}</b></p>}
              <p className="flex justify-between text-lg"><span>{t("total")}</span><b className="text-purple-700">{taka(order.total)}</b></p>
            </div>
            <p className="text-sm mt-2"><b className={order.paymentStatus === "Paid" ? "text-green-700" : "text-red-600"}>{paymentLabel(order.paidMethod || order.paymentMethod, lang)} • {statusLabel(order.paymentStatus, lang)} • {L("পরিশোধিত", "Paid")} {taka(order.paidAmount ?? 0)} • {L("বাকি", "Due")} {taka(order.dueAmount ?? order.total)}</b>{order.address?.district ? ` • ${order.address.district}` : ""}{order.address?.area ? `, ${order.address.area}` : ""}</p>
            {order.cancelDeadline && ["Pending", "Confirmed", "Processing", "Packed", "Shipped", "OutForDelivery"].includes(order.status) && (
              <p className="text-xs font-bold text-amber-700 mt-2">⏳ {L("বাতিল করা যাবে", "Cancel before")} {fmtDateTime(order.cancelDeadline)} {L("পর্যন্ত (২৪ ঘণ্টা)", "(24-hour window)")}</p>
            )}
            {order.status === "Cancelled" && order.cancellation && (
              <p className="text-sm mt-2 bg-red-50 rounded-xl p-3"><b>{L("বাতিল হয়েছে", "Cancelled")}</b> • {L("কারণ", "Reason")}: {order.cancellation.reason || "—"}
                {order.cancellation.refundStatus && order.cancellation.refundStatus !== "None" && <> • Refund {taka(order.cancellation.refundAmount || 0)}: <b>{order.cancellation.refundStatus}</b></>}</p>
            )}
            <div className="flex flex-wrap gap-2 mt-3">
              <button onClick={() => openSlip(order)} className="grad text-white font-bold text-sm px-4 py-1.5 rounded-full inline-flex items-center gap-1.5"><ReceiptText size={15} aria-hidden="true" />{L("স্লিপ", "Slip")} / {t("invoicePrint")}</button>
              {order.isGuest && order.canCustomerCancel !== false && (!order.cancelDeadline || new Date(order.cancelDeadline) > new Date()) && ["Pending", "Confirmed", "Processing", "Packed", "Shipped", "OutForDelivery"].includes(order.status) && (
                <button disabled={busy} onClick={async () => {
                  const reason = window.prompt(L("বাতিলের কারণ লিখুন (অবশ্যই)", "Cancellation reason (required)"))?.trim();
                  if (!reason) return;
                  if (!window.confirm(L(`অর্ডার ${order.orderNumber} বাতিল করবেন?`, `Cancel order ${order.orderNumber}?`))) return;
                  setBusy(true);
                  try {
                    const d = await api("/api/guest/orders/cancel", { method: "POST", body: JSON.stringify({ orderNumber: order.orderNumber, phone: form.phone || order.guestPhone || order.address?.phone, reason }) });
                    setOrder(d.data); setMsg(L(`অর্ডার ${order.orderNumber} বাতিল হয়েছে`, `Order ${order.orderNumber} cancelled`));
                  } catch (e: any) { setMsg(e.message); }
                  setBusy(false);
                }} className="bg-red-600 text-white font-black text-sm px-4 py-1.5 rounded-full disabled:opacity-40 inline-flex items-center gap-1.5"><CircleX size={15} aria-hidden="true" />{t("cancelOrder")}</button>
              )}
            </div>
          </div>
        </Reveal>
      )}

      {history && (
        <div className="mb-5">
          <h2 className="font-black text-lg mb-3">{L("খরচের হিসাব", "Cost History")}</h2>
          <CostSummary summary={history.summary} />
          <div className="space-y-2">
            {Array.from(new Map((history.orders || []).map((o: any) => [o.orderNumber, o])).values()).filter((o: any) => o.orderNumber !== order?.orderNumber).map((o: any) => (
              <div key={o._id} className="bg-white rounded-2xl shadow-sm p-4 text-sm">
                <div className="flex flex-wrap gap-2 items-center">
                  <b>{o.orderNumber}</b>
                  <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${color[o.status] || "bg-slate-100"}`}>{statusLabel(o.status, lang)}</span>
                  <span className={o.paymentStatus === "Paid" ? "text-green-700 font-bold" : "text-red-600 font-bold"}>{statusLabel(o.paymentStatus, lang)}</span>
                  <span>{L("মোট", "Total")} {taka(o.total)} • {L("পরিশোধিত", "Paid")} {taka(o.paidAmount ?? 0)} • {L("বাকি", "Due")} {taka(o.dueAmount ?? o.total)}</span>
                  <button onClick={() => openSlip(o)} className="ml-auto grad text-white font-bold px-4 py-1.5 rounded-full inline-flex items-center gap-1.5"><ReceiptText size={15} aria-hidden="true" />{L("স্লিপ", "Slip")}</button>
                </div>
                <div className="mt-3 space-y-2">
                  {(o.items || []).map((x: any, i: number) => {
                    const productHref = `/product/${x.productSlug || x.productId || x.product}`;
                    return (
                      <div key={x._id || i} className="flex flex-wrap items-center gap-3 rounded-2xl bg-slate-50 p-2.5 min-w-0">
                        <Link href={productHref} className="flex items-center gap-3 min-w-[170px] flex-1" aria-label={x.productName || x.name}>
                          {x.image
                            ? <img decoding="async" src={optimizedImage(x.image, 192)} alt={x.productName || x.name} className="w-14 h-14 rounded-xl object-cover bg-white shrink-0" loading="lazy" />
                            : <span className="w-14 h-14 rounded-xl bg-purple-100 grid place-items-center text-purple-400 shrink-0" aria-hidden="true"><ShoppingBag size={24} strokeWidth={1.6} /></span>}
                          <span className="min-w-0">
                            <span className="block font-bold text-sm break-words">{x.productName || x.name}</span>
                            <span className="block text-xs text-slate-500">×{x.quantity}{x.price != null ? ` • ${taka(x.price * x.quantity)}` : ""}</span>
                          </span>
                        </Link>
                        {x.reviewReady && (
                          <Link href={`${productHref}#ratings`} className="grad text-white font-black text-xs sm:text-sm px-3 py-2 rounded-full shrink-0 inline-flex items-center gap-1"><Star size={14} fill="currentColor" aria-hidden="true" />{L("রিভিউ দেখুন", "See Reviews")}</Link>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {slip && <SlipModal order={slip} onClose={() => setSlip(null)} />}
      <p className="text-center text-sm text-slate-500">
        <Link href="/shop" className="text-purple-700 font-bold inline-flex items-center gap-1">{t("continueShopping")}<ArrowRight size={15} aria-hidden="true" /></Link>
      </p>
    </div>
  );
}

// King 2026-12-24: order code tracking live on Vercel too.
