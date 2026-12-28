"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useDialog } from "@/lib/use-dialog";
import { Reveal } from "@/components/ui";
import { api, taka, token, fmtDate, fmtDateTime } from "@/lib/api";
import { saveLastOrder, readOwnLastOrder } from "@/lib/session";
import { paymentMethodLabel, statusLabel, useLang } from "@/lib/i18n";
import { SlipModal, CostSummary } from "@/components/Slip";
import { ShoppingBag, Star, Check, X, Receipt, Package, Search } from "lucide-react";
import { optimizedImage } from "@/lib/image";

const color: any = { Pending: "bg-amber-100 text-amber-700", Confirmed: "bg-blue-100 text-blue-700", Delivered: "bg-green-100 text-green-700", Cancelled: "bg-red-100 text-red-600", Shipped: "bg-purple-100 text-purple-700" };

const CANCELLABLE = ["Pending", "Confirmed", "Processing", "Packed", "Shipped", "OutForDelivery"];
function CancelCountdown({ o }: { o: any }) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const deadline = o.cancelDeadline ? new Date(o.cancelDeadline).getTime()
    : new Date(o.createdAt).getTime() + 24 * 3600_000;
  const [left, setLeft] = useState(deadline - Date.now());
  useEffect(() => { const id = setInterval(() => setLeft(deadline - Date.now()), 1000); return () => clearInterval(id); }, [deadline]);
  if (!CANCELLABLE.includes(o.status)) return null;
  if (left <= 0) return <p className="text-xs font-bold text-red-600 mt-2">{L("বাতিলের ২৪ ঘণ্টা শেষ — দোকানে কল/WhatsApp করুন", "24-hour cancellation window ended — call/WhatsApp the shop")}</p>;
  const h = Math.floor(left / 3600_000), m = Math.floor(left % 3600_000 / 60_000), s = Math.floor(left % 60_000 / 1000);
  return <p className="text-xs font-bold text-amber-700 mt-2">⏳ {L("বাতিল করা যাবে আরও", "Cancel within")} {h}:{String(m).padStart(2, "0")}:{String(s).padStart(2, "0")}</p>;
}
function OrderCard({ o, i, onCancel, onSlip }: { o: any; i: number; onCancel?: () => void; onSlip?: (o: any) => void }) {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  return (
    <Reveal delay={i * 0.05}>
      <div className="bg-white rounded-3xl shadow-sm p-5">
        <div className="flex flex-wrap gap-2 items-center">
          <Link href={`/track?order=${o.orderNumber}`} className="inline-flex min-h-10 items-center text-purple-700 underline decoration-dotted">{o.orderNumber}</Link>
          {o.isGuest && <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-green-100 text-green-700">{t("guestOrder")}</span>}
          <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${color[o.status] || "bg-slate-100"}`}>{statusLabel(o.status, lang)}</span>
          <span className="text-xs font-bold text-slate-600">{L("অর্ডারের সময়", "Order time")}: {fmtDateTime(o.createdAt)}</span>
          <b className="ml-auto text-purple-700">{taka(o.total)}</b>
        </div>
        {(o.address?.fullName || o.guestName || o.orderName) && <p className="text-sm mt-2"><b>{L("অর্ডারের নাম", "Order name")}:</b> {o.orderName || o.address?.fullName || o.guestName}</p>}
        <div className="mt-3 space-y-2">
          {(o.items || []).map((x: any, itemIndex: number) => {
            const productHref = `/product/${x.productSlug || x.productId || x.product}`;
            const reviewHref = `${productHref}?reviewOrder=${o._id}&reviewItem=${x._id}#review-form`;
            return (
              <div key={x._id || itemIndex} className="flex flex-wrap items-center gap-3 rounded-2xl bg-slate-50 p-2.5 min-w-0">
                <Link href={productHref} className="flex items-center gap-3 min-w-[170px] flex-1" aria-label={x.productName || x.name}>
                  {x.image
                    ? <img decoding="async" src={optimizedImage(x.image, 192)} alt={x.productName || x.name} className="w-14 h-14 rounded-xl object-cover bg-white shrink-0" loading="lazy" />
                    : <span className="w-14 h-14 rounded-xl bg-purple-100 text-purple-500 grid place-items-center shrink-0" aria-hidden="true"><ShoppingBag size={26} /></span>}
                  <span className="min-w-0">
                    <span className="block font-bold text-sm break-words">{x.productName || x.name}</span>
                    <span className="block text-xs text-slate-500">×{x.quantity}{x.price != null ? ` • ${taka(x.price * x.quantity)}` : ""}</span>
                  </span>
                </Link>
                {x.reviewEligible && (
                  <Link href={reviewHref} className="grad text-white font-black text-xs sm:text-sm px-3 min-h-10 rounded-full shrink-0 inline-flex items-center gap-1.5"><Star size={14} fill="currentColor" aria-hidden="true" />{L("রিভিউ দিন", "Write a Review")}</Link>
                )}
                {x.reviewed && (
                  <Link href={`${productHref}#ratings`} className="bg-green-100 text-green-700 font-black text-xs sm:text-sm px-3 min-h-10 rounded-full shrink-0 inline-flex items-center gap-1.5"><Check size={14} aria-hidden="true" />{L("রিভিউ দেওয়া", "Reviewed")}</Link>
                )}
              </div>
            );
          })}
        </div>
        <p className="text-sm mt-1"><span className={o.paymentStatus === "Paid" ? "text-green-700 font-bold" : "text-red-600 font-bold"}>{paymentMethodLabel(o.paidMethod || o.paymentMethod, lang)} • {statusLabel(o.paymentStatus, lang)}{(o.paidAmount > 0 || o.paymentStatus === "Paid") ? ` • ${L("পরিশোধিত মাধ্যম", "Paid via")} ${paymentMethodLabel(o.paidMethod || o.paymentMethod, lang)}` : ""}</span>
          <span className="text-slate-500"> • {L("পরিশোধিত", "Paid")} {taka(o.paidAmount ?? (o.paymentStatus === "Paid" ? o.total : 0))} • {L("বাকি", "Due")} {taka(o.dueAmount ?? (o.paymentStatus === "Paid" ? 0 : o.total))}{o.address?.district ? ` • ${o.address.district}` : ""}</span></p>
        {(o.statusHistory?.length > 1) && (
          <p className="text-xs text-slate-400 mt-2">{o.statusHistory.map((h: any) => statusLabel(h.status, lang)).join(" → ")}</p>
        )}
        <CancelCountdown o={o} />
        {o.status === "Cancelled" && o.cancellation && (
          <p className="text-sm mt-2 bg-red-50 rounded-xl p-3"><b>{L("বাতিল হয়েছে", "Cancelled")}</b> • {L("কারণ", "Reason")}: {o.cancellation.reason || "—"}
            {o.cancellation.refundStatus && o.cancellation.refundStatus !== "None" && <> • Refund {taka(o.cancellation.refundAmount || 0)}: <b>{o.cancellation.refundStatus}</b></>}</p>
        )}
        <div className="flex flex-wrap gap-2 mt-3">
          {onCancel && CANCELLABLE.includes(o.status) && (
            <button onClick={onCancel} disabled={o.canCustomerCancel === false}
              className="bg-red-600 text-white font-black text-sm px-4 min-h-10 rounded-full inline-flex items-center gap-1.5 disabled:opacity-40"><X size={15} aria-hidden="true" />{t("cancelOrder")}</button>
          )}
          <button onClick={() => onSlip?.(o)} className="grad text-white font-bold text-sm px-4 min-h-10 rounded-full inline-flex items-center gap-1.5"><Receipt size={15} aria-hidden="true" />{L("স্লিপ", "Slip")} / {t("invoicePrint")}</button>
        </div>
      </div>
    </Reveal>
  );
}

export default function Orders() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [orders, setOrders] = useState<any[]>([]);
  const [loggedIn, setLoggedIn] = useState(false);
  const [trackForm, setTrackForm] = useState({ orderNumber: "", phone: "" });
  const [tracked, setTracked] = useState<any>(null);
  const [trackMsg, setTrackMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<any>(null);
  const [loadState, setLoadState] = useState<"idle" | "loading" | "error" | "done">("idle");
  const [slip, setSlip] = useState<any>(null);
  // Always fetch latest slip from DB so admin Paid/Due change shows immediately.
  async function openSlip(o: any) {
    setSlip(o);
    try {
      const phone = o.guestPhone || o.address?.phone || trackForm.phone;
      const d = token() && o._id
        ? await api(`/api/orders/${o._id}/slip`)
        : await api("/api/guest/orders/slip", { method: "POST", body: JSON.stringify({ orderNumber: o.orderNumber, phone }) });
      setSlip(d.data);
    } catch {}
  }

  const [cancelMsg, setCancelMsg] = useState("");
  const [cancelTarget, setCancelTarget] = useState<any>(null);
  const cancelDialogRef = useRef<HTMLDivElement>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);
  useDialog(!!cancelTarget, () => { if (!cancelBusy) setCancelTarget(null); }, cancelDialogRef);
  function cancelOrder(o: any) { setCancelReason(""); setCancelTarget(o); }
  async function confirmCancel() {
    const o = cancelTarget; if (!o || !cancelReason.trim()) return;
    setCancelBusy(true);
    try {
      if (token() && o._id && !o.isGuest) await api(`/api/orders/${o._id}/cancel`, { method: "POST", body: JSON.stringify({ reason: cancelReason.trim() }) });
      else await api("/api/guest/orders/cancel", { method: "POST", body: JSON.stringify({ orderNumber: o.orderNumber, phone: o.guestPhone || o.address?.phone || trackForm.phone, reason: cancelReason.trim() }) });
      setCancelTarget(null);
      setCancelMsg(L(`অর্ডার ${o.orderNumber} বাতিল হয়েছে`, `Order ${o.orderNumber} cancelled`));
      if (tracked?.orderNumber === o.orderNumber) setTracked({ ...tracked, status: "Cancelled" });
      if (token()) load();
      else if (trackForm.phone) track(o.orderNumber, trackForm.phone);
    } catch (e: any) { setCancelMsg(e.message); }
    setCancelBusy(false);
  }
  const dedupe = (list: any[]) => Array.from(new Map(list.map((o: any) => [o.orderNumber || o._id, o])).values());
  const load = () => { setLoadState(s => (s === "done" ? s : "loading")); return api("/api/orders/history").then(d => { const list = dedupe(d.data.orders); setOrders(list); setSummary(d.data.summary); setLoadState("done");
    // Persist latest order ref scoped to THIS customer only (King privacy:
    // never survives logout / never shows to the next account).
    const latest = list[0]; const phone = latest?.guestPhone || latest?.address?.phone;
    if (latest?.orderNumber && phone) saveLastOrder(latest.orderNumber, phone);
  }).catch(() => setLoadState(s => (s === "done" ? s : "error"))); };
  async function track(orderNumber: string, phone: string) {
    setBusy(true); setTrackMsg(""); setTracked(null);
    try {
      const d = await api("/api/orders/track", { method: "POST", body: JSON.stringify({ orderNumber, phone }) });
      setTracked(d.data);
      api("/api/guest/orders/history", { method: "POST", body: JSON.stringify({ phone, orderNumber }) })
        .then(h => { if (!token()) { setSummary(h.data.summary); setOrders(dedupe(h.data.orders)); } }).catch(() => {});
    } catch (e: any) { setTrackMsg(L("অর্ডার পাওয়া যায়নি। অর্ডার কোড ও মোবাইল নম্বর ঠিক আছে কিনা দেখুন।", "Order not found. Check the order code and mobile number.")); }
    setBusy(false);
  }
  useEffect(() => {
    const isLoggedIn = !!token();
    setLoggedIn(isLoggedIn);
    if (isLoggedIn) load();
    // Prefill from checkout success link (?order=...) + last order saved this session.
    const q = new URLSearchParams(window.location.search).get("order") || "";
    // Only auto-track an order ref that belongs to the signed-in customer.
    // A previous customer's saved ref is dropped, never prefilled/shown.
    const saved = readOwnLastOrder();
    const orderNumber = q || saved?.orderNumber || "";
    const phone = saved?.phone || "";
    if (orderNumber || phone) setTrackForm({ orderNumber, phone });
    if (orderNumber && phone) track(orderNumber, phone);
    const onFocus = () => { if (token()) load(); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  const input = "w-full border rounded-xl px-4 py-2.5 outline-none focus:border-purple-500 bg-white";
  return (
    <div className="pt-6 max-w-4xl mx-auto">
      <h1 className="text-3xl font-black mb-5 flex items-center gap-2.5"><Package size={30} className="text-purple-700" aria-hidden="true" />{t("myOrders")}</h1>
      <h2 className="font-black text-lg mb-3">{L("খরচের হিসাব", "Cost History")}</h2>
      <CostSummary summary={summary} />

      <Reveal>
        <div className="bg-white rounded-3xl shadow-sm p-5 mb-5">
          <h2 className="font-black text-lg flex items-center gap-2"><Search size={19} className="text-purple-700" aria-hidden="true" />{t("trackYourOrder")}</h2>
          <p className="text-sm text-slate-500 mt-1">{t("trackHelp")}</p>
          <form className="grid sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-3 mt-4"
            onSubmit={e => { e.preventDefault(); track(trackForm.orderNumber, trackForm.phone); }}>
            <input required placeholder={t("orderNumber")} aria-label={t("orderNumber")} value={trackForm.orderNumber}
              onChange={e => setTrackForm({ ...trackForm, orderNumber: e.target.value })} className={input} />
            <input required type="tel" inputMode="tel" placeholder={t("mobileNumber")} aria-label={t("mobileNumber")} value={trackForm.phone}
              onChange={e => setTrackForm({ ...trackForm, phone: e.target.value })} className={input} />
            <button disabled={busy} className="grad text-white font-black px-6 py-2.5 rounded-full disabled:opacity-40">
              {busy ? t("checking") : t("track")}
            </button>
          </form>
          {trackMsg && <p className="text-sm bg-red-50 text-red-600 rounded-xl p-3 mt-3">{trackMsg}</p>}
        </div>
      </Reveal>

      {cancelMsg && <p className="bg-purple-50 text-purple-800 font-bold rounded-xl p-3 mb-3 text-sm">{cancelMsg}</p>}
      {tracked && !orders.some((o: any) => o.orderNumber === tracked.orderNumber) && <div className="mb-5"><OrderCard o={tracked} i={0} onSlip={openSlip} onCancel={() => cancelOrder(tracked)} /></div>}

      {!loggedIn && (
        <Reveal>
          <div className="bg-white rounded-3xl p-6 text-center">
            <p className="text-slate-500 mb-3">{L("অতিথি হিসেবে অর্ডার করেছেন? উপরে অর্ডার নম্বর ও মোবাইল নম্বর দিয়ে ট্র্যাক করুন — লগইন লাগবে না।", "Ordered as guest? Track above with order number + mobile — no login needed.")}<br />{L("অ্যাকাউন্ট আছে? সব অর্ডার একসাথে দেখতে লগইন করুন।", "Have an account? Login to see all your orders together.")}</p>
            <Link href="/login" className="grad text-white font-bold px-6 py-3 rounded-full inline-block">{L("লগইন (ঐচ্ছিক)", "Login (optional)")}</Link>
            <Link href="/shop" className="text-purple-700 font-bold px-6 py-3 inline-block">{t("continueShopping")}</Link>
          </div>
        </Reveal>
      )}

      {loggedIn && loadState === "loading" && <p className="text-center text-slate-500 py-8 animate-pulse">{t("loading")}</p>}
      {loggedIn && loadState === "error" && (
        <div className="bg-white rounded-3xl p-6 text-center mb-3">
          <p className="font-bold mb-3">{L("অর্ডার লোড হয়নি। আবার চেষ্টা করুন।", "Could not load orders. Please retry.")}</p>
          <button onClick={load} className="grad text-white font-bold px-6 py-2.5 rounded-full">{L("আবার চেষ্টা করুন", "Retry")}</button>
        </div>)}
      {loggedIn && loadState === "done" && orders.length === 0 && !tracked && (
        <div className="bg-white rounded-3xl p-8 text-center mb-3">
          <p className="mb-3 grid place-items-center text-purple-300"><Package size={56} strokeWidth={1.4} aria-hidden="true" /></p>
          <p className="text-slate-500 mb-4">{L("এখনো কোনো অর্ডার নেই।", "No orders yet.")}</p>
          <Link href="/shop" className="grad text-white font-bold px-6 py-3 rounded-full inline-block">{t("startShopping")}</Link>
        </div>)}
      <div className="space-y-3">
        {orders.map((o, i) => (
          <OrderCard key={o._id} o={o} i={i} onSlip={openSlip}
            onCancel={() => cancelOrder(o)} />
        ))}
      </div>
      {cancelTarget && (
        <div ref={cancelDialogRef} className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label={L("অর্ডার বাতিল করবেন?", "Cancel this order?")}>
          <div className="w-full max-w-md rounded-3xl bg-white p-5">
            <h3 className="text-lg font-black">{L("অর্ডার বাতিল করবেন?", "Cancel this order?")} {cancelTarget.orderNumber}</h3>
            <p className="text-sm text-slate-500 mt-1">{L("কারণ বেছে নিন বা লিখুন। টাকা দেওয়া থাকলে refund request তৈরি হবে।", "Choose or write a reason. If you already paid, a refund request will be created.")}</p>
            <div className="flex flex-wrap gap-2 mt-3">
              {[L("ভুল অর্ডার", "Ordered by mistake"), L("দাম বেশি", "Price too high"), L("দেরি হচ্ছে", "Taking too long"), L("আর লাগবে না", "No longer needed")].map(r => (
                <button key={r} type="button" aria-pressed={cancelReason === r} onClick={() => setCancelReason(r)}
                  className={`rounded-full px-3 py-1.5 text-sm font-bold ${cancelReason === r ? "bg-red-600 text-white" : "bg-slate-100"}`}>{r}</button>
              ))}
            </div>
            <textarea value={cancelReason} onChange={e => setCancelReason(e.target.value)} rows={2}
              placeholder={L("বাতিলের কারণ", "Cancellation reason")} aria-label={L("বাতিলের কারণ", "Cancellation reason")} className="mt-3 w-full rounded-xl border p-3 outline-none focus:border-red-400" />
            <div className="mt-4 flex gap-2">
              <button type="button" disabled={cancelBusy || !cancelReason.trim()} onClick={confirmCancel}
                className="flex-1 rounded-full bg-red-600 py-2.5 font-black text-white disabled:opacity-40">{cancelBusy ? L("বাতিল হচ্ছে…", "Cancelling…") : t("cancelOrder")}</button>
              <button type="button" data-dialog-initial disabled={cancelBusy} onClick={() => setCancelTarget(null)}
                className="flex-1 rounded-full bg-slate-100 py-2.5 font-black">{L("ফিরে যান", "Keep order")}</button>
            </div>
          </div>
        </div>
      )}
      {slip && <SlipModal order={slip} onClose={() => setSlip(null)} />}
    </div>
  );
}
