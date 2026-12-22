"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Reveal } from "@/components/Shell";
import { api, taka, isOperator } from "@/lib/api";
import { SlipModal } from "@/components/Slip";
import { PaymentLogo } from "@/components/PaymentLogo";
import { downloadCustomerCsv, printCustomerPdf } from "@/lib/customerSheet";
import { useLang, type TKey } from "@/lib/i18n";
import { CopyNumber, CopyEmail } from "@/components/CopyNumber";

const addrLine = (a: any) => [a?.details || a?.address, a?.house, a?.road, a?.flat, a?.area, a?.upazila, a?.district, a?.division, a?.postalCode]
  .filter(Boolean).join(", ");

export default function CustomerDetail() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const statusLabel = (s: string) => (["Pending","Confirmed","Processing","Packed","Shipped","Delivered","Cancelled","ReturnRequested","Returned","Refunded"].includes(s) ? t(`status.${s}` as TKey) : s);
  const payLabel = (s: string) => (["Paid","Due","Unpaid","Pending","Failed","Refunded"].includes(s) ? t(`pay.${s}` as TKey) : s);
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [slip, setSlip] = useState<any>(null);
  useEffect(() => {
    api(`/api/admin/customers/${encodeURIComponent(String(id))}`)
      .then(r => setD(r.data)).catch(e => setMsg(e.message));
  }, [id]);
  if (msg) return <div className="bg-white rounded-3xl p-8 text-center text-red-600">{msg}<br /><Link className="text-purple-700 font-bold" href="/customers">← {L("কাস্টমার তালিকা", "Customer list")}</Link></div>;
  if (!d) return <div className="bg-white rounded-3xl h-40 animate-pulse" />;
  const c = d.customer, s = d.summary;
  const wa = c.phone ? `https://wa.me/880${String(c.phone).replace(/\D/g, "").replace(/^880/, "").replace(/^0/, "")}` : "";
  const info: [string, any][] = [
    [L("নাম", "Name"), c.name], [L("ইমেইল", "Email"), c.email || L("দেওয়া নেই", "Not given")],
    [L("মোবাইল", "Phone"), c.phone || L("দেওয়া নেই", "Not given")], [L("এলাকা", "Area"), c.area || L("দেওয়া নেই", "Not given")],
    [L("ঠিকানা", "Address"), c.address || L("দেওয়া নেই", "Not given")],
    [L("অ্যাকাউন্ট", "Account"), c.isGuest ? L("অতিথি (প্রবেশ ছাড়া অর্ডার)", "Guest (ordered without login)") : L("নিবন্ধিত", "Registered")],
    [L("ইমেইল যাচাই", "Email verified"), c.emailVerified ? L("✅ হয়েছে", "✅ Yes") : L("হয়নি", "No")],
    [L("মোবাইল যাচাই", "Mobile verified"), c.phoneVerified ? L("✅ হয়েছে", "✅ Yes") : L("হয়নি", "No")],
    [L("যোগ দিয়েছে", "Joined"), c.registeredAt ? new Date(c.registeredAt).toLocaleString() : "—"],
    [L("সর্বশেষ অর্ডার", "Last order"), s.lastOrderAt ? new Date(s.lastOrderAt).toLocaleString() : L("অর্ডার নেই", "No orders")],
    [L("পছন্দের তালিকা", "Wishlist"), L(`${c.wishlistCount || 0}টি পণ্য`, `${c.wishlistCount || 0} products`)],
  ];
  return (
    <div>
      <Link href="/customers" className="text-purple-700 font-bold text-sm">← {L("সব কাস্টমার", "All customers")}</Link>
      <Reveal><div className="bg-white rounded-3xl shadow-sm p-4 sm:p-5 mt-3">
        <div className="flex gap-3 sm:gap-4 items-start">
          {c.avatar
            ? <img src={c.avatar} alt="" className="w-14 h-14 sm:w-20 sm:h-20 rounded-full object-cover shrink-0" />
            : <span className="w-14 h-14 sm:w-20 sm:h-20 rounded-full grad text-white text-xl sm:text-3xl font-black flex items-center justify-center shrink-0">{(c.name || "?")[0]}</span>}
          <div className="min-w-0 flex-1">
            <h1 className="text-xl sm:text-3xl font-black leading-tight break-words">{c.name}</h1>
            <div className="mt-1.5 space-y-1 text-sm leading-snug">
              <p className="text-slate-600 flex items-start gap-1.5"><span className="shrink-0">✉️</span><span className="min-w-0 [overflow-wrap:anywhere]">{c.email || L("ইমেইল দেওয়া নেই", "No email given")}</span><CopyEmail email={c.email} compact /></p>
              <p className="text-slate-500 flex items-start gap-1.5"><span className="shrink-0">📱</span><span className="min-w-0 break-words">{c.phone || "—"}</span></p>
              <p className="text-slate-500 flex items-start gap-1.5"><span className="shrink-0">📍</span><span className="min-w-0 break-words">{[c.area, c.address].filter(Boolean).join(" • ") || L("ঠিকানা দেওয়া নেই", "No address given")}</span></p>
            </div>
          </div>
          </div>
        <div className="grid grid-cols-2 gap-2 mt-4 [&>*]:justify-center [&>*]:text-center [&>*]:min-h-[52px] [&>*]:flex [&>*]:items-center [&>*]:rounded-2xl [&>*]:px-2 [&>*]:w-full">
            <CopyNumber phone={c.phone} />
            {c.phone && <a href={`tel:${c.phone}`} className="grad text-white font-bold px-4 py-3 rounded-full text-sm font-black">📞 {L("কল করুন", "Call")}</a>}
            {wa && <a href={wa} target="_blank" rel="noreferrer" className="bg-green-600 text-white font-bold px-4 py-3 rounded-full text-sm font-black">💬 WhatsApp</a>}
            {c.email && <a href={`mailto:${c.email}`} className="bg-purple-50 text-purple-700 font-bold px-4 py-2 rounded-full text-sm">✉️ {L("ইমেইল", "Email")}</a>}
            {!isOperator() && <><button onClick={() => downloadCustomerCsv(`/api/admin/customers/${encodeURIComponent(String(id))}/export.csv`, "firoza-customer-info-sheet.csv").catch(e => setMsg(e.message))}
              className="grad text-white font-bold px-4 py-2 rounded-full text-sm">⬇️ {L("তথ্য শিট CSV", "Info Sheet CSV")}</button>
            <button onClick={() => printCustomerPdf(String(id), d).catch(e => setMsg(e.message))}
              className="bg-white border-2 border-purple-200 text-purple-700 font-bold px-4 py-2 rounded-full text-sm">📄 {L("তথ্য শিট PDF", "Info Sheet PDF")}</button></>}
          </div>
      </div></Reveal>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 my-4">
        {[[L("মোট কেনাকাটা", "Total purchases"), taka(s.total), "text-purple-700"], [`${L("পরিশোধিত", "Paid")} (${s.paidPercent}%)`, taka(s.paid), "text-green-700"],
          [`${L("বাকি", "Due")} (${s.duePercent}%)`, taka(s.due), "text-red-600"], [L("অপরিশোধিত", "Unpaid"), taka(s.unpaid), "text-amber-600"]].map(([label, val, cls]) => (
          <div key={label} className="bg-white rounded-3xl shadow-sm p-4 h-full flex flex-col justify-between">
            <p className="text-xs text-slate-500 font-bold">{label}</p>
            <p className={`text-xl sm:text-2xl font-black mt-1 ${cls}`}>{val}</p>
          </div>))}
      </div>

      <div className="grid lg:grid-cols-2 gap-4 mb-4">
        <Reveal><div className="bg-white rounded-3xl shadow-sm p-5 h-full">
          <h2 className="font-black text-lg mb-3">{L("রেজিস্ট্রেশনের তথ্য", "Registration info")}</h2>
          <dl className="space-y-2 text-sm">
            {info.map(([k, v]) => (
              <div key={k} className="flex gap-3 border-b last:border-0 pb-2">
                <dt className="text-slate-500 font-bold w-24 sm:w-32 shrink-0">{k}</dt>
                <dd className="font-medium break-words min-w-0">{v}</dd>
              </div>))}
          </dl>
          <p className="text-xs text-slate-400 mt-3">{L("🔒 পাসওয়ার্ড ও OTP কখনো দেখানো হয় না — কাস্টমার ভুলে গেলে তাকে নতুন করে ঠিক করতে বলুন।", "🔒 Passwords and OTPs are never shown — if the customer forgets, ask them to reset it.")}</p>
        </div></Reveal>
        <Reveal delay={0.08}><div className="bg-white rounded-3xl shadow-sm p-5 h-full">
          <h2 className="font-black text-lg mb-3">{L("ঠিকানাসমূহ", "Addresses")} ({c.addresses?.length || 0})</h2>
          <div className="space-y-3">
            {(c.addresses || []).map((a: any, i: number) => (
              <div key={i} className="bg-purple-50 rounded-2xl p-3 text-sm">
                <b>{a.label || L("ঠিকানা", "Address")} {a.isDefault ? L("⭐ মূল ঠিকানা", "⭐ Default") : ""}</b>
                <p className="break-words flex flex-wrap items-center gap-2"><span>{a.fullName || c.name} • {a.phone || c.phone}</span><CopyNumber phone={a.phone || c.phone} compact /></p>
                <p className="text-slate-600 break-words">{addrLine(a) || "—"}</p>
                {a.instructions && <p className="text-slate-500 break-words">📝 {a.instructions}</p>}
              </div>))}
            {!c.addresses?.length && <p className="text-slate-400 text-sm">{L("কোনো ঠিকানা দেওয়া নেই", "No address given")}</p>}
          </div>
          {!!c.wishlist?.length && <>
            <h3 className="font-black mt-5 mb-2">{L("পছন্দের তালিকা", "Wishlist")}</h3>
            <ul className="text-sm space-y-1">{c.wishlist.map((w: any) => <li key={w.id}>❤️ {w.name} — {taka(w.price)}</li>)}</ul>
          </>}
        </div></Reveal>
      </div>

      <h2 className="font-black text-xl mb-3">{L("অর্ডারের ইতিহাস", "Order history")} ({d.orders.length})</h2>
      <div className="space-y-3">
        {d.orders.map((o: any, i: number) => (
          <Reveal key={o._id} delay={(i % 5) * 0.04}><div className="bg-white rounded-3xl shadow-sm p-4">
            <div className="flex flex-wrap gap-2 items-center">
              <b>{o.orderNumber}</b>
              <span className="text-xs bg-purple-50 text-purple-700 font-bold px-2 py-1 rounded-full">{statusLabel(o.status)}</span>
              <span className={`inline-flex items-center gap-2 rounded-full pl-1 pr-2 py-0.5 ${o.paymentStatus === "Paid" ? "bg-green-100" : "bg-red-50"}`}>
                <PaymentLogo method={o.paymentMethod} height={26} />
                <span className={`text-xs font-black ${o.paymentStatus === "Paid" ? "text-green-700" : "text-red-600"}`}>{o.paymentMethod} • {payLabel(o.paymentStatus)}</span></span>
              <b className="ml-auto text-purple-700">{taka(o.total)}</b>
            </div>
            <p className="text-sm text-slate-600 mt-1 break-words">{o.items.map((x: any) => `${x.name} ×${x.quantity}`).join(", ")}</p>
            <p className="text-xs text-slate-400 break-words">📍 {addrLine(o.address)} • {new Date(o.createdAt).toLocaleString()}</p>
            <p className="text-sm mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="text-green-700 font-bold">{L("পরিশোধিত", "Paid")} {taka(o.paidAmount)}</span>
              <span className="text-red-600 font-bold">{L("বাকি", "Due")} {taka(o.dueAmount)}</span>
              <button onClick={() => setSlip(o)} className="grad text-white font-bold text-sm px-4 py-1.5 rounded-full">🧾 {L("স্লিপ", "Slip")}</button>
            </p>
          </div></Reveal>
        ))}
        {d.orders.length === 0 && <p className="bg-white rounded-3xl p-8 text-center text-slate-400">{L("এখনো অর্ডার করেনি", "No orders yet")}</p>}
      </div>

      {!!d.returns?.length && <>
        <h2 className="font-black text-xl mt-6 mb-3">{L("ফেরত", "Returns")} ({d.returns.length})</h2>
        <div className="space-y-2">{d.returns.map((r: any) => (
          <div key={r.id} className="bg-white rounded-2xl shadow-sm p-4 text-sm">
            <b>{r.orderNumber}</b> • {r.product} ×{r.quantity} • {statusLabel(r.status)} ({r.condition})
            {r.reason ? ` • ${r.reason}` : ""} • {new Date(r.createdAt).toLocaleDateString()}
          </div>))}</div>
      </>}
      {slip && <SlipModal order={slip} onClose={() => setSlip(null)} />}
    </div>
  );
}
