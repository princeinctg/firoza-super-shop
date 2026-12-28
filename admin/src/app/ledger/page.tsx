"use client";
import { Mail, MapPin, NotebookText, Smartphone, UserRound, Users } from "lucide-react";
import { useEffect, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { optimizedImage } from "@/lib/image";
const LedgerGraphs = dynamic(() => import("@/components/LedgerCharts"),
  { ssr: false, loading: () => <div className="bg-white rounded-3xl h-64 animate-pulse mb-5" /> });
import { api, taka } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { CopyNumber, CopyEmail } from "@/components/CopyNumber";
import { PaymentLogo } from "@/components/PaymentLogo";

export default function Ledger() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [d, setD] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"all" | "email" | "guest">("all");
  const [showGraphs, setShowGraphs] = useState(false);
  useEffect(() => { api("/api/admin/ledger").then(r => setD(r.data)).catch(e => setMsg(e.message)); }, []);
  if (msg) return <div className="bg-white rounded-3xl p-8 text-center text-red-600">{msg}</div>;
  if (!d) return <div className="bg-white rounded-3xl h-40 animate-pulse" />;
  const t = d.totals;
  const pie = [
    { name: `${L("পরিশোধিত", "Paid")} ${t.paidPercent}%`, value: t.paid },
    { name: `${L("বাকি", "Due")} ${t.duePercent}%`, value: t.due },
    { name: `${L("অপরিশোধিত", "Unpaid")} ${t.unpaidPercent}%`, value: t.unpaid },
  ].filter(x => x.value > 0);
  // King: ledger shows ALL customers — email (registered) + guest.
  // King: customer NAME must always show in the ledger — never blank/truncated.
  const displayName = (c: any) =>
    String(c?.name || "").trim() || String(c?.email || "").split("@")[0] || c?.phone
    || (c?.isGuest ? L("অতিথি কাস্টমার", "Guest Customer") : L("কাস্টমার", "Customer"));
  const customers = d.customers.filter((c: any) =>
    (tab === "all" || (tab === "guest" ? c.isGuest : !c.isGuest)) &&
    (!q || displayName(c).toLowerCase().includes(q.toLowerCase()) || (c.phone || "").includes(q)
      || (c.email || "").toLowerCase().includes(q.toLowerCase())));
  return (
    <div>
      <h1 className="text-2xl sm:text-3xl font-black mb-1"><NotebookText size={26} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px] text-purple-700" />{L("কাস্টমার হিসাব", "Customer Ledger")}</h1>
      <p className="text-sm text-slate-500 mb-5">{L(`সব কাস্টমার — ইমেইল ${t.registeredCustomers ?? ""} জন, অতিথি ${t.guestCustomers ?? ""} জন। কার কত পরিশোধিত, কত বাকি — সব এক জায়গায়`, `All customers — ${t.registeredCustomers ?? ""} email, ${t.guestCustomers ?? ""} guest. Who paid how much, who owes how much — all in one place`)}</p>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        {[
          [L("মোট বিক্রি", "Total sales"), taka(t.total), "text-purple-700"],
          [`${L("পরিশোধিত", "Paid")} (${t.paidPercent}%)`, taka(t.paid), "text-green-700"],
          [`${L("বাকি", "Due")} (${t.duePercent}%)`, taka(t.due), "text-red-600"],
          [`${L("অপরিশোধিত", "Unpaid")} (${t.unpaidPercent}%)`, taka(t.unpaid), "text-amber-600"],
        ].map(([label, val, cls]) => (
          <div key={label} className="bg-white rounded-3xl shadow-sm p-4">
            <p className="text-xs text-slate-500 font-bold">{label}</p>
            <p className={`text-xl sm:text-2xl font-black mt-1 ${cls}`}>{val}</p>
          </div>
        ))}
      </div>
      {!!d.paidByMethod?.length && <div className="bg-white rounded-3xl shadow-sm p-4 mb-5">
        <h2 className="font-black mb-2">{L("কোন মাধ্যমে টাকা পেয়েছেন", "Paid by method")}</h2>
        <div className="flex flex-wrap gap-2">{d.paidByMethod.map((m: any) => <span key={m.method} className="inline-flex items-center gap-2 rounded-full bg-green-50 border border-green-200 px-3 py-1.5 text-sm font-black text-green-800"><PaymentLogo method={m.method} height={22} />{m.method} • {taka(m.amount)} • {m.orders} {L("অর্ডার", "orders")}</span>)}</div>
      </div>}
      <button type="button" aria-expanded={showGraphs} onClick={() => setShowGraphs(v => !v)}
        className="w-full mb-5 bg-white rounded-3xl shadow-sm border-2 border-purple-100 font-black text-base sm:text-lg px-5 py-4 flex items-center gap-2">
        <NotebookText size={20} strokeWidth={2.2} aria-hidden="true" className="shrink-0 text-purple-700" />
        {L("গ্রাফ ও রিপোর্ট", "Graphs & reports")}
        <span className="ml-auto text-purple-700">{showGraphs ? L("লুকান ▲", "Hide ▲") : L("দেখুন ▼", "Show ▼")}</span>
      </button>
      {showGraphs && (
        <LedgerGraphs d={d} pie={pie} L={L}
          topCustomers={d.customers.slice(0, 8).map((c: any) => ({ ...c, name: displayName(c) }))} />
      )}
      <div className="flex flex-wrap gap-2 mb-3">
        {([["all", Users, L(`সবাই (${t.customers})`, `All (${t.customers})`)],
           ["email", Mail, L(`ইমেইল কাস্টমার (${t.registeredCustomers ?? 0})`, `Email customers (${t.registeredCustomers ?? 0})`)],
           ["guest", UserRound, L(`অতিথি কাস্টমার (${t.guestCustomers ?? 0})`, `Guest customers (${t.guestCustomers ?? 0})`)]] as const).map(([v, TabIcon, label]) => (
          <button key={v} type="button" onClick={() => setTab(v)}
            aria-pressed={tab === v} className={`min-h-[44px] px-4 py-2 rounded-full text-sm font-black ${tab === v ? "grad text-white shadow" : "bg-white text-purple-700 border-2 border-purple-200"}`}><TabIcon size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{label}</button>
        ))}
      </div>
      <input value={q} aria-label={L("কাস্টমার খুঁজুন", "Search customers")} onChange={e => setQ(e.target.value)} placeholder={L("কাস্টমারের নাম / মোবাইল / ইমেইল খুঁজুন", "Search customer name / mobile / email")}
        className="w-full min-h-[44px] border-2 border-purple-200 rounded-full px-5 py-2.5 mb-4 bg-white outline-none focus:border-purple-500" />
      <div className="space-y-3">
        {customers.map((c: any) => (
            <div key={c.key} className="bg-white rounded-3xl shadow-sm p-4 hover:shadow-md transition">
              <Link href={`/customers/${encodeURIComponent(c.key)}`} className="block rounded-2xl">
              <div className="flex gap-3 items-start">
                {c.avatar
                  ? <img decoding="async" loading="lazy" src={optimizedImage(c.avatar, 160)} alt="" className="w-11 h-11 shrink-0 rounded-full object-cover" />
                  : <span className="w-11 h-11 shrink-0 rounded-full grad text-white text-lg font-black flex items-center justify-center">{displayName(c)[0]?.toUpperCase()}</span>}
                <div className="flex-1 min-w-0">
                  <b className="block text-base sm:text-lg font-black text-slate-800 break-words leading-snug"><UserRound size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {displayName(c)}</b>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 break-all mt-0.5"><span><Mail size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {c.email || L("ইমেইল দেওয়া নেই", "No email given")} • <Smartphone size={13} strokeWidth={2.2} aria-hidden="true" className="mr-0.5 inline-block shrink-0 align-[-2px]" />{c.phone || "—"} • {c.isGuest ? <><UserRound size={13} strokeWidth={2.2} aria-hidden="true" className="mr-0.5 inline-block shrink-0 align-[-2px]" />{L("অতিথি", "Guest")}</> : <><Mail size={13} strokeWidth={2.2} aria-hidden="true" className="mr-0.5 inline-block shrink-0 align-[-2px]" />{L("ইমেইল কাস্টমার", "Email customer")}</>} • {c.orders} {L("অর্ডার", "orders")}</span></span>
                  <span className="block text-xs text-slate-500 break-words mt-0.5"><MapPin size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {[c.area, c.address].filter(Boolean).join(" • ") || L("ঠিকানা দেওয়া নেই", "No address given")}</span>
                </div>
                <span className="shrink-0 flex flex-col items-end gap-1"><b className="text-purple-700">{taka(c.total)}</b></span>
              </div>
              <div role="img" aria-label={`${L("পরিশোধিত", "Paid")} ${taka(c.paid)} • ${L("বাকি", "Due")} ${taka(c.due)} • ${L("অপরিশোধিত", "Unpaid")} ${taka(c.unpaid)}`} className="flex h-3 rounded-full overflow-hidden bg-slate-100 mt-3">
                <div className="bg-green-600" style={{ width: `${c.paidPercent}%` }} />
                <div className="bg-red-600" style={{ width: `${c.total ? c.due / c.total * 100 : 0}%` }} />
                <div className="bg-amber-500" style={{ width: `${c.total ? c.unpaid / c.total * 100 : 0}%` }} />
              </div>
              {/* King: Paid / Due / Unpaid always clearly visible per customer */}
              <div className="grid grid-cols-3 gap-2 mt-3 text-center">
                <div className="rounded-2xl bg-green-50 border border-green-200 py-2 px-1">
                  <p className="text-[11px] font-black text-green-700">{L("পরিশোধিত", "Paid")} ({c.paidPercent}%)</p>
                  <p className="text-base sm:text-lg font-black text-green-700">{taka(c.paid)}</p>
                  <p className="text-[11px] text-slate-500">{c.paidOrders} {L("অর্ডার", "orders")}</p>
                </div>
                <div className="rounded-2xl bg-red-50 border border-red-200 py-2 px-1">
                  <p className="text-[11px] font-black text-red-600">{L("বাকি", "Due")}</p>
                  <p className="text-base sm:text-lg font-black text-red-600">{taka(c.due)}</p>
                  <p className="text-[11px] text-slate-500">{c.dueOrders} {L("অর্ডার", "orders")}</p>
                </div>
                <div className="rounded-2xl bg-amber-50 border border-amber-200 py-2 px-1">
                  <p className="text-[11px] font-black text-amber-600">{L("অপরিশোধিত", "Unpaid")}</p>
                  <p className="text-base sm:text-lg font-black text-amber-600">{taka(c.unpaid)}</p>
                  <p className="text-[11px] text-slate-500">{c.unpaidOrders} {L("অর্ডার", "orders")}</p>
                </div>
              </div>
              </Link>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <CopyEmail email={c.email} compact />
                <CopyNumber phone={c.phone} compact />
              </div>
              {!!c.paidMethods?.length && <div className="flex flex-wrap gap-1.5 mt-2">{c.paidMethods.map((m: any) => <span key={m.method} className="inline-flex items-center gap-1.5 rounded-full bg-green-50 border border-green-200 px-2.5 py-1 text-[11px] font-black text-green-800"><PaymentLogo method={m.method} height={18} />{L("পরিশোধিত", "Paid")} via {m.method} • {taka(m.amount)}</span>)}</div>}
            </div>
        ))}
        {customers.length === 0 && <p className="bg-white rounded-3xl p-8 text-center text-slate-400">{L("কাস্টমার পাওয়া যায়নি", "No customers found")}</p>}
      </div>
    </div>
  );
}
