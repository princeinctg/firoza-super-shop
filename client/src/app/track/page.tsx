"use client";
// King 2026-12-24: "Oder code deya track kora jai na" + "Statues dekhai na".
// Track by order code + checkout mobile (guest or registered order), or
// logged-in own order by code alone. Big status + timeline with times.
import Link from "next/link";
import { useEffect, useState } from "react";
import { Reveal } from "@/components/ui";
import TrackTimeline from "@/components/TrackTimeline";
import { api, taka, fmtDateTime } from "@/lib/api";
import { useLang, statusLabel, paymentMethodLabel } from "@/lib/i18n";
import { Package, Search, ShoppingBag, Phone, ArrowRight, MapPin } from "lucide-react";
import { optimizedImage } from "@/lib/image";

// Fallback shop number: Vercel env may be empty (King 2026-12-24 track page
// WhatsApp/call button missing on Vercel, present on Render).
const WA = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || "8801580453161").replace(/[^\d]/g, "");
const CALL = (process.env.NEXT_PUBLIC_CALL_NUMBER || "+8801580453161").replace(/[^\d+]/g, "");

export default function TrackOrder() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [form, setForm] = useState({ orderNumber: "", phone: "" });
  const [order, setOrder] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  async function track(orderNumberRaw: string, phoneRaw: string) {
    const orderNumber = orderNumberRaw.trim().toUpperCase();
    const phone = phoneRaw.trim();
    setBusy(true); setMsg(""); setOrder(null);
    try {
      // Logged-in owner: code alone works. Otherwise code + mobile.
      // Login is per-site: logged in on Render/app does not log in Vercel,
      // so code-alone there returned a bare "Login required" (King).
      const loggedIn = (() => { try { return !!localStorage.getItem("firoza-token"); } catch { return false; } })();
      if (!phone && !loggedIn) {
        setMsg(L("অর্ডারের মোবাইল নম্বরটাও দিন — এই সাইটে লগইন করা নেই।", "Please also enter the mobile number used in the order — you are not logged in on this site."));
        setBusy(false);
        return;
      }
      let d: any = null;
      if (!phone) d = await api(`/api/orders/track/${encodeURIComponent(orderNumber)}`);
      else d = await api("/api/orders/track", { method: "POST", body: JSON.stringify({ orderNumber, phone }) });
      setOrder(d.data);
    } catch (e: any) {
      setMsg(/login required/i.test(e.message || "")
        ? L("অর্ডারের মোবাইল নম্বরটাও দিন, অথবা এই সাইটে লগইন করুন।", "Please also enter the mobile number used in the order, or log in on this site.")
        : /order not found/i.test(e.message || "")
        ? L("অর্ডার পাওয়া যায়নি — অর্ডার কোড আর মোবাইল নম্বর ঠিক আছে কিনা দেখুন।", "Order not found. Check the order code and mobile number.")
        : /enter your order/i.test(e.message || "")
        ? L("অর্ডার কোড আর মোবাইল নম্বর দিন।", "Enter your order code and mobile number.")
        : e.message);
    }
    setBusy(false);
  }

  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("order") || "";
    let saved: any = {};
    try { saved = JSON.parse(localStorage.getItem("firoza-last-order") || sessionStorage.getItem("firoza-last-order") || "{}"); } catch {}
    const orderNumber = q || saved.orderNumber || "";
    const phone = saved.phone || "";
    if (orderNumber || phone) setForm({ orderNumber, phone });
    if (orderNumber) track(orderNumber, phone);
  }, []);

  const input = "w-full border rounded-xl px-4 py-2.5 outline-none focus:border-purple-500 bg-white";
  return (
    <div className="pt-6 max-w-4xl mx-auto px-1">
      <h1 className="text-3xl font-black mb-5 inline-flex items-center gap-2"><Package size={28} className="text-purple-600" aria-hidden="true" />{t("trackTitle")}</h1>
      <Reveal>
        <div className="bg-white rounded-3xl shadow-sm p-5 mb-5">
          <h2 className="font-black text-lg inline-flex items-center gap-1.5"><Search size={18} className="text-purple-600" aria-hidden="true" />{t("trackYourOrder")}</h2>
          <p className="text-sm text-slate-500 mt-1">{L("অর্ডার কোড (FSS-...) আর অর্ডারের মোবাইল নম্বর দিন। লগইন করা থাকলে শুধু কোড দিলেই হবে।", "Enter your order code (FSS-...) and the mobile number used in the order. Logged in? Order code alone is enough.")}</p>
          <form className="grid sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-3 mt-4"
            onSubmit={e => { e.preventDefault(); track(form.orderNumber, form.phone); }}>
            <input required placeholder={L("অর্ডার কোড (FSS-...)", "Order code (FSS-...)")} aria-label={L("অর্ডার কোড (FSS-...)", "Order code (FSS-...)")} value={form.orderNumber}
              onChange={e => setForm({ ...form, orderNumber: e.target.value })} className={input} />
            <input type="tel" inputMode="tel" placeholder={t("mobileNumber")} aria-label={t("mobileNumber")} value={form.phone}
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
            <p className="text-sm mt-2"><b className={order.paymentStatus === "Paid" ? "text-green-700" : "text-red-600"}>
              {paymentMethodLabel(order.paidMethod || order.paymentMethod, lang)} • {statusLabel(order.paymentStatus, lang)} • {L("পরিশোধিত", "Paid")} {taka(order.paidAmount ?? 0)} • {L("বাকি", "Due")} {taka(order.dueAmount ?? order.total)}
            </b></p>
            {(order.address?.area || order.address?.district || order.maskedPhone) && (
              <p className="text-sm text-slate-500 mt-1 inline-flex items-center gap-1.5">
                <MapPin size={15} aria-hidden="true" />
                {[order.address?.area, order.address?.district].filter(Boolean).join(", ")}{order.maskedPhone ? ` • ${order.maskedPhone}` : ""}
              </p>
            )}
            <div className="flex flex-wrap gap-2 mt-4">
              {WA && <a href={`https://wa.me/${WA}?text=${encodeURIComponent(`Assalamu Alaikum! Order ${order.orderNumber} somporke jante chai.`)}`} target="_blank" rel="noopener noreferrer" className="bg-[#15803d] text-white font-black text-sm px-4 min-h-10 inline-flex items-center rounded-full">WhatsApp</a>}
              {CALL && <a href={`tel:${CALL}`} className="grad text-white font-black text-sm px-4 min-h-10 rounded-full inline-flex items-center gap-1.5"><Phone size={15} aria-hidden="true" />{t("callNow")}</a>}
              <Link href="/orders" className="border-2 border-purple-200 text-purple-700 font-bold text-sm px-4 min-h-10 inline-flex items-center rounded-full">{L("আমার অর্ডার", "My Orders")}</Link>
            </div>
          </div>
        </Reveal>
      )}
      <p className="text-center text-sm text-slate-500">
        <Link href="/shop" className="text-purple-700 font-bold inline-flex items-center gap-1">{t("continueShopping")}<ArrowRight size={15} aria-hidden="true" /></Link>
      </p>
    </div>
  );
}

// King 2026-12-24: order code tracking live on Vercel too.
