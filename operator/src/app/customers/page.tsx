"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Reveal } from "@/components/Shell";
import { api, taka, fmtDate } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import AppIcon from "@/components/AppIcon";
import { optimizedImage } from "@/lib/image";
import { DeliveryNames } from "@/components/DeliveryNames";

export default function Customers() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [allRows, setAllRows] = useState<any[] | null>(null);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  // King search-speed: fetch once, filter locally. Name/area ONLY —
  // filtering masked phone/email would reopen the digit-oracle.
  useEffect(() => {
    api("/api/admin/customers").then(d => setAllRows(d.data)).catch(e => setMsg(e.message));
  }, []);
  const rows = allRows === null ? null : allRows.filter((c: any) =>
    !q.trim() || [c.name, c.area, `#${c.serial ?? ""}`, ...(c.orderNames || []).map((x: any) => x.name)].join(" ").toLowerCase()
      .includes(q.trim().toLowerCase()));
  return (
    <div>
      <h1 className="flex items-center gap-2 text-xl sm:text-2xl font-black mb-0.5"><AppIcon kind="users" size={27} className="text-purple-600" />{L("কাস্টমারসমূহ", "Customers")}</h1>
      <p className="text-xs leading-snug text-slate-500 mb-2 line-clamp-2">{L("কাস্টমারের নাম ও ঠিকানা পরিষ্কার দেখা যাবে; মোবাইল/ইমেইলের মাঝখানে **** থাকবে। এলাকা, ঠিকানা, অর্ডার ও বাকি দেখতে নামে চাপুন।", "Customer name and address are clear; phone/email middle is masked with ****. Tap a name for area, address, orders and due.")}</p>
      <p className="flex items-start gap-2 bg-amber-50 text-amber-800 rounded-2xl p-2.5 mb-3 text-[13px] font-bold"><AppIcon kind="lock" size={16} className="mt-0.5" /> {L("কাস্টমারের তথ্য ডাউনলোড শুধু অ্যাডমিনের জন্য। স্ক্রিনশট/প্রিন্টের চেষ্টা অ্যাডমিনকে জানানো হবে।", "Customer info downloads are admin-only. Screenshot/print attempts are reported to admin.")}</p>
      {allRows && <div className="flex flex-wrap gap-2 mb-2.5">
        <span className="grad text-white font-black px-3.5 py-1.5 rounded-full text-[13px]">{L("মোট কাস্টমার", "Total customers")}: {allRows.filter((c: any) => !c.isGuest).length}</span>
        <span className="bg-green-100 text-green-700 font-black px-3.5 py-1.5 rounded-full text-[13px]">{L("অতিথি", "Guests")}: {allRows.filter((c: any) => c.isGuest).length}</span>
        {q.trim() && rows && <span className="bg-purple-100 text-purple-700 font-black px-3.5 py-1.5 rounded-full text-[13px]">{L("খুঁজে পাওয়া", "Found")}: {rows.length}</span>}
      </div>}
      <input type="search" aria-label={L("নাম / এলাকা খুঁজুন", "Search name / area")} value={q} onChange={e => setQ(e.target.value)} placeholder={L("নাম / এলাকা খুঁজুন", "Search name / area")}
        className="w-full border-2 border-purple-200 rounded-full px-4 py-2 mb-3 text-sm bg-white outline-none focus:border-purple-500" />
      {msg && <p className="bg-red-50 text-red-600 rounded-xl p-3 mb-3 text-sm">{msg}</p>}
      {!rows && !msg && <div className="bg-white rounded-3xl h-40 animate-pulse" />}
      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-2 pb-2">
        {(rows || []).map((c, i) => (
          <Reveal key={c.key} delay={(i % 5) * 0.04}>
            <div className="bg-white rounded-2xl shadow-sm p-2.5 hover:shadow-md transition h-full">
              <Link href={`/customers/${encodeURIComponent(c.key)}`} className="block">
              <div className="flex gap-2 items-start">
                {c.avatar
                  ? <img decoding="async" loading="lazy" src={optimizedImage(c.avatar, 160)} alt="" className="w-10 h-10 rounded-full object-cover shrink-0" />
                  : <span className="w-10 h-10 rounded-full grad text-base font-black flex items-center justify-center shrink-0">{(c.name || "?")[0]}</span>}
                <div className="min-w-0 flex-1">
                  <b className="block truncate text-sm leading-snug"><span className="mr-1.5 inline-flex items-center justify-center min-w-6 h-6 px-1 rounded-full grad text-white text-[11px] font-black align-middle">#{c.serial ?? "—"}</span>{c.name} {c.isGuest && <span className="text-xs bg-green-100 text-green-700 font-bold px-2 py-0.5 rounded-full">{L("অতিথি", "Guest")}</span>}</b>
                  <p className="text-[11px] font-bold text-slate-500 truncate">{L("অ্যাকাউন্টের নাম", "Account name")}: {c.accountName || c.name}</p>
                  <DeliveryNames names={c.orderNames} accountName={c.accountName || c.name} />
                  <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500 break-all"><AppIcon kind="phone" size={14} /> {c.phone || "—"}{c.email ? <span className="inline-flex items-center gap-1.5">• <AppIcon kind="mail" size={14} /> {c.email}</span> : ""}</p>
                  <p className="flex items-start gap-1.5 text-xs text-slate-500 line-clamp-1"><AppIcon kind="pin" size={14} className="mt-0.5" /> {c.area || L("এলাকা দেওয়া নেই", "No area given")}{c.address ? ` • ${c.address}` : ""}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                    {c.emailVerified ? L("ইমেইল যাচাই হয়েছে", "Email verified") : L("ইমেইল যাচাই হয়নি", "Email not verified")} • {c.phoneVerified ? L("মোবাইল যাচাই হয়েছে", "Mobile verified") : L("মোবাইল যাচাই হয়নি", "Mobile not verified")}
                    {c.registeredAt ? ` • ${L("যোগ", "Joined")}: ${fmtDate(c.registeredAt)}` : ""}
                  </p>
                </div>
              </div>
              <div className="mt-2 grid grid-cols-4 gap-1 border-t pt-2 text-center">
                {[[L("অর্ডার","Orders"),c.orders||0,"text-slate-800 bg-slate-50"],[L("Pending","Pending"),c.pendingOrders||0,"text-amber-700 bg-amber-50"],[L("Paid","Paid"),c.paidOrders||0,"text-green-700 bg-green-50"],[L("Unpaid","Unpaid"),(c.unpaidOrders||0)+(c.dueOrders||0),"text-red-600 bg-red-50"]].map(([label,value,cls]:any)=>(<div key={label} className={`rounded-lg px-1 py-1 ${cls}`}><b className="block text-sm leading-none">{value}</b><span className="mt-0.5 block text-[10px] font-bold">{label}</span></div>))}
              </div>
              <div className="mt-1 grid grid-cols-3 gap-1 text-center text-xs">
                <div className="rounded-lg bg-purple-50 px-1.5 py-1"><span className="block text-[11px] font-bold text-slate-500">{L("মোট","Total")}</span><b>{taka(c.total)}</b></div>
                <div className="rounded-lg bg-green-50 px-1.5 py-1 text-green-700"><span className="block text-[11px] font-bold">{L("Paid","Paid")}</span><b>{taka(c.paid)}</b></div>
                <div className="rounded-lg bg-red-50 px-1.5 py-1 text-red-600"><span className="block text-[11px] font-bold">{L("Due","Due")}</span><b>{taka((c.due||0)+(c.unpaid||0))}</b></div>
              </div>
              <span className="mt-2 flex items-center justify-center gap-1 rounded-full bg-purple-50 py-1.5 text-xs font-black text-purple-700">{L("বিস্তারিত দেখুন","View Details")} →</span>
              </Link>
            </div>
          </Reveal>
        ))}
      </div>
      {rows && rows.length === 0 && <p className="bg-white rounded-3xl p-8 text-center text-slate-400">{L("কাস্টমার পাওয়া যায়নি", "No customers found")}</p>}
    </div>
  );
}
