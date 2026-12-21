"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Reveal } from "@/components/Shell";
import { api, taka } from "@/lib/api";
import { SlipModal } from "@/components/Slip";
import { PaymentLogo } from "@/components/PaymentLogo";
import { downloadCustomerCsv, printCustomerPdf } from "@/lib/customerSheet";

const addrLine = (a: any) => [a?.details || a?.address, a?.house, a?.road, a?.flat, a?.area, a?.upazila, a?.district, a?.division, a?.postalCode]
  .filter(Boolean).join(", ");

export default function CustomerDetail() {
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [slip, setSlip] = useState<any>(null);
  useEffect(() => {
    api(`/api/admin/customers/${encodeURIComponent(String(id))}`)
      .then(r => setD(r.data)).catch(e => setMsg(e.message));
  }, [id]);
  if (msg) return <div className="bg-white rounded-3xl p-8 text-center text-red-600">{msg}<br /><Link className="text-purple-700 font-bold" href="/customers">← কাস্টমার তালিকা</Link></div>;
  if (!d) return <div className="bg-white rounded-3xl h-40 animate-pulse" />;
  const c = d.customer, s = d.summary;
  const wa = c.phone ? `https://wa.me/880${String(c.phone).replace(/\D/g, "").replace(/^880/, "").replace(/^0/, "")}` : "";
  const info: [string, any][] = [
    ["নাম / Name", c.name], ["ইমেইল / Email", c.email || "দেওয়া নেই"],
    ["মোবাইল / Phone", c.phone || "দেওয়া নেই"], ["এলাকা / Area", c.area || "দেওয়া নেই"],
    ["অ্যাকাউন্ট", c.isGuest ? "Guest (লগইন ছাড়া অর্ডার)" : "Registered"],
    ["ইমেইল যাচাই", c.emailVerified ? "✅ হয়েছে" : "হয়নি"],
    ["মোবাইল যাচাই", c.phoneVerified ? "✅ হয়েছে" : "হয়নি"],
    ["যোগ দিয়েছে", c.registeredAt ? new Date(c.registeredAt).toLocaleString() : "—"],
    ["সর্বশেষ অর্ডার", s.lastOrderAt ? new Date(s.lastOrderAt).toLocaleString() : "অর্ডার নেই"],
    ["Wishlist", `${c.wishlistCount || 0}টি পণ্য`],
  ];
  return (
    <div>
      <Link href="/customers" className="text-purple-700 font-bold text-sm">← সব কাস্টমার</Link>
      <Reveal><div className="bg-white rounded-3xl shadow-sm p-5 mt-3">
        <div className="flex flex-wrap gap-4 items-center">
          {c.avatar
            ? <img src={c.avatar} alt="" className="w-24 h-24 rounded-full object-cover shrink-0" />
            : <span className="w-24 h-24 rounded-full grad text-white text-4xl font-black flex items-center justify-center shrink-0">{(c.name || "?")[0]}</span>}
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl sm:text-3xl font-black break-words">{c.name}</h1>
            <p className="text-slate-500 break-words">📱 {c.phone || "—"}{c.email ? ` • ✉️ ${c.email}` : ""}</p>
            <p className="text-slate-500 break-words">📍 {c.area || "এলাকা দেওয়া নেই"}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {c.phone && <a href={`tel:${c.phone}`} className="grad text-white font-bold px-4 py-2 rounded-full text-sm">📞 কল করুন</a>}
            {wa && <a href={wa} target="_blank" rel="noreferrer" className="bg-green-600 text-white font-bold px-4 py-2 rounded-full text-sm">💬 WhatsApp</a>}
            {c.email && <a href={`mailto:${c.email}`} className="bg-purple-50 text-purple-700 font-bold px-4 py-2 rounded-full text-sm">✉️ ইমেইল</a>}
            <button onClick={() => downloadCustomerCsv(`/api/admin/customers/${encodeURIComponent(String(id))}/export.csv`, "firoza-customer-info-sheet.csv").catch(e => setMsg(e.message))}
              className="grad text-white font-bold px-4 py-2 rounded-full text-sm">⬇️ তথ্য শিট CSV</button>
            <button onClick={() => printCustomerPdf(String(id), d).catch(e => setMsg(e.message))}
              className="bg-white border-2 border-purple-200 text-purple-700 font-bold px-4 py-2 rounded-full text-sm">📄 তথ্য শিট PDF</button>
          </div>
        </div>
      </div></Reveal>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 my-4">
        {[["মোট কেনাকাটা", taka(s.total), "text-purple-700"], [`Paid (${s.paidPercent}%)`, taka(s.paid), "text-green-700"],
          [`Due (${s.duePercent}%)`, taka(s.due), "text-red-600"], ["Unpaid", taka(s.unpaid), "text-amber-600"]].map(([label, val, cls]) => (
          <div key={label} className="bg-white rounded-3xl shadow-sm p-4">
            <p className="text-xs text-slate-500 font-bold">{label}</p>
            <p className={`text-xl sm:text-2xl font-black mt-1 ${cls}`}>{val}</p>
          </div>))}
      </div>

      <div className="grid lg:grid-cols-2 gap-4 mb-4">
        <Reveal><div className="bg-white rounded-3xl shadow-sm p-5 h-full">
          <h2 className="font-black text-lg mb-3">রেজিস্ট্রেশনের তথ্য</h2>
          <dl className="space-y-2 text-sm">
            {info.map(([k, v]) => (
              <div key={k} className="flex gap-3 border-b last:border-0 pb-2">
                <dt className="text-slate-500 font-bold w-32 shrink-0">{k}</dt>
                <dd className="font-medium break-words min-w-0">{v}</dd>
              </div>))}
          </dl>
          <p className="text-xs text-slate-400 mt-3">🔒 পাসওয়ার্ড ও OTP কখনো দেখানো হয় না — কাস্টমার ভুলে গেলে তাকে reset করতে বলুন।</p>
        </div></Reveal>
        <Reveal delay={0.08}><div className="bg-white rounded-3xl shadow-sm p-5 h-full">
          <h2 className="font-black text-lg mb-3">ঠিকানাসমূহ ({c.addresses?.length || 0})</h2>
          <div className="space-y-3">
            {(c.addresses || []).map((a: any, i: number) => (
              <div key={i} className="bg-purple-50 rounded-2xl p-3 text-sm">
                <b>{a.label || "ঠিকানা"} {a.isDefault ? "⭐ Default" : ""}</b>
                <p className="break-words">{a.fullName || c.name} • {a.phone || c.phone}</p>
                <p className="text-slate-600 break-words">{addrLine(a) || "—"}</p>
                {a.instructions && <p className="text-slate-500 break-words">📝 {a.instructions}</p>}
              </div>))}
            {!c.addresses?.length && <p className="text-slate-400 text-sm">কোনো ঠিকানা দেওয়া নেই</p>}
          </div>
          {!!c.wishlist?.length && <>
            <h3 className="font-black mt-5 mb-2">Wishlist</h3>
            <ul className="text-sm space-y-1">{c.wishlist.map((w: any) => <li key={w.id}>❤️ {w.name} — {taka(w.price)}</li>)}</ul>
          </>}
        </div></Reveal>
      </div>

      <h2 className="font-black text-xl mb-3">অর্ডারের ইতিহাস ({d.orders.length})</h2>
      <div className="space-y-3">
        {d.orders.map((o: any, i: number) => (
          <Reveal key={o._id} delay={(i % 5) * 0.04}><div className="bg-white rounded-3xl shadow-sm p-4">
            <div className="flex flex-wrap gap-2 items-center">
              <b>{o.orderNumber}</b>
              <span className="text-xs bg-purple-50 text-purple-700 font-bold px-2 py-1 rounded-full">{o.status}</span>
              <span className={`inline-flex items-center gap-2 rounded-full pl-1 pr-2 py-0.5 ${o.paymentStatus === "Paid" ? "bg-green-100" : "bg-red-50"}`}>
                <PaymentLogo method={o.paymentMethod} height={26} />
                <span className={`text-xs font-black ${o.paymentStatus === "Paid" ? "text-green-700" : "text-red-600"}`}>{o.paymentMethod} • {o.paymentStatus}</span></span>
              <b className="ml-auto text-purple-700">{taka(o.total)}</b>
            </div>
            <p className="text-sm text-slate-600 mt-1 break-words">{o.items.map((x: any) => `${x.name} ×${x.quantity}`).join(", ")}</p>
            <p className="text-xs text-slate-400 break-words">📍 {addrLine(o.address)} • {new Date(o.createdAt).toLocaleString()}</p>
            <p className="text-sm mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="text-green-700 font-bold">Paid {taka(o.paidAmount)}</span>
              <span className="text-red-600 font-bold">Due {taka(o.dueAmount)}</span>
              <button onClick={() => setSlip(o)} className="grad text-white font-bold text-sm px-4 py-1.5 rounded-full">🧾 স্লিপ</button>
            </p>
          </div></Reveal>
        ))}
        {d.orders.length === 0 && <p className="bg-white rounded-3xl p-8 text-center text-slate-400">এখনো অর্ডার করেনি</p>}
      </div>

      {!!d.returns?.length && <>
        <h2 className="font-black text-xl mt-6 mb-3">ফেরত / Return ({d.returns.length})</h2>
        <div className="space-y-2">{d.returns.map((r: any) => (
          <div key={r.id} className="bg-white rounded-2xl shadow-sm p-4 text-sm">
            <b>{r.orderNumber}</b> • {r.product} ×{r.quantity} • {r.status} ({r.condition})
            {r.reason ? ` • ${r.reason}` : ""} • {new Date(r.createdAt).toLocaleDateString()}
          </div>))}</div>
      </>}
      {slip && <SlipModal order={slip} onClose={() => setSlip(null)} />}
    </div>
  );
}
