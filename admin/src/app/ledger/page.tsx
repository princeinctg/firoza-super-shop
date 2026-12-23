"use client";
import { Mail, MapPin, NotebookText, Smartphone, UserRound, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip, BarChart, Bar, XAxis, YAxis } from "recharts";
import Link from "next/link";
import { api, taka } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { CopyNumber, CopyEmail } from "@/components/CopyNumber";
import { PaymentLogo } from "@/components/PaymentLogo";

const truncLabel = (v: any, n = 14) => { const s = String(v ?? ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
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
      {showGraphs && (<>
      <div className="grid lg:grid-cols-2 gap-4 mb-5">
        <div className="bg-white rounded-3xl shadow-sm p-5 h-full">
          <h2 className="font-black text-lg mb-2">{L("ক্যাশ বনাম অনলাইন পেমেন্ট", "Cash vs Online Payment")}</h2>
          {d.paymentGroups?.length ? <div className="h-64"><ResponsiveContainer width="100%" height="100%">
            <PieChart><Pie data={d.paymentGroups} dataKey="amount" nameKey="group" innerRadius={50} outerRadius={76} label={({ percent }: any) => percent > 0.04 ? `${(percent * 100).toFixed(0)}%` : ""} labelLine={false}>
              {d.paymentGroups.map((_: any, i: number) => <Cell key={i} fill={["#16a34a", "#9333ea", "#2563eb"][i % 3]} />)}
            </Pie><Tooltip formatter={(v: any) => taka(v)} /></PieChart>
          </ResponsiveContainer></div> : <p className="text-slate-400 text-sm">{L("এখনো তথ্য নেই", "No data yet")}</p>}
          <div className="flex flex-wrap gap-2">{(d.paymentGroups || []).map((g: any) => <span key={g.group} className="rounded-full bg-purple-50 border border-purple-200 px-3 py-1 text-xs font-black text-purple-800">{g.group === "Cash" ? L("ক্যাশ", "Cash") : g.group === "Mobile Banking" ? L("মোবাইল ব্যাংকিং", "Mobile Banking") : L("ব্যাংক/কার্ড", "Bank/Card")} • {taka(g.amount)} • {g.orders} {L("অর্ডার", "orders")}</span>)}</div>
        </div>
        <div className="bg-white rounded-3xl shadow-sm p-5 h-full">
          <h2 className="font-black text-lg mb-2">{L("সবচেয়ে বেশি বিক্রিত প্রোডাক্ট (চাহিদা)", "Top Selling Products (Demand)")}</h2>
          {d.topProducts?.length ? <div className="h-64"><ResponsiveContainer width="100%" height="100%">
            <BarChart data={d.topProducts} layout="vertical" margin={{ left: 4, right: 12 }}>
              <XAxis type="number" fontSize={11} /><YAxis type="category" dataKey="name" width={92} fontSize={10} interval={0} tick={{ fill: "#334155", fontWeight: 700 }} tickFormatter={(v: any) => truncLabel(v, 14)} />
              <Tooltip formatter={(v: any, n: any) => n === L("বিক্রি", "Revenue") ? taka(v) : v} />
              <Bar dataKey="quantity" fill="#9333ea" name={L("পরিমাণ", "Quantity")} radius={[0, 6, 6, 0]} />
            </BarChart>
          </ResponsiveContainer></div> : <p className="text-slate-400 text-sm">{L("এখনো তথ্য নেই", "No data yet")}</p>}
          <div className="space-y-1">{(d.topProducts || []).slice(0, 5).map((x: any, i: number) => <p key={x.name} className="text-xs font-bold text-slate-600">{i + 1}. {x.name} — {x.quantity} {L("টি", "pcs")} • {x.orders} {L("অর্ডার", "orders")} • {taka(x.revenue)}</p>)}</div>
        </div>
      </div>
      <div className="grid lg:grid-cols-2 gap-4 mb-5">
        <div className="bg-white rounded-3xl shadow-sm p-5 h-full">
          <h2 className="font-black text-lg mb-2">{L("পরিশোধিত বনাম বাকি %", "Paid vs Due %")}</h2>
          {pie.length ? <div className="h-64"><ResponsiveContainer width="100%" height="100%">
            <PieChart><Pie data={pie} dataKey="value" nameKey="name" innerRadius={50} outerRadius={76} label={({ percent }: any) => percent > 0.04 ? `${(percent * 100).toFixed(0)}%` : ""} labelLine={false}>
              {pie.map((_, i) => <Cell key={i} fill={["#16a34a", "#dc2626", "#f59e0b"][i]} />)}
            </Pie><Tooltip formatter={(v: any) => taka(v)} /></PieChart>
          </ResponsiveContainer>
          <div className="flex flex-wrap gap-2 justify-center">{pie.map((x: any, i: number) => <span key={x.name} className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 border border-slate-200 px-3 py-1 text-xs font-black text-slate-700"><span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: ["#16a34a", "#dc2626", "#f59e0b"][i] }} />{x.name} • {taka(x.value)}</span>)}</div></div> : <p className="text-slate-400 text-sm">{L("এখনো তথ্য নেই", "No data yet")}</p>}
        </div>
        <div className="bg-white rounded-3xl shadow-sm p-5 h-full">
          <h2 className="font-black text-lg mb-2">{L("সবচেয়ে বেশি বাকি যাদের", "Highest due customers")}</h2>
          <div className="h-64"><ResponsiveContainer width="100%" height="100%">
            <BarChart data={d.customers.slice(0, 8).map((c: any) => ({ ...c, name: displayName(c) }))} layout="vertical" margin={{ left: 4, right: 12 }}>
              <XAxis type="number" fontSize={11} /><YAxis type="category" dataKey="name" width={84} fontSize={10} interval={0} tick={{ fill: "#334155", fontWeight: 700 }} tickFormatter={(v: any) => truncLabel(v, 12)} />
              <Tooltip formatter={(v: any) => taka(v)} />
              <Bar dataKey="paid" stackId="a" fill="#16a34a" name={L("পরিশোধিত", "Paid")} />
              <Bar dataKey="due" stackId="a" fill="#dc2626" name={L("বাকি", "Due")} />
              <Bar dataKey="unpaid" stackId="a" fill="#f59e0b" name={L("অপরিশোধিত", "Unpaid")} radius={[0, 6, 6, 0]} />
            </BarChart>
          </ResponsiveContainer></div>
        </div>
      </div>
      </>)}
      <div className="flex flex-wrap gap-2 mb-3">
        {([["all", Users, L(`সবাই (${t.customers})`, `All (${t.customers})`)],
           ["email", Mail, L(`ইমেইল কাস্টমার (${t.registeredCustomers ?? 0})`, `Email customers (${t.registeredCustomers ?? 0})`)],
           ["guest", UserRound, L(`অতিথি কাস্টমার (${t.guestCustomers ?? 0})`, `Guest customers (${t.guestCustomers ?? 0})`)]] as const).map(([v, TabIcon, label]) => (
          <button key={v} type="button" onClick={() => setTab(v)}
            className={`px-4 py-2 rounded-full text-sm font-black ${tab === v ? "grad text-white shadow" : "bg-white text-purple-700 border-2 border-purple-200"}`}><TabIcon size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{label}</button>
        ))}
      </div>
      <input value={q} onChange={e => setQ(e.target.value)} placeholder={L("কাস্টমারের নাম / মোবাইল / ইমেইল খুঁজুন", "Search customer name / mobile / email")}
        className="w-full border-2 border-purple-200 rounded-full px-5 py-2.5 mb-4 bg-white outline-none focus:border-purple-500" />
      <div className="space-y-3">
        {customers.map((c: any) => (
            <Link key={c.key} href={`/customers/${encodeURIComponent(c.key)}`} className="block bg-white rounded-3xl shadow-sm p-4 hover:shadow-md transition">
              <div className="flex gap-3 items-start">
                {c.avatar
                  ? <img src={c.avatar} alt="" className="w-11 h-11 shrink-0 rounded-full object-cover" />
                  : <span className="w-11 h-11 shrink-0 rounded-full grad text-white text-lg font-black flex items-center justify-center">{displayName(c)[0]?.toUpperCase()}</span>}
                <div className="flex-1 min-w-0">
                  <b className="block text-base sm:text-lg font-black text-slate-800 break-words leading-snug"><UserRound size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {displayName(c)}</b>
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 break-all mt-0.5"><span><Mail size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {c.email || L("ইমেইল দেওয়া নেই", "No email given")} • <Smartphone size={13} strokeWidth={2.2} aria-hidden="true" className="mr-0.5 inline-block shrink-0 align-[-2px]" />{c.phone || "—"} • {c.isGuest ? <><UserRound size={13} strokeWidth={2.2} aria-hidden="true" className="mr-0.5 inline-block shrink-0 align-[-2px]" />{L("অতিথি", "Guest")}</> : <><Mail size={13} strokeWidth={2.2} aria-hidden="true" className="mr-0.5 inline-block shrink-0 align-[-2px]" />{L("ইমেইল কাস্টমার", "Email customer")}</>} • {c.orders} {L("অর্ডার", "orders")}</span><CopyEmail email={c.email} compact /></span>
                  <span className="block text-xs text-slate-500 break-words mt-0.5"><MapPin size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {[c.area, c.address].filter(Boolean).join(" • ") || L("ঠিকানা দেওয়া নেই", "No address given")}</span>
                </div>
                <span className="shrink-0 flex flex-col items-end gap-1"><b className="text-purple-700">{taka(c.total)}</b><CopyNumber phone={c.phone} compact /></span>
              </div>
              <div className="flex h-3 rounded-full overflow-hidden bg-slate-100 mt-3">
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
              {!!c.paidMethods?.length && <div className="flex flex-wrap gap-1.5 mt-2">{c.paidMethods.map((m: any) => <span key={m.method} className="inline-flex items-center gap-1.5 rounded-full bg-green-50 border border-green-200 px-2.5 py-1 text-[11px] font-black text-green-800"><PaymentLogo method={m.method} height={18} />{L("পরিশোধিত", "Paid")} via {m.method} • {taka(m.amount)}</span>)}</div>}
            </Link>
        ))}
        {customers.length === 0 && <p className="bg-white rounded-3xl p-8 text-center text-slate-400">{L("কাস্টমার পাওয়া যায়নি", "No customers found")}</p>}
      </div>
    </div>
  );
}
