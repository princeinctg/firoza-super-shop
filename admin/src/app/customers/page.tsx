"use client";
import { ArrowRight, Download, FileText, Lock, Mail, MapPin, ReceiptText, Smartphone, Users } from "lucide-react";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Reveal } from "@/components/Shell";
import { api, taka, isOperator } from "@/lib/api";
import { downloadCustomerCsv, printAllCustomersPdf, printCustomerPdf } from "@/lib/customerSheet";
import { useLang } from "@/lib/i18n";
import { CopyNumber, CopyEmail } from "@/components/CopyNumber";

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
      <h1 className="text-2xl sm:text-3xl font-black mb-1"><Users size={26} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px] text-purple-700" />{L("কাস্টমারসমূহ", "Customers")}</h1>
      <p className="text-sm text-slate-500 mb-4">{L("রেজিস্ট্রেশনে যা যা দিয়েছে সব দেখুন — নাম, ইমেইল, মোবাইল, এলাকা, ঠিকানা, অর্ডার ও বাকি। কাস্টমারকে সাহায্য করতে নামে চাপুন।", "See everything given at registration — name, email, mobile, area, address, orders and due. Tap a name to help the customer.")}</p>
      {isOperator() ? (
        <p className="bg-amber-50 text-amber-800 rounded-2xl p-3 mb-5 text-sm font-bold"><Lock size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("কাস্টমারের তথ্য ডাউনলোড শুধু অ্যাডমিনের জন্য। স্ক্রিনশট/প্রিন্টের চেষ্টা অ্যাডমিনকে জানানো হবে।", "Customer info downloads are admin-only. Screenshot/print attempts are reported to admin.")}</p>
      ) : (
      <div className="flex flex-wrap gap-2 mb-5">
        <button onClick={() => downloadCustomerCsv("/api/admin/customers/export.csv" + (q ? "?search=" + encodeURIComponent(q) : ""), "firoza-customers-info-sheet.csv").catch(e => setMsg(e.message))}
          className="grad text-white font-bold px-4 py-2 rounded-full text-sm"><Download size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("সব কাস্টমার CSV", "All Customers CSV")}</button>
        <button onClick={() => printAllCustomersPdf(q).catch(e => setMsg(e.message))}
          className="bg-white border-2 border-purple-200 text-purple-700 font-bold px-4 py-2 rounded-full text-sm"><FileText size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("সব কাস্টমার PDF", "All Customers PDF")}</button>
        <span className="text-xs text-slate-400 self-center">{L("PDF চাপলে ছাপার জানালা খুলবে — সেখান থেকে PDF হিসেবে সংরক্ষণ করুন", "PDF opens the print window — save as PDF from there")}</span>
      </div>)}
      <input value={q} onChange={e => setQ(e.target.value)} placeholder={L("নাম / ইমেইল / মোবাইল / এলাকা খুঁজুন", "Search name / email / mobile / area")}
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
                  <p className="text-sm text-slate-600 break-all flex flex-wrap items-center gap-2"><span><Mail size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {c.email || L("ইমেইল দেওয়া নেই", "No email given")}</span><CopyEmail email={c.email} compact /></p>
                  <p className="text-sm text-slate-500 break-words"><Smartphone size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {c.phone || "—"}</p>
                  <p className="text-sm text-slate-500 break-words"><MapPin size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {[c.area, c.address].filter(Boolean).join(" • ") || L("ঠিকানা দেওয়া নেই", "No address given")}</p>
                  <p className="text-xs text-slate-400 mt-1">
                    {c.emailVerified ? L("ইমেইল যাচাই", "Email verified") : L("ইমেইল যাচাই হয়নি", "Email not verified")} • {c.phoneVerified ? L("মোবাইল যাচাই", "Mobile verified") : L("মোবাইল যাচাই হয়নি", "Mobile not verified")}
                    {c.registeredAt ? ` • ${L("যোগ", "Joined")}: ${new Date(c.registeredAt).toLocaleDateString()}` : ""}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm mt-3 border-t pt-3">
                <span><ReceiptText size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {c.orders} {L("অর্ডার", "orders")}</span>
                <span className="text-amber-600 font-bold">{L("অপেক্ষমাণ", "Pending")} {c.pendingOrders || 0}</span>
                <span className="text-green-700 font-bold">{L("Paid অর্ডার", "Paid orders")} {c.paidOrders || 0}</span>
                <span className="text-amber-700 font-bold">{L("Unpaid অর্ডার", "Unpaid orders")} {c.unpaidOrders || 0}</span>
                <span className="text-red-600 font-bold">{L("Due অর্ডার", "Due orders")} {c.dueOrders || 0}</span>
                <span className="font-bold">{L("মোট", "Total")} {taka(c.total)}</span>
                <span className="text-green-700 font-bold">{L("পরিশোধিত", "Paid")} {taka(c.paid)}</span>
                <span className="text-red-600 font-bold">{L("বাকি", "Due")} {taka((c.due || 0) + (c.unpaid || 0))}</span>
                <span className="ml-auto text-purple-700 font-black">{L("বিস্তারিত", "Details")} <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" className="ml-1 inline-block shrink-0 align-[-2px]" /></span>
              </div>
              </Link>
              {!isOperator() && <div className="flex flex-wrap gap-2 mt-3">
                <CopyNumber phone={c.phone} />
                <button onClick={() => downloadCustomerCsv(`/api/admin/customers/${encodeURIComponent(c.key)}/export.csv`, "firoza-customer-info-sheet.csv").catch(e => setMsg(e.message))}
                  className="bg-purple-50 text-purple-700 font-bold px-3 py-1.5 rounded-full text-xs"><Download size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("তথ্য শিট CSV", "Info Sheet CSV")}</button>
                <button onClick={() => printCustomerPdf(c.key).catch(e => setMsg(e.message))}
                  className="bg-purple-50 text-purple-700 font-bold px-3 py-1.5 rounded-full text-xs"><FileText size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("তথ্য শিট PDF", "Info Sheet PDF")}</button>
              </div>}
            </div>
          </Reveal>
        ))}
      </div>
      {rows && rows.length === 0 && <p className="bg-white rounded-3xl p-8 text-center text-slate-400">{L("কাস্টমার পাওয়া যায়নি", "No customers found")}</p>}
    </div>
  );
}
