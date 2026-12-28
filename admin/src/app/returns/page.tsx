"use client";
import { Check, Save, Undo2 } from "lucide-react";
import { optimizedImage } from "@/lib/image";
// Admin returns workflow (server: /api/admin/returns). Restock happens
// server-side exactly once, only for Inspected + resalable items.
import { useCallback, useEffect, useState } from "react";
import { api, taka, fmtDate, fmtDateTime } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { Reveal } from "@/components/Shell";

const STATUSES = ["Requested", "Approved", "Rejected", "Inspected", "Refunded", "Replaced"];
const CONDITIONS = ["unknown", "resalable", "damaged"];

export default function AdminReturns() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [rows, setRows] = useState<any[] | null>(null);
  const [msg, setMsg] = useState("");
  const [refund, setRefund] = useState<Record<string, string>>({});
  const load = useCallback(() => {
    api("/api/admin/returns").then(d => setRows(d.data || []))
      .catch(e => { setRows([]); setMsg(e.message); });
  }, []);
  useEffect(load, [load]);
  const patch = async (r: any, data: any) => {
    try {
      await api(`/api/admin/returns/${r._id}`, { method: "PATCH", body: JSON.stringify(data) });
      setMsg(L("রিটার্ন আপডেট হয়েছে", "Return updated")); load();
    } catch (e: any) { setMsg(e.message); }
  };
  const statusLabel = (s: string) => ({
    Requested: L("অনুরোধ", "Requested"), Approved: L("অনুমোদিত", "Approved"),
    Rejected: L("প্রত্যাখ্যাত", "Rejected"), Inspected: L("পরীক্ষা হয়েছে", "Inspected"),
    Refunded: L("টাকা ফেরত", "Refunded"), Replaced: L("বদলি দেওয়া হয়েছে", "Replaced"),
  } as Record<string, string>)[s] || s;
  const condLabel = (s: string) => ({
    unknown: L("জানা নেই", "Unknown"), resalable: L("আবার বিক্রি করা যাবে", "Resalable"),
    damaged: L("নষ্ট", "Damaged"),
  } as Record<string, string>)[s] || s;
  const field = "w-full min-h-[44px] min-w-0 rounded-full border border-purple-200 bg-white px-4 py-2.5 text-sm font-bold outline-none focus:border-purple-500";
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-2xl sm:text-3xl font-black mb-1"><Undo2 size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("রিটার্নসমূহ", "Returns")}</h1>
      <p className="text-sm text-slate-500 mb-4">{L("পরীক্ষা করে ভালো (আবার বিক্রিযোগ্য) হলেই মজুদে ফিরবে — একবারই। নষ্ট হলে damaged হিসেবে গণনা হবে।", "Stock returns only after inspection marks it resalable — exactly once. Damaged items are counted as damaged.")}</p>
      {msg && <p role="status" className="mb-3 rounded-2xl bg-purple-50 p-3 text-sm font-bold text-purple-800">{msg}</p>}
      {rows === null && <div className="bg-white rounded-3xl h-40 animate-pulse" />}
      {rows?.length === 0 && <p className="bg-white rounded-3xl p-8 text-center text-slate-400">{L("কোনো রিটার্ন অনুরোধ নেই", "No return requests")}</p>}
      <div className="space-y-3">
        {(rows || []).map(r => (
          <Reveal key={r._id}><article className="bg-white rounded-3xl shadow-sm p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <b className="break-words">{r.product?.name || L("পণ্য", "Product")} ×{r.quantity || 1}</b>
              <span className="text-xs font-black px-2.5 py-1 rounded-full bg-purple-50 text-purple-700">{statusLabel(r.status)}</span>
              <span className="text-xs font-black px-2.5 py-1 rounded-full bg-slate-100 text-slate-600">{condLabel(r.condition || "unknown")}</span>
              {r.restocked && <span className="text-xs font-black px-2.5 py-1 rounded-full bg-green-100 text-green-700"><Check size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("মজুদে ফিরেছে", "Restocked")}</span>}
              <span className="ml-auto text-xs text-slate-400">{r.createdAt ? fmtDateTime(r.createdAt) : ""}</span>
            </div>
            <p className="text-sm text-slate-600 break-words">
              {r.order?.orderNumber ? ` ${r.order.orderNumber} • ` : ""}{r.user?.name || ""}{r.user?.email ? ` • ${r.user.email}` : ""}
            </p>
            {(r.reason || r.description) && <p className="text-sm break-words">{[r.reason, r.description].filter(Boolean).join(" — ")}</p>}
            {r.images?.length > 0 && (
              <div className="flex gap-2 overflow-x-auto">
                {r.images.map((src: string, i: number) => (
                  <a key={i} href={src} target="_blank" rel="noreferrer" aria-label={L("ছবি বড় করে দেখুন", "View photo full size")} className="shrink-0 rounded-xl">
                    <img decoding="async" loading="lazy" src={optimizedImage(src, 320)} alt="" className="w-20 h-20 object-cover rounded-xl border" /></a>
                  ))}
              </div>
            )}
            <div className="grid grid-cols-1 min-[430px]:grid-cols-3 gap-3">
              <label className="block min-w-0"><span className="mb-1 block text-xs font-bold text-slate-500">{L("অবস্থা", "Status")}</span>
                <select value={r.status} onChange={e => { const v = e.target.value; const refundReference = v === "Refunded" ? window.prompt(L("Refund reference দিন (TrxID)", "Refund reference (TrxID)"))?.trim() : ""; if (v === "Refunded" && !refundReference) return; patch(r, { status: v, refundReference }); }} className={field}>
                  {STATUSES.map(s => <option key={s} value={s}>{statusLabel(s)}</option>)}
                </select></label>
              <label className="block min-w-0"><span className="mb-1 block text-xs font-bold text-slate-500">{L("পণ্যের অবস্থা", "Condition")}</span>
                <select value={r.condition || "unknown"} onChange={e => patch(r, { condition: e.target.value })} className={field}>
                  {CONDITIONS.map(s => <option key={s} value={s}>{condLabel(s)}</option>)}
                </select></label>
              <label className="block min-w-0"><span className="mb-1 block text-xs font-bold text-slate-500">{L("ফেরতের টাকা ৳", "Refund amount ৳")}</span>
                <span className="flex gap-2">
                  <input type="number" min="0" value={refund[r._id] ?? (r.refundAmount ?? "")}
                    onChange={e => setRefund({ ...refund, [r._id]: e.target.value })} className={field} />
                  <button type="button" aria-label={L("ফেরতের টাকা সেভ করুন", "Save refund amount")} className="grad grid min-h-[44px] w-11 shrink-0 place-items-center rounded-full text-sm font-black text-white"
                    onClick={() => {
                      const v = Number(refund[r._id] ?? r.refundAmount ?? 0);
                      if (!Number.isFinite(v) || v < 0) { setMsg(L("সঠিক টাকার পরিমাণ দিন", "Enter a valid amount")); return; }
                      patch(r, { refundAmount: v });
                    }}><Save size={17} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></button>
                </span></label>
            </div>
            {r.refundAmount != null && <p className="text-sm font-bold">{L("ফেরত", "Refund")}: {taka(r.refundAmount)}</p>}
          </article></Reveal>
        ))}
      </div>
    </div>
  );
}
