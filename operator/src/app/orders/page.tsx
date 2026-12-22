"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Reveal } from "@/components/Shell";
import { api, taka } from "@/lib/api";
import { useLang, type TKey } from "@/lib/i18n";
import { SlipModal } from "@/components/Slip";
import { PaymentLogo } from "@/components/PaymentLogo";
import { enqueueCallAudit } from "@/lib/callQueue";
const STATUSES = ["Pending", "Confirmed", "Processing", "Packed", "Shipped", "Delivered", "Cancelled", "ReturnRequested", "Returned", "Refunded"];
export default function AdminOrders() {
  const { t, lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  // Status/payment values sent to the server stay English; only labels translate.
  const statusLabel = (s: string) => (STATUSES.includes(s) ? t(`status.${s}` as TKey) : s);
  const payLabel = (s: string) => (["Paid", "Due", "Unpaid", "Pending", "Failed", "Refunded"].includes(s) ? t(`pay.${s}` as TKey) : s);
  const [orders, setOrders] = useState<any[]>([]);
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [msg, setMsg] = useState("");
  const [slip, setSlip] = useState<any>(null);
  const [paidInputs, setPaidInputs] = useState<any>({});
  const load = () => {
    const qs = new URLSearchParams();
    if (filter) qs.set("status", filter);
    if (search.trim()) qs.set("search", search.trim());
    api("/api/admin/orders" + (qs.toString() ? "?" + qs.toString() : "")).then(d => setOrders(d.data)).catch(e => setMsg(e.message));
  };
  useEffect(() => { const q = new URLSearchParams(window.location.search).get("search"); if (q) setSearch(q); }, []);
  useEffect(() => { const id = setTimeout(load, 250); return () => clearTimeout(id); }, [filter, search]);
  return (
    <div>
      <div className="flex flex-wrap gap-3 items-center mb-4">
        <h1 className="text-2xl sm:text-3xl font-black">{t("orders.title")}</h1>
        <input value={search} onChange={e => setSearch(e.target.value)} placeholder={L("🔍 অর্ডার নম্বর…", "🔍 Order no…")}
          className="border-2 border-purple-200 rounded-full px-4 py-3 bg-white text-base min-w-0 flex-1 sm:flex-none sm:w-64" />
      </div>
      {/* King: user-friendly — big status chips instead of a dropdown */}
      <div className="flex gap-2 overflow-x-auto pb-2 -mx-1 px-1 mb-2" style={{ scrollbarWidth: "none" }}>
        {["", ...STATUSES].map(st => (
          <button key={st || "all"} onClick={() => setFilter(st)}
            className={`shrink-0 px-4 py-2.5 rounded-full font-black text-sm border-2 ${filter === st ? "grad text-white border-transparent shadow" : "bg-white border-purple-100 text-slate-600"}`}>
            {st === "" ? `📋 ${t("orders.allStatuses")}` : `${st === "Pending" ? "🔔 " : st === "Delivered" ? "✅ " : st === "Cancelled" ? "❌ " : ""}${statusLabel(st)}`}
          </button>
        ))}
      </div>
      <p className="text-xs text-slate-400 mb-3">🔒 {L("কাস্টমারের নাম, ঠিকানা ও অর্ডার নম্বর পরিষ্কার; মোবাইল/ইমেইলে **** থাকবে। অর্ডার পাঠানো (Shipped) হলেই কল বাটন আসবে — SIM থেকে কল, offline-ও চলবে।", "Customer name, address and order number are clear; phone/email stay masked ****. The call button appears only while Shipped — SIM dialer, works offline.")}</p>
      {msg && <p className="bg-red-50 text-red-600 rounded-xl p-3 mb-3 text-sm">{msg}</p>}
      <div className="space-y-3">
        {orders.map((o, i) => (
          <Reveal key={o._id} delay={(i % 5) * 0.04}>
            <div className="bg-white rounded-3xl shadow-sm p-4">
              <div className="flex flex-wrap gap-2 items-center">
                <b>{o.orderNumber}</b>
                <Link href={`/customers/${encodeURIComponent(o.customerKey || o.user?._id || o.orderNumber)}`} className="text-sm text-purple-700 font-bold hover:underline">{o.user?.name || o.guestName || o.address?.fullName} • {o.user?.phone || o.user?.email || o.guestPhone || o.address?.phone}</Link>
                {o.isGuest && <span className="text-xs bg-green-100 text-green-700 font-bold px-2 py-1 rounded-full">{t("orders.guest")}</span>}
                <span className="inline-flex items-center gap-2 bg-purple-50 rounded-full pl-1 pr-2 py-0.5"><PaymentLogo method={o.paymentMethod} height={26} /><span className="text-xs text-purple-700 font-black">{o.paymentMethod} • {payLabel(o.paymentStatus)}</span></span>
                <b className="ml-auto text-purple-700">{taka(o.total)}</b>
              </div>
              <p className="text-sm text-slate-600 mt-1 break-words">{o.items.map((x: any) => `${x.name} ×${x.quantity}`).join(", ")}</p>
              <p className="text-sm text-slate-700 font-bold break-words mt-1">📍 {o.address?.fullName || o.user?.name || o.guestName} • {[o.address?.details || o.address?.address, o.address?.house, o.address?.road, o.address?.flat, o.address?.area, o.address?.upazila, o.address?.district, o.address?.division, o.address?.postalCode].filter(Boolean).join(", ")}</p>
              <p className="text-xs text-slate-400">{new Date(o.createdAt).toLocaleString()}</p>
              <div className="flex flex-wrap gap-2 mt-3 items-center">
                {(() => {
                  const NEXT: Record<string, [string, string, string]> = {
                    Pending: ["Confirmed", "✅ অর্ডার গ্রহণ করুন", "✅ Accept order"],
                    Confirmed: ["Processing", "📦 প্যাকিং শুরু করুন", "📦 Start packing"],
                    Processing: ["Packed", "📦 প্যাক হয়ে গেছে", "📦 Packed"],
                    Packed: ["Shipped", "🚚 পাঠিয়ে দিয়েছি", "🚚 Shipped"],
                    Shipped: ["Delivered", "🎉 ডেলিভারি হয়েছে", "🎉 Delivered"],
                  };
                  const nx = NEXT[o.status];
                  if (!nx) return null;
                  return (
                    <button onClick={() => api(`/api/admin/orders/${o._id}/status`, { method: "PATCH", body: JSON.stringify({ status: nx[0] }) }).then(load).catch(err => setMsg(err.message))}
                      className="grad text-white font-black text-sm px-5 py-2.5 rounded-full shadow whitespace-nowrap shrink-0">
                      {L(nx[1], nx[2])} →
                    </button>
                  );
                })()}
                {o.status === "Shipped" && o.callPhone && (
                  <a href={`tel:${o.callPhone}`} onClick={() => enqueueCallAudit(o._id)}
                    className="bg-green-600 text-white font-black text-sm px-5 py-2.5 rounded-full shadow whitespace-nowrap shrink-0">
                    📞 {L("কাস্টমারকে কল করুন", "Call customer")}
                  </a>
                )}
                <span className="text-sm font-medium">{t("orders.status")}</span>
                <select value={o.status} onChange={e => api(`/api/admin/orders/${o._id}/status`, { method: "PATCH", body: JSON.stringify({ status: e.target.value }) }).then(load).catch(err => setMsg(err.message))}
                  className="border-2 border-purple-200 rounded-full px-3 py-1.5 font-bold text-sm bg-white max-w-full min-w-0">
                  {STATUSES.map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
                </select>
                <span className="text-sm font-medium">{L("পেমেন্ট:", "Payment:")}</span>
                <select value={o.paymentStatus}
                  onChange={e => api(`/api/admin/orders/${o._id}/payment`, { method: "PATCH", body: JSON.stringify({ paymentStatus: e.target.value, paidAmount: paidInputs[o._id] !== undefined ? Number(paidInputs[o._id]) : undefined }) })
                    .then(d => { setSlip(d.slip); load(); }).catch(err => setMsg(err.message))}
                  className={`border-2 rounded-full px-3 py-1.5 font-black text-sm bg-white ${o.paymentStatus === "Paid" ? "border-green-400 text-green-700" : "border-red-300 text-red-600"}`}>
                  {!["Due", "Paid"].includes(o.paymentStatus) && <option value={o.paymentStatus}>{payLabel(o.paymentStatus)}</option>}
                  <option value="Due">🔴 {t("pay.Due")}</option>
                  <option value="Paid">✅ {t("pay.Paid")}</option>
                  <option value="Unpaid">{t("pay.Unpaid")}</option>
                  <option value="Pending">{t("pay.Pending")}</option>
                </select>
                <input type="number" min="0" placeholder={L("পরিশোধিত ৳", "Paid ৳")} value={paidInputs[o._id] ?? (o.paidAmount ?? "")}
                  onChange={e => setPaidInputs({ ...paidInputs, [o._id]: e.target.value })}
                  className="border rounded-full px-3 py-1.5 text-sm w-24" /><button className="bg-purple-100 text-purple-700 font-black text-xs px-3 py-1.5 rounded-full" onClick={() => api(`/api/admin/orders/${o._id}/payment`, { method: "PATCH", body: JSON.stringify({ paymentStatus: Number(paidInputs[o._id] ?? o.paidAmount ?? 0) >= o.total ? "Paid" : "Due", paidAmount: Number(paidInputs[o._id] ?? o.paidAmount ?? 0) }) }).then(() => load()).catch((e: any) => alert(e.message))}>💾 {L("সেভ", "Save")}</button>
                <span className="text-xs font-bold">{t("pay.Paid")} {taka(o.paidAmount ?? (o.paymentStatus === "Paid" ? o.total : 0))} • <span className="text-red-600">{t("pay.Due")} {taka(o.dueAmount ?? (o.paymentStatus === "Paid" ? 0 : o.total))}</span></span>
                <button onClick={() => setSlip(o)} className="grad text-white font-bold text-sm px-4 py-1.5 rounded-full whitespace-nowrap shrink-0">🧾 {L("স্লিপ", "Slip")}</button>
                {!["Cancelled", "Delivered", "Returned", "Refunded"].includes(o.status) && (
                  <button onClick={() => {
                    if (!window.confirm(L(`অর্ডার ${o.orderNumber} বাতিল করবেন? মজুদ ফেরত যাবে, কাস্টমার ইমেইল পাবে।`, `Cancel order ${o.orderNumber}? Stock will be returned and the customer will get an email.`))) return;
                    api(`/api/admin/orders/${o._id}/status`, { method: "PATCH", body: JSON.stringify({ status: "Cancelled" }) })
                      .then(() => { setMsg(L(`✅ অর্ডার ${o.orderNumber} বাতিল হয়েছে — মজুদ ফেরত, ইমেইল পাঠানো হয়েছে`, `✅ Order ${o.orderNumber} cancelled — stock returned, email sent`)); load(); })
                      .catch(err => setMsg(err.message));
                  }} className="bg-red-600 text-white font-black text-sm px-4 py-1.5 rounded-full whitespace-nowrap shrink-0">❌ {L("অর্ডার বাতিল", "Cancel Order")}</button>
                )}
              </div>
            </div>
          </Reveal>
        ))}
        {orders.length === 0 && <p className="bg-white rounded-3xl p-8 text-center text-slate-400">{t("orders.empty")}</p>}
      </div>
      {slip && <SlipModal order={slip} onClose={() => setSlip(null)} />}
    </div>
  );
}
