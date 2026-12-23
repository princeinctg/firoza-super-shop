"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Reveal } from "@/components/Shell";
import { api, taka } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import AppIcon from "@/components/AppIcon";

export default function Customers() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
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
      <h1 className="flex items-center gap-2 text-2xl sm:text-3xl font-black mb-1"><AppIcon kind="users" size={27} className="text-purple-600" />{L("কাস্টমারসমূহ", "Customers")}</h1>
      <p className="text-sm text-slate-500 mb-4">{L("কাস্টমারের নাম ও ঠিকানা পরিষ্কার দেখা যাবে; মোবাইল/ইমেইলের মাঝখানে **** থাকবে। এলাকা, ঠিকানা, অর্ডার ও বাকি দেখতে নামে চাপুন।", "Customer name and address are clear; phone/email middle is masked with ****. Tap a name for area, address, orders and due.")}</p>
      <p className="flex items-start gap-2 bg-amber-50 text-amber-800 rounded-2xl p-3 mb-5 text-sm font-bold"><AppIcon kind="lock" size={16} className="mt-0.5" /> {L("কাস্টমারের তথ্য ডাউনলোড শুধু অ্যাডমিনের জন্য। স্ক্রিনশট/প্রিন্টের চেষ্টা অ্যাডমিনকে জানানো হবে।", "Customer info downloads are admin-only. Screenshot/print attempts are reported to admin.")}</p>
      <input value={q} onChange={e => setQ(e.target.value)} placeholder={L("নাম / এলাকা খুঁজুন", "Search name / area")}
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
                  <b className="block truncate">{c.name} {c.isGuest && <span className="text-xs bg-green-100 text-green-700 font-bold px-2 py-0.5 rounded-full">{L("অতিথি", "Guest")}</span>}</b>
                  <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-slate-500 break-words"><AppIcon kind="phone" size={14} /> {c.phone || "—"}{c.email ? <span className="inline-flex items-center gap-1.5">• <AppIcon kind="mail" size={14} /> {c.email}</span> : ""}</p>
                  <p className="flex items-start gap-1.5 text-sm text-slate-500 break-words"><AppIcon kind="pin" size={14} className="mt-0.5" /> {c.area || L("এলাকা দেওয়া নেই", "No area given")}{c.address ? ` • ${c.address}` : ""}</p>
                  <p className="text-xs text-slate-400 mt-1">
                    {c.emailVerified ? L("ইমেইল যাচাই হয়েছে", "Email verified") : L("ইমেইল যাচাই হয়নি", "Email not verified")} • {c.phoneVerified ? L("মোবাইল যাচাই হয়েছে", "Mobile verified") : L("মোবাইল যাচাই হয়নি", "Mobile not verified")}
                    {c.registeredAt ? ` • ${L("যোগ", "Joined")}: ${new Date(c.registeredAt).toLocaleDateString()}` : ""}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm mt-3 border-t pt-3">
                <span className="inline-flex items-center gap-1.5"><AppIcon kind="receipt" size={15} className="text-purple-600" /> {c.orders} {L("অর্ডার", "orders")}</span>
                <span className="text-amber-600 font-bold">{L("অপেক্ষমাণ", "Pending")} {c.pendingOrders || 0}</span>
                <span className="text-green-700 font-bold">{L("Paid অর্ডার", "Paid orders")} {c.paidOrders || 0}</span>
                <span className="text-amber-700 font-bold">{L("Unpaid অর্ডার", "Unpaid orders")} {c.unpaidOrders || 0}</span>
                <span className="text-red-600 font-bold">{L("Due অর্ডার", "Due orders")} {c.dueOrders || 0}</span>
                <span className="font-bold">{L("মোট", "Total")} {taka(c.total)}</span>
                <span className="text-green-700 font-bold">{L("পরিশোধিত", "Paid")} {taka(c.paid)}</span>
                <span className="text-red-600 font-bold">{L("বাকি", "Due")} {taka((c.due || 0) + (c.unpaid || 0))}</span>
                <span className="ml-auto inline-flex items-center gap-1 text-purple-700 font-black">{L("বিস্তারিত", "Details")} <AppIcon kind="next" size={14} /></span>
              </div>
              </Link>
            </div>
          </Reveal>
        ))}
      </div>
      {rows && rows.length === 0 && <p className="bg-white rounded-3xl p-8 text-center text-slate-400">{L("কাস্টমার পাওয়া যায়নি", "No customers found")}</p>}
    </div>
  );
}
