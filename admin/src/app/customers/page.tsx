"use client";
import { ArrowRight, Download, FileText, Lock, Mail, MapPin, ReceiptText, Smartphone, Users } from "lucide-react";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Reveal } from "@/components/Shell";
import { api, taka, isOperator, fmtDate } from "@/lib/api";
import { downloadCustomerCsv, printAllCustomersPdf, printCustomerPdf } from "@/lib/customerSheet";
import { useLang } from "@/lib/i18n";
import { CopyNumber, CopyEmail } from "@/components/CopyNumber";
import { optimizedImage } from "@/lib/image";
import { DeliveryNames } from "@/components/DeliveryNames";

export default function Customers() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [allRows, setAllRows] = useState<any[] | null>(null);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState("");
  const [sheetBusy, setSheetBusy] = useState("");
  const runSheet = (key: string, job: () => Promise<void>) => { if (sheetBusy) return; setSheetBusy(key); job().catch(e => setMsg(e.message)).finally(() => setTimeout(() => setSheetBusy(""), 2500)); };
  // King search-speed: fetch the directory ONCE, filter locally per
  // keystroke (server search rebuilt every customer on each letter).
  useEffect(() => {
    api("/api/admin/customers").then(d => setAllRows(d.data)).catch(e => setMsg(e.message));
  }, []);
  const rows = allRows === null ? null : allRows.filter((c: any) =>
    !q.trim() || [c.name, c.email, c.phone, c.area, `#${c.serial ?? ""}`, ...(c.orderNames || []).map((x: any) => x.name)].join(" ").toLowerCase()
      .includes(q.trim().toLowerCase()));
  return (
    <div>
      <h1 className="text-2xl sm:text-3xl font-black mb-1"><Users size={26} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px] text-purple-700" />{L("কাস্টমারসমূহ", "Customers")}</h1>
      <p className="text-sm leading-snug text-slate-500 mb-3 line-clamp-2">{L("রেজিস্ট্রেশনে যা যা দিয়েছে সব দেখুন — নাম, ইমেইল, মোবাইল, এলাকা, ঠিকানা, অর্ডার ও বাকি। কাস্টমারকে সাহায্য করতে নামে চাপুন।", "See everything given at registration — name, email, mobile, area, address, orders and due. Tap a name to help the customer.")}</p>
      {isOperator() ? (
        <p className="bg-amber-50 text-amber-800 rounded-2xl p-2.5 mb-3 text-[13px] font-bold"><Lock size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("কাস্টমারের তথ্য ডাউনলোড শুধু অ্যাডমিনের জন্য। স্ক্রিনশট/প্রিন্টের চেষ্টা অ্যাডমিনকে জানানো হবে।", "Customer info downloads are admin-only. Screenshot/print attempts are reported to admin.")}</p>
      ) : (
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <button type="button" disabled={!!sheetBusy} onClick={() => runSheet("all-csv", () => downloadCustomerCsv("/api/admin/customers/export.csv" + (q ? "?search=" + encodeURIComponent(q) : ""), "firoza-customers-info-sheet.csv"))}
          className="inline-flex min-h-[44px] items-center grad text-white font-bold px-4 py-1.5 rounded-full text-sm disabled:opacity-60"><Download size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("সব কাস্টমার CSV", "All Customers CSV")}</button>
        <button type="button" disabled={!!sheetBusy} onClick={() => runSheet("all-pdf", () => printAllCustomersPdf(q))}
          className="inline-flex min-h-[44px] items-center bg-white border-2 border-purple-200 text-purple-700 font-bold px-4 py-1.5 rounded-full text-sm disabled:opacity-60"><FileText size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("সব কাস্টমার PDF", "All Customers PDF")}</button>
        <span className="text-xs text-slate-400 self-center">{L("PDF চাপলে ছাপার জানালা খুলবে — সেখান থেকে PDF হিসেবে সংরক্ষণ করুন", "PDF opens the print window — save as PDF from there")}</span>
      </div>)}
      {allRows && <div className="flex flex-wrap gap-2 mb-2.5">
        <span className="grad text-white font-black px-3.5 py-1.5 rounded-full text-[13px]">{L("মোট কাস্টমার", "Total customers")}: {allRows.filter((c: any) => !c.isGuest).length}</span>
        <span className="bg-green-100 text-green-700 font-black px-3.5 py-1.5 rounded-full text-[13px]">{L("অতিথি", "Guests")}: {allRows.filter((c: any) => c.isGuest).length}</span>
        {q.trim() && rows && <span className="bg-purple-100 text-purple-700 font-black px-3.5 py-1.5 rounded-full text-[13px]">{L("খুঁজে পাওয়া", "Found")}: {rows.length}</span>}
      </div>}
      <input value={q} aria-label={L("কাস্টমার খুঁজুন", "Search customers")} onChange={e => setQ(e.target.value)} placeholder={L("নাম / ইমেইল / মোবাইল / এলাকা খুঁজুন", "Search name / email / mobile / area")}
        className="w-full min-h-[44px] border-2 border-purple-200 rounded-full px-4 py-2.5 mb-3 text-sm bg-white outline-none focus:border-purple-500" />
      {msg && <p role="alert" className="bg-red-50 text-red-600 rounded-xl p-3 mb-3 text-sm font-bold">{msg}</p>}
      {!rows && !msg && <div className="bg-white rounded-3xl h-40 animate-pulse" />}
      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-2 pb-2">
        {(rows || []).map((c, i) => (
          <Reveal key={c.key} delay={(i % 5) * 0.04}>
            <div className="bg-white rounded-2xl shadow-sm p-2.5 hover:shadow-md transition h-full">
              <Link href={`/customers/${encodeURIComponent(c.key)}`} className="block">
              <div className="flex gap-2 items-start">
                {c.avatar
                  ? <img decoding="async" loading="lazy" src={optimizedImage(c.avatar, 160)} alt="" className="w-10 h-10 rounded-full object-cover shrink-0" />
                  : <span className="w-10 h-10 rounded-full grad text-white text-base font-black flex items-center justify-center shrink-0">{(c.name || "?")[0]}</span>}
                <div className="min-w-0 flex-1">
                  <b className="block truncate text-sm leading-snug"><span className="mr-1.5 inline-flex items-center justify-center min-w-6 h-6 px-1 rounded-full grad text-white text-[11px] font-black align-middle">#{c.serial ?? "—"}</span>{c.name} {c.isGuest && <span className="text-xs bg-green-100 text-green-700 font-bold px-2 py-0.5 rounded-full">{L("অতিথি", "Guest")}</span>}</b>
                  <p className="text-[11px] font-bold text-slate-500 truncate">{L("অ্যাকাউন্টের নাম", "Account name")}: {c.accountName || c.name}</p>
                  <DeliveryNames names={c.orderNames} accountName={c.accountName || c.name} />
                  <p className="text-xs text-slate-600 break-all flex flex-wrap items-center gap-x-1.5 gap-y-0.5"><span><Mail size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {c.email || L("ইমেইল দেওয়া নেই", "No email given")}</span></p>
                  <p className="text-xs text-slate-500 truncate"><Smartphone size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {c.phone || "—"}</p>
                  <p className="text-xs text-slate-500 line-clamp-1"><MapPin size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {[c.area, c.address].filter(Boolean).join(" • ") || L("ঠিকানা দেওয়া নেই", "No address given")}</p>
                  <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                    {c.emailVerified ? L("ইমেইল যাচাই", "Email verified") : L("ইমেইল যাচাই হয়নি", "Email not verified")} • {c.phoneVerified ? L("মোবাইল যাচাই", "Mobile verified") : L("মোবাইল যাচাই হয়নি", "Mobile not verified")}
                    {c.registeredAt ? ` • ${L("যোগ", "Joined")}: ${fmtDate(c.registeredAt)}` : ""}
                  </p>
                </div>
              </div>
              <div className="mt-2 grid grid-cols-4 gap-1 border-t pt-2 text-center">
                {[[L("অর্ডার","Orders"),c.orders||0,"text-slate-800 bg-slate-50"],[L("Pending","Pending"),c.pendingOrders||0,"text-amber-700 bg-amber-50"],[L("Paid","Paid"),c.paidOrders||0,"text-green-700 bg-green-50"],[L("Unpaid","Unpaid"),(c.unpaidOrders||0)+(c.dueOrders||0),"text-red-600 bg-red-50"]].map(([label,value,cls]:any)=>(<div key={label} className={`rounded-lg px-1 py-1 ${cls}`}><b className="block text-sm leading-none">{value}</b><span className="mt-0.5 block text-[11px] font-bold">{label}</span></div>))}
              </div>
              <div className="mt-1 grid grid-cols-3 gap-1 text-center text-xs">
                <div className="rounded-lg bg-purple-50 px-1.5 py-1"><span className="block text-[11px] font-bold text-slate-500">{L("মোট","Total")}</span><b>{taka(c.total)}</b></div>
                <div className="rounded-lg bg-green-50 px-1.5 py-1 text-green-700"><span className="block text-[11px] font-bold">{L("Paid","Paid")}</span><b>{taka(c.paid)}</b></div>
                <div className="rounded-lg bg-red-50 px-1.5 py-1 text-red-600"><span className="block text-[11px] font-bold">{L("Due","Due")}</span><b>{taka((c.due||0)+(c.unpaid||0))}</b></div>
              </div>
              </Link>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <Link href={`/customers/${encodeURIComponent(c.key)}`} className="flex min-h-[40px] flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-full bg-purple-50 px-3 py-1.5 text-xs font-black text-purple-700">{L("বিস্তারিত দেখুন","View Details")} →</Link>
                {!isOperator() && <>
                <CopyEmail email={c.email} compact />
                <CopyNumber phone={c.phone} compact />
                <button type="button" disabled={!!sheetBusy} onClick={() => runSheet(`csv:${c.key}`, () => downloadCustomerCsv(`/api/admin/customers/${encodeURIComponent(c.key)}/export.csv`, `firoza-customer-${c.serial ?? "sheet"}-info-sheet.csv`))}
                  className="inline-flex min-h-[40px] items-center whitespace-nowrap rounded-full bg-purple-50 px-3 py-1.5 text-xs font-bold text-purple-700 disabled:opacity-60"><Download size={13} strokeWidth={2.2} aria-hidden="true" className="mr-1 inline-block shrink-0 align-[-2px]" />CSV</button>
                <button type="button" disabled={!!sheetBusy} onClick={() => runSheet(`pdf:${c.key}`, () => printCustomerPdf(c.key))}
                  className="inline-flex min-h-[40px] items-center whitespace-nowrap rounded-full bg-purple-50 px-3 py-1.5 text-xs font-bold text-purple-700 disabled:opacity-60"><FileText size={13} strokeWidth={2.2} aria-hidden="true" className="mr-1 inline-block shrink-0 align-[-2px]" />PDF</button>
                </>}
              </div>
            </div>
          </Reveal>
        ))}
      </div>
      {rows && rows.length === 0 && <p className="bg-white rounded-3xl p-8 text-center text-slate-400">{L("কাস্টমার পাওয়া যায়নি", "No customers found")}</p>}
    </div>
  );
}
