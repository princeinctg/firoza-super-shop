"use client";
import { Package, ReceiptText } from "lucide-react";
// Admin inventory movement log (server: /api/admin/inventory, latest 200).
import { useEffect, useMemo, useState } from "react";
import { api, fmtDate, fmtDateTime } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { Reveal } from "@/components/Shell";

export default function AdminInventory() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [rows, setRows] = useState<any[] | null>(null);
  const [msg, setMsg] = useState("");
  const [q, setQ] = useState("");
  const [type, setType] = useState("");
  useEffect(() => {
    api("/api/admin/inventory").then(d => setRows(d.data || []))
      .catch(e => { setRows([]); setMsg(e.message); });
  }, []);
  const types = useMemo(() => Array.from(new Set((rows || []).map(r => r.type))), [rows]);
  const shown = (rows || []).filter(r =>
    (!type || r.type === type) &&
    (!q || `${r.product?.name || ""} ${r.product?.sku || ""} ${r.orderNumber || ""} ${r.note || ""}`.toLowerCase().includes(q.toLowerCase())));
  const typeLabel = (s: string) => ({
    StockIn: L("মজুদ ঢুকেছে", "Stock in"), StockOut: L("মজুদ বের হয়েছে", "Stock out"),
    Sale: L("বিক্রি", "Sale"), Return: L("রিটার্ন", "Return"),
    Cancellation: L("বাতিল", "Cancellation"), Adjustment: L("সমন্বয়", "Adjustment"),
    Damaged: L("নষ্ট", "Damaged"), Reservation: L("সংরক্ষিত", "Reserved"), Release: L("ছাড়া হয়েছে", "Released"),
  } as Record<string, string>)[s] || s;
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-2xl sm:text-3xl font-black mb-1"><Package size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("মজুদ লগ", "Inventory Log")}</h1>
      <p className="text-sm text-slate-500 mb-4">{L("সর্বশেষ ২০০টি মজুদ ঢোকা/বের হওয়ার রেকর্ড।", "Latest 200 stock movements.")}</p>
      {msg && <p role="status" className="mb-3 rounded-2xl bg-red-50 p-3 text-sm font-bold text-red-600">{msg}</p>}
      <div className="flex flex-wrap gap-2 mb-4">
        <input value={q} onChange={e => setQ(e.target.value)} aria-label={L("পণ্য / অর্ডার খুঁজুন…", "Search product / order…")} placeholder={L("পণ্য / অর্ডার খুঁজুন…", "Search product / order…")}
          className="flex-1 min-h-[44px] min-w-[180px] border-2 border-purple-200 rounded-full px-5 py-2.5 bg-white outline-none focus:border-purple-500" />
        <select aria-label={L("ধরন দিয়ে খুঁজুন", "Filter by type")} value={type} onChange={e => setType(e.target.value)}
          className="min-h-[44px] border-2 border-purple-200 rounded-full px-4 py-2.5 bg-white font-bold text-sm max-w-full">
          <option value="">{L("সব ধরন", "All types")}</option>
          {types.map(s => <option key={s} value={s}>{typeLabel(s)}</option>)}
        </select>
      </div>
      {rows === null && <div className="bg-white rounded-3xl h-40 animate-pulse" />}
      {rows !== null && shown.length === 0 && <p className="bg-white rounded-3xl p-8 text-center text-slate-400">{L("কোনো রেকর্ড নেই", "No records")}</p>}
      <div className="space-y-2">
        {shown.map(r => (
          <Reveal key={r._id}><div className="bg-white rounded-2xl shadow-sm p-4 flex flex-wrap items-center gap-2">
            <span className="text-xs font-black px-2.5 py-1 rounded-full bg-purple-50 text-purple-700">{typeLabel(r.type)}</span>
            <b className="min-w-0 break-words">{r.product?.name || "—"}</b>
            <span className="font-black">×{r.quantity ?? 0}</span>
            {r.orderNumber && <span className="text-sm text-slate-500"><ReceiptText size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {r.orderNumber}</span>}
            {r.note && <span className="text-sm text-slate-500 break-words">{r.note}</span>}
            <span className="ml-auto text-xs text-slate-400">{r.createdAt ? fmtDateTime(r.createdAt) : ""}</span>
          </div></Reveal>
        ))}
      </div>
    </div>
  );
}
