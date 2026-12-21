"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Reveal } from "@/components/Shell";
import { api, taka } from "@/lib/api";
import { downloadCustomerCsv, printAllCustomersPdf, printCustomerPdf } from "@/lib/customerSheet";

export default function Customers() {
  const [rows, setRows] = useState<any[] | null>(null);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  useEffect(() => {
    const id = setTimeout(() => {
      api("/api/admin/customers" + (q ? "?search=" + encodeURIComponent(q) : ""))
        .then(d => setRows(d.data)).catch(e => setMsg(e.message));
    }, q ? 300 : 0);
    return () => clearTimeout(id);
  }, [q]);
  return (
    <div>
      <h1 className="text-2xl sm:text-3xl font-black mb-1">কাস্টমারসমূহ / Customers 👥</h1>
      <p className="text-sm text-slate-500 mb-4">রেজিস্ট্রেশনে যা যা দিয়েছে সব দেখুন — নাম, ইমেইল, মোবাইল, এলাকা, ঠিকানা, অর্ডার ও বাকি। কাস্টমারকে সাহায্য করতে নামে চাপুন।</p>
      <div className="flex flex-wrap gap-2 mb-5">
        <button onClick={() => downloadCustomerCsv("/api/admin/customers/export.csv" + (q ? "?search=" + encodeURIComponent(q) : ""), "firoza-customers-info-sheet.csv").catch(e => setMsg(e.message))}
          className="grad text-white font-bold px-4 py-2 rounded-full text-sm">⬇️ সব কাস্টমার CSV</button>
        <button onClick={() => printAllCustomersPdf(q).catch(e => setMsg(e.message))}
          className="bg-white border-2 border-purple-200 text-purple-700 font-bold px-4 py-2 rounded-full text-sm">📄 সব কাস্টমার PDF</button>
        <span className="text-xs text-slate-400 self-center">PDF চাপলে print window খুলবে — সেখান থেকে Save as PDF করুন</span>
      </div>
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="নাম / ইমেইল / মোবাইল / এলাকা খুঁজুন"
        className="w-full border-2 border-purple-200 rounded-full px-5 py-2.5 mb-4 bg-white outline-none focus:border-purple-500" />
      {msg && <p className="bg-red-50 text-red-600 rounded-xl p-3 mb-3 text-sm">{msg}</p>}
      {!rows && !msg && <div className="bg-white rounded-3xl h-40 animate-pulse" />}
      <div className="grid md:grid-cols-2 gap-3">
        {(rows || []).map((c, i) => (
          <Reveal key={c.key} delay={(i % 5) * 0.04}>
            <div className="bg-white rounded-3xl shadow-sm p-4 hover:shadow-md transition h-full">
              <Link href={`/customers/${encodeURIComponent(c.key)}`} className="block">
              <div className="flex gap-3 items-start">
                {c.avatar
                  ? <img src={c.avatar} alt="" className="w-14 h-14 rounded-full object-cover shrink-0" />
                  : <span className="w-14 h-14 rounded-full grad text-white text-xl font-black flex items-center justify-center shrink-0">{(c.name || "?")[0]}</span>}
                <div className="min-w-0 flex-1">
                  <b className="block truncate">{c.name} {c.isGuest && <span className="text-xs bg-green-100 text-green-700 font-bold px-2 py-0.5 rounded-full">Guest</span>}</b>
                  <p className="text-sm text-slate-500 break-words">📱 {c.phone || "—"}{c.email ? ` • ✉️ ${c.email}` : ""}</p>
                  <p className="text-sm text-slate-500 break-words">📍 {c.area || "এলাকা দেওয়া নেই"}{c.address ? ` • ${c.address}` : ""}</p>
                  <p className="text-xs text-slate-400 mt-1">
                    {c.emailVerified ? "✅ ইমেইল যাচাই" : "ইমেইল যাচাই হয়নি"} • {c.phoneVerified ? "✅ মোবাইল যাচাই" : "মোবাইল যাচাই হয়নি"}
                    {c.registeredAt ? ` • যোগ: ${new Date(c.registeredAt).toLocaleDateString()}` : ""}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm mt-3 border-t pt-3">
                <span>🧾 {c.orders} অর্ডার</span>
                <span className="font-bold">মোট {taka(c.total)}</span>
                <span className="text-green-700 font-bold">Paid {taka(c.paid)}</span>
                <span className="text-red-600 font-bold">Due {taka(c.due + c.unpaid)}</span>
                <span className="ml-auto text-purple-700 font-black">বিস্তারিত →</span>
              </div>
              </Link>
              <div className="flex gap-2 mt-3">
                <button onClick={() => downloadCustomerCsv(`/api/admin/customers/${encodeURIComponent(c.key)}/export.csv`, "firoza-customer-info-sheet.csv").catch(e => setMsg(e.message))}
                  className="bg-purple-50 text-purple-700 font-bold px-3 py-1.5 rounded-full text-xs">⬇️ তথ্য শিট CSV</button>
                <button onClick={() => printCustomerPdf(c.key).catch(e => setMsg(e.message))}
                  className="bg-purple-50 text-purple-700 font-bold px-3 py-1.5 rounded-full text-xs">📄 তথ্য শিট PDF</button>
              </div>
            </div>
          </Reveal>
        ))}
      </div>
      {rows && rows.length === 0 && <p className="bg-white rounded-3xl p-8 text-center text-slate-400">কাস্টমার পাওয়া যায়নি</p>}
    </div>
  );
}
