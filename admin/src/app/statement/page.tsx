"use client";
import { ArrowRight, BarChart3, Mail, Mailbox, Package, Printer, ReceiptText, Save, ShoppingCart, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Reveal } from "@/components/Shell";
import { SlipModal } from "@/components/Slip";
import { PaymentLogo } from "@/components/PaymentLogo";
import { CopyNumber } from "@/components/CopyNumber";
import { api, taka, fmtDate, fmtDateTime } from "@/lib/api";
import { useLang, type TKey } from "@/lib/i18n";

// King (2026-12-21): admin statement page — monthly/yearly statement,
// customer order all-history, stock overview and due/paid overview in one place.
export default function StatementPage() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const statusLabel = (s: string) => (["Pending","Confirmed","Processing","Packed","Shipped","Delivered","Cancelled","ReturnRequested","Returned","Refunded"].includes(s) ? t(`status.${s}` as TKey) : ["Paid","Due","Unpaid","Failed"].includes(s) ? t(`pay.${s}` as TKey) : s);
  const now = new Date();
  const [period, setPeriod] = useState<"monthly" | "yearly">("monthly");
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
  const [year, setYear] = useState(String(now.getFullYear()));
  const [st, setSt] = useState<any>(null);
  const [orders, setOrders] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [ledger, setLedger] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [orderQ, setOrderQ] = useState("");
  const [payFilter, setPayFilter] = useState("");
  const [stockQ, setStockQ] = useState("");
  const [showAllStock, setShowAllStock] = useState(false);
  const [slip, setSlip] = useState<any>(null);
  const [adminEmail, setAdminEmail] = useState("");
  const [savedEmail, setSavedEmail] = useState("");
  const [emailBusy, setEmailBusy] = useState(false);

  const refDate = period === "monthly" ? `${month}-15` : `${year}-06-15`;
  useEffect(() => {
    api(`/api/admin/statements/preview?period=${period}&date=${refDate}`)
      .then(d => setSt(d.data)).catch(e => setMsg(e.message));
  }, [period, refDate]);
  useEffect(() => {
    api("/api/admin/orders").then(d => setOrders(d.data)).catch(e => setMsg(e.message));
    api("/api/admin/products").then(d => setProducts(d.data)).catch(() => {});
    api("/api/admin/ledger").then(d => setLedger(d.data)).catch(() => {});
    api("/api/admin/settings/notifications").then(d => {
      setAdminEmail(d.data.notificationEmail || "");
      setSavedEmail((d.data.effectiveAdminEmails || []).join(", "));
    }).catch(() => {});
  }, []);

  const paidOf = (o: any) => o.paidAmount ?? (o.paymentStatus === "Paid" ? o.total : 0);
  const dueOf = (o: any) => o.dueAmount ?? Math.max(0, o.total - paidOf(o));
  const shownOrders = useMemo(() => orders.filter(o => {
    const hay = `${o.orderNumber} ${o.user?.name || o.guestName || o.address?.fullName || ""} ${o.user?.phone || o.guestPhone || o.address?.phone || ""}`.toLowerCase();
    return (!orderQ || hay.includes(orderQ.toLowerCase())) &&
      (!payFilter || o.paymentStatus === payFilter || o.status === payFilter);
  }), [orders, orderQ, payFilter]);
  const stockRows = useMemo(() => [...products]
    .sort((a, b) => (a.availableStock ?? 0) - (b.availableStock ?? 0))
    .filter(p => !stockQ || p.name.toLowerCase().includes(stockQ.toLowerCase())), [products, stockQ]);
  const lowCount = products.filter(p => (p.availableStock ?? 0) > 0 && (p.availableStock ?? 0) <= (p.lowStockThreshold ?? 5)).length;
  const outCount = products.filter(p => (p.availableStock ?? 0) === 0).length;
  const lt = ledger?.totals;
  const pct = (v: number, total: number) => total ? Math.round(v / total * 1000) / 10 : 0;

  const card = (label: string, val: string, cls = "text-slate-800", nested = false) => (
    <div key={label} className={`${nested ? "bg-purple-50/70 rounded-2xl" : "bg-white rounded-3xl shadow-sm"} p-4 min-w-0`}>
      <p className="text-xs text-slate-500 font-bold break-words">{label}</p>
      <p className={`text-lg sm:text-2xl font-black mt-1 break-words ${cls}`}>{val}</p>
    </div>
  );

  return (
    <div>
      <div className="flex flex-wrap gap-3 items-center mb-4">
        <h1 className="text-2xl sm:text-3xl font-black"><BarChart3 size={26} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px] text-purple-700" />{L("স্টেটমেন্ট", "Statement")}</h1>
        <div className="flex gap-2 ml-auto flex-wrap">
          {(["monthly", "yearly"] as const).map(p => (
            <button key={p} aria-pressed={period === p} onClick={() => setPeriod(p)}
              className={`min-h-[44px] px-4 py-2 rounded-full font-bold text-sm ${period === p ? "grad text-white" : "bg-white border"}`}>
              {p === "monthly" ? L("মাসিক", "Monthly") : L("বার্ষিক", "Yearly")}
            </button>
          ))}
          {period === "monthly"
            ? <input type="month" aria-label={L("মাস", "Month")} value={month} onChange={e => setMonth(e.target.value)} className="min-h-[44px] border rounded-full px-4 py-2 bg-white text-sm min-w-0" />
            : <input type="number" aria-label={L("বছর", "Year")} value={year} min="2020" max="2100" onChange={e => setYear(e.target.value)} className="min-h-[44px] border rounded-full px-4 py-2 bg-white text-sm w-24" />}
          <button onClick={() => window.print()} className="inline-flex min-h-[44px] items-center bg-white border px-4 py-2 rounded-full font-bold text-sm print:hidden"><Printer size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("প্রিন্ট", "Print")}</button>
          <button className="inline-flex min-h-[44px] items-center grad text-white px-4 py-2 rounded-full font-bold text-sm print:hidden"
            onClick={async () => {
              try {
                const d = await api("/api/admin/statements/send", { method: "POST", body: JSON.stringify({ period, date: refDate }) });
                setMsg(d.data.results.map((r: any) => `${r.to || "—"}: ${r.status === "sent" ? L("পাঠানো হয়েছে", "sent") : r.status === "failed" ? L("ব্যর্থ", "failed") : r.status}`).join(", "));
              } catch (e: any) { setMsg(e.message); }
            }}><Mail size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("ইমেইলে পাঠান", "Email statement")}</button>
        </div>
      </div>
      {msg && <p role="status" className="bg-purple-50 text-purple-800 rounded-xl p-3 mb-3 text-sm font-bold break-words">{msg}</p>}
      <div className="bg-white rounded-3xl shadow-sm p-4 sm:p-5 mb-5 print:hidden">
        <h2 className="font-black text-base sm:text-lg"><Mail size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("নিজের ইচ্ছামতো অ্যাডমিন ইমেইল যোগ করুন", "Add your own admin email")}</h2>
        <p className="text-sm text-slate-500 mt-1">{L("স্টেটমেন্ট, অর্ডার, ডেলিভারি ও বাতিলের সব মেইল এই ইমেইলে যাবে। একাধিক ইমেইল দিতে কমা দিয়ে আলাদা করুন।", "Statements, orders, delivery and cancellation mail will go to this email. Separate multiple emails with commas.")}</p>
        <div className="flex flex-col sm:flex-row gap-2 mt-3">
          <input type="text" inputMode="email" autoComplete="email" value={adminEmail} onChange={e => setAdminEmail(e.target.value)}
            aria-label={L("অ্যাডমিন ইমেইল", "Admin email")} placeholder={L("আপনার ইমেইল — যেমন owner@gmail.com", "Your email — e.g. owner@gmail.com")}
            className="flex-1 min-w-0 border-2 border-purple-200 rounded-full px-4 py-2.5 outline-none focus:border-purple-500" />
          <button disabled={emailBusy} className="inline-flex min-h-[44px] items-center justify-center grad text-white font-black px-6 py-2.5 rounded-full disabled:opacity-40"
            onClick={async () => {
              setEmailBusy(true);
              try {
                const d = await api("/api/admin/settings/notifications", { method: "POST", body: JSON.stringify({ notificationEmail: adminEmail }) });
                setAdminEmail(d.data.notificationEmail || "");
                setSavedEmail((d.data.effectiveAdminEmails || []).join(", "));
                setMsg(L("ইমেইল সেভ হয়েছে — এখন থেকে সব মেইল এখানেই যাবে", "Email saved — all mail will now go here"));
              } catch (e: any) { setMsg(e.message); }
              setEmailBusy(false);
            }}>{emailBusy ? L("সেভ হচ্ছে…", "Saving…") : <><Save size={16} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L("ইমেইল সেভ করুন", "Save email")}</>}</button>
          <button disabled={emailBusy || !adminEmail} className="inline-flex min-h-[44px] items-center justify-center border-2 border-red-200 text-red-600 font-black px-6 py-2.5 rounded-full disabled:opacity-40"
            onClick={async () => {
              if (!confirm(L("সেভ করা অ্যাডমিন ইমেইল মুছে ফেলবেন?", "Remove the saved admin email?"))) return;
              setEmailBusy(true);
              try {
                const d = await api("/api/admin/settings/notifications", { method: "POST", body: JSON.stringify({ notificationEmail: "" }) });
                setAdminEmail(""); setSavedEmail((d.data.effectiveAdminEmails || []).join(", "));
                setMsg(L("ইমেইল মুছে ফেলা হয়েছে", "Email removed"));
              } catch (e: any) { setMsg(e.message); }
              setEmailBusy(false);
            }}><Trash2 size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("মুছুন", "Remove")}</button>
        </div>
        <p className="text-sm mt-2 break-words"><Mailbox size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("এখন মেইল যাচ্ছে", "Mail currently goes to")}: <b>{savedEmail || "—"}</b></p>
      </div>

      {!st ? <div className="bg-white rounded-3xl h-40 animate-pulse mb-5" /> : (
        <>
          <p className="text-sm text-slate-500 mb-3"><b>{st.label}</b> • {L("অর্ডার", "Orders")} {st.orders} • {L("ডেলিভারি", "Delivered")} {st.delivered} • {L("বাতিল", "Cancelled")} {st.cancelled}</p>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            {card(L("মোট বিক্রি", "Total sales"), taka(st.sales), "text-purple-700")}
            {card(L("মোট লাভ", "Gross profit"), taka(st.grossProfit), "text-green-700")}
            {card(L("পরিশোধিত", "Paid"), taka(st.paid), "text-green-700")}
            {card(L("বাকি", "Due"), taka(st.due), "text-red-600")}
            {card(L("অপরিশোধিত", "Unpaid"), taka(st.unpaid), "text-amber-600")}
            {card(L("ছাড়", "Discount"), taka(st.discount))}
            {card(L("ডেলিভারি চার্জ", "Delivery"), taka(st.delivery))}
            {card(L("ফেরত", "Refunds"), taka(st.refunds), "text-red-600")}
          </div>
          <Reveal><div className="bg-white rounded-3xl shadow-sm p-5 mb-5">
            <h2 className="font-black text-lg mb-3">{L("পরিশোধিত / বাকি / অপরিশোধিত অনুপাত", "Paid / Due / Unpaid share")}</h2>
            <div role="img" aria-label={`${L("পরিশোধিত", "Paid")} ${pct(st.paid, st.paid + st.due + st.unpaid)}% • ${L("বাকি", "Due")} ${pct(st.due, st.paid + st.due + st.unpaid)}% • ${L("অপরিশোধিত", "Unpaid")} ${pct(st.unpaid, st.paid + st.due + st.unpaid)}%`} className="flex h-5 rounded-full overflow-hidden bg-slate-100">
              <div className="bg-green-600" style={{ width: `${pct(st.paid, st.paid + st.due + st.unpaid)}%` }} />
              <div className="bg-red-600" style={{ width: `${pct(st.due, st.paid + st.due + st.unpaid)}%` }} />
              <div className="bg-amber-500" style={{ width: `${pct(st.unpaid, st.paid + st.due + st.unpaid)}%` }} />
            </div>
            <p className="text-sm mt-2 flex flex-wrap gap-x-4">
              <span className="text-green-700 font-bold">{L("পরিশোধিত", "Paid")} {taka(st.paid)} ({pct(st.paid, st.paid + st.due + st.unpaid)}%)</span>
              <span className="text-red-600 font-bold">{L("বাকি", "Due")} {taka(st.due)} ({pct(st.due, st.paid + st.due + st.unpaid)}%)</span>
              <span className="text-amber-600 font-bold">{L("অপরিশোধিত", "Unpaid")} {taka(st.unpaid)} ({pct(st.unpaid, st.paid + st.due + st.unpaid)}%)</span>
            </p>
            <div className="grid sm:grid-cols-2 gap-5 mt-5">
              <div>
                <h3 className="font-black mb-2">{L("পেমেন্ট মাধ্যম", "By payment method")}</h3>
                {(st.byPayment || []).map((p: any) => (
                  <p key={p.method} className="flex items-center gap-2 py-1.5 border-b text-sm">
                    <PaymentLogo method={p.method} height={24} /><span>{p.method} ({p.orders})</span>
                    <b className="ml-auto whitespace-nowrap">{taka(p.total)}</b>
                  </p>
                )) || null}
                {!(st.byPayment || []).length && <p className="text-slate-400 text-sm">{L("ডেটা নেই", "No data")}</p>}
              </div>
              <div>
                <h3 className="font-black mb-2">{L("সেরা পণ্য", "Top products")}</h3>
                {(st.topProducts || []).map((p: any) => (
                  <p key={p.name} className="flex gap-2 py-1.5 border-b text-sm">
                    <span className="min-w-0 break-words">{p.name} ×{p.qty}</span>
                    <b className="ml-auto whitespace-nowrap">{taka(p.sales)}</b>
                  </p>
                ))}
                {!(st.topProducts || []).length && <p className="text-slate-400 text-sm">{L("ডেটা নেই", "No data")}</p>}
              </div>
            </div>
          </div></Reveal>
        </>
      )}

      {lt && (
        <Reveal><div className="bg-white rounded-3xl shadow-sm p-5 mb-5">
          <div className="flex flex-wrap gap-2 items-center mb-3">
            <h2 className="font-black text-lg"><ReceiptText size={19} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px] text-purple-700" />{L("সবসময়ের বাকি / পরিশোধিত হিসাব", "All-time Due / Paid overview")}</h2>
            <Link href="/ledger" className="ml-auto inline-flex min-h-[44px] items-center px-2 -mr-2 text-purple-700 font-bold text-sm">{L("কাস্টমার হিসাব দেখুন", "Customer ledger")} <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" className="ml-1 inline-block shrink-0 align-[-2px]" /></Link>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {card(L("মোট বিক্রি", "Total"), taka(lt.total), "text-purple-700", true)}
            {card(`${L("পরিশোধিত", "Paid")} (${lt.paidPercent}%)`, taka(lt.paid), "text-green-700", true)}
            {card(`${L("বাকি", "Due")} (${lt.duePercent}%)`, taka(lt.due), "text-red-600", true)}
            {card(`${L("অপরিশোধিত", "Unpaid")} (${lt.unpaidPercent}%)`, taka(lt.unpaid), "text-amber-600", true)}
          </div>
        </div></Reveal>
      )}

      <Reveal><div className="bg-white rounded-3xl shadow-sm p-5 mb-5">
        <div className="flex flex-wrap gap-2 items-center mb-3">
          <h2 className="font-black text-lg"><Package size={19} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px] text-purple-700" />{L("মজুদ / স্টক", "Stock overview")}</h2>
          <span className="text-sm text-slate-500">{L("মোট পণ্য", "Products")} {products.length} • <span className="text-amber-600 font-bold">{L("কম", "Low")} {lowCount}</span> • <span className="text-red-600 font-bold">{L("শেষ", "Out")} {outCount}</span></span>
          <input value={stockQ} aria-label={L("পণ্য খুঁজুন", "Search product")} onChange={e => setStockQ(e.target.value)} placeholder={L("পণ্য খুঁজুন…", "Search product…")}
            className="ml-auto min-h-[44px] border-2 border-purple-200 rounded-full px-4 py-2 text-sm min-w-0 flex-1 sm:flex-none sm:w-52" />
        </div>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={L("মজুদ / স্টক", "Stock overview")}>
          <table className="w-full text-sm min-w-[420px]">
            <thead><tr className="text-left text-slate-500 border-b">
              <th scope="col" className="py-2.5 pr-2">{L("পণ্য", "Product")}</th><th scope="col" className="py-2.5 px-2 text-right">{L("আছে", "Available")}</th>
              <th scope="col" className="py-2.5 px-2 text-right">{L("সংরক্ষিত", "Reserved")}</th><th scope="col" className="py-2.5 px-2 text-right">{L("মোট মজুদ", "Physical")}</th>
              <th scope="col" className="py-2.5 pl-2 text-right">{L("বিক্রি হয়েছে", "Sold")}</th>
            </tr></thead>
            <tbody>
              {(showAllStock ? stockRows : stockRows.slice(0, 15)).map((p: any) => (
                <tr key={p._id} className="border-b last:border-0 hover:bg-purple-50/50">
                  <td className="py-2.5 pr-2 break-words">{p.name}</td>
                  <td className={`py-2.5 px-2 text-right font-black whitespace-nowrap tabular-nums ${(p.availableStock ?? 0) === 0 ? "text-red-600" : (p.availableStock ?? 0) <= (p.lowStockThreshold ?? 5) ? "text-amber-600" : "text-green-700"}`}>{p.availableStock ?? 0}</td>
                  <td className="py-2.5 px-2 text-right tabular-nums">{p.reservedStock ?? 0}</td>
                  <td className="py-2.5 px-2 text-right tabular-nums">{p.physicalStock ?? 0}</td>
                  <td className="py-2.5 pl-2 text-right tabular-nums">{p.soldCount ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {stockRows.length > 15 && (
          <button type="button" aria-expanded={showAllStock} onClick={() => setShowAllStock(!showAllStock)} className="mt-2 inline-flex min-h-[44px] items-center px-2 -ml-2 text-purple-700 font-bold text-sm">
            {showAllStock ? L("কম দেখান", "Show less") : `${L("সব দেখান", "Show all")} (${stockRows.length})`}
          </button>
        )}
      </div></Reveal>

      <div className="flex flex-wrap gap-3 items-center mb-3">
        <h2 className="text-xl sm:text-2xl font-black"><ShoppingCart size={22} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-3px] text-purple-700" />{L("কাস্টমারের সব অর্ডারের ইতিহাস", "Customer order history")}</h2>
        <span className="text-sm text-slate-500">{shownOrders.length} / {orders.length} {L("অর্ডার", "orders")}</span>
        <input value={orderQ} aria-label={L("অর্ডার খুঁজুন", "Search orders")} onChange={e => setOrderQ(e.target.value)} placeholder={L("নাম / মোবাইল / অর্ডার নম্বর…", "Name / mobile / order no…")}
          className="min-h-[44px] border-2 border-purple-200 rounded-full px-4 py-2 bg-white text-sm min-w-0 flex-1 sm:flex-none sm:w-60" />
        <select aria-label={L("অবস্থা দিয়ে খুঁজুন", "Filter by status")} value={payFilter} onChange={e => setPayFilter(e.target.value)} className="min-h-[44px] border rounded-full px-4 py-2 bg-white text-sm max-w-full">
          <option value="">{L("সব অবস্থা", "All")}</option>
          {["Pending", "Confirmed", "Delivered", "Cancelled", "Paid", "Due", "Unpaid"].map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
        </select>
        <Link href="/orders" className="inline-flex min-h-[44px] items-center px-2 text-purple-700 font-bold text-sm">{L("অর্ডার পরিচালনা", "Manage orders")} <ArrowRight size={15} strokeWidth={2.2} aria-hidden="true" className="ml-1 inline-block shrink-0 align-[-2px]" /></Link>
      </div>
      <div className="space-y-3">
        {shownOrders.map((o, i) => (
          <Reveal key={o._id} delay={(i % 5) * 0.03}>
            <div className="bg-white rounded-3xl shadow-sm p-4">
              <div className="flex flex-wrap gap-2 items-center">
                <b className="break-all">{o.orderNumber}</b>
                <span className="text-sm text-slate-600 break-words">{o.user?.name || o.guestName || o.address?.fullName} • {o.user?.phone || o.guestPhone || o.address?.phone}</span>
                <CopyNumber phone={o.user?.phone || o.guestPhone || o.address?.phone} compact />
                <span className="inline-flex items-center gap-2 bg-purple-50 rounded-full pl-1 pr-2 py-0.5">
                  <PaymentLogo method={o.paymentMethod} height={24} />
                  <span className="text-xs text-purple-700 font-black">{o.paymentMethod} • {statusLabel(o.paymentStatus)}</span>
                </span>
                <span className="text-xs bg-slate-100 font-bold px-2 py-1 rounded-full">{statusLabel(o.status)}</span>
                <b className="ml-auto text-purple-700 whitespace-nowrap">{taka(o.total)}</b>
              </div>
              <p className="text-sm text-slate-600 mt-1 break-words">{(o.items || []).map((x: any) => `${x.name} ×${x.quantity}`).join(", ")}</p>
              <p className="text-xs text-slate-400 mt-1">{fmtDateTime(o.createdAt)} • <span className="text-green-700 font-bold">{L("পরিশোধিত", "Paid")} {taka(paidOf(o))}</span> • <span className="text-red-600 font-bold">{L("বাকি", "Due")} {taka(dueOf(o))}</span></p>
              <button onClick={() => setSlip(o)} className="inline-flex min-h-[40px] items-center grad text-white font-bold text-sm px-4 py-1.5 rounded-full mt-2"><ReceiptText size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("স্লিপ", "Slip")}</button>
            </div>
          </Reveal>
        ))}
        {shownOrders.length === 0 && <p className="bg-white rounded-3xl p-8 text-center text-slate-400">{L("অর্ডার পাওয়া যায়নি", "No orders found")}</p>}
      </div>
      {slip && <SlipModal order={slip} onClose={() => setSlip(null)} />}
    </div>
  );
}
