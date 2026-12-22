"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";

// King: admin review moderation — reported reviews first, hide/show/delete.
export default function ReviewsPage() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [rows, setRows] = useState<any[]>([]);
  const [filter, setFilter] = useState("all");
  const [msg, setMsg] = useState("");
  async function load(f = filter) {
    try {
      const q = f === "reported" ? "?reported=1" : f === "hidden" ? "?status=hidden" : "";
      const d = await api("/api/admin/reviews" + q);
      const data = d.data || [];
      data.sort((a: any, b: any) => (b.reports?.length || 0) - (a.reports?.length || 0));
      setRows(data);
    } catch (e: any) { setMsg(e?.message || ""); }
  }
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);
  async function act(r: any, action: string) {
    try {
      if (action === "delete") {
        if (!confirm(L("রিভিউটি স্থায়ীভাবে মুছবেন?", "Delete this review permanently?"))) return;
        await api(`/api/admin/reviews/${r._id}`, { method: "DELETE" });
      } else {
        await api(`/api/admin/reviews/${r._id}`, { method: "PATCH", body: JSON.stringify({ status: action }) });
      }
      setMsg(L("হয়েছে ✅", "Done ✅")); load();
    } catch (e: any) { setMsg(e?.message || ""); }
  }
  return (
    <div className="min-w-0">
      <h1 className="text-2xl sm:text-3xl font-black">⭐ {L("রিভিউসমূহ", "Reviews")}</h1>
      <p className="text-slate-500 mt-1 text-sm">{L("শুধু Paid অর্ডারের যাচাইকৃত ক্রেতারাই রিভিউ দিতে পারে। রিপোর্ট হলে এখানে দেখা যাবে।", "Only verified buyers with Paid orders can review. Reports appear here.")}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        {[["all", L("সব", "All")], ["reported", L("🚩 রিপোর্ট হয়েছে", "🚩 Reported")], ["hidden", L("লুকানো", "Hidden")]].map(([k, label]) => (
          <button key={k} onClick={() => { setFilter(k); load(k); }}
            className={`px-4 py-2 rounded-full font-black text-sm ${filter === k ? "grad text-white" : "bg-white border-2 border-purple-100"}`}>{label}</button>
        ))}
      </div>
      {msg && <p className="mt-3 bg-purple-50 border border-purple-100 text-purple-800 font-bold rounded-2xl px-4 py-2.5 text-sm">{msg}</p>}
      <div className="mt-4 space-y-3">
        {rows.length === 0 ? <p className="bg-white rounded-2xl p-6 text-center text-slate-500">{L("কোনো রিভিউ নেই।", "No reviews.")}</p>
          : rows.map((r: any) => (
            <article key={r._id} className={`bg-white rounded-2xl shadow-sm p-4 min-w-0 ${r.status === "hidden" ? "opacity-60" : ""}`}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <b className="break-words">{r.product?.name || "-"}</b>
                <span className="text-amber-500 font-black">{"★".repeat(r.rating)}{"☆".repeat(5 - r.rating)}</span>
                {r.verifiedPurchase && <span className="bg-green-100 text-green-700 text-xs font-black px-2 py-0.5 rounded-full">✓ {L("যাচাইকৃত ক্রেতা", "Verified Purchase")}</span>}
                {r.status === "hidden" && <span className="bg-slate-200 text-slate-600 text-xs font-black px-2 py-0.5 rounded-full">{L("লুকানো", "Hidden")}</span>}
                {(r.reports?.length || 0) > 0 && <span className="bg-red-100 text-red-700 text-xs font-black px-2 py-0.5 rounded-full">🚩 {r.reports.length} {L("রিপোর্ট", "reports")}</span>}
                <span className="text-xs text-slate-400 ml-auto">{new Date(r.createdAt).toLocaleDateString()}</span>
              </div>
              <p className="text-sm text-slate-500 mt-1 break-words">{r.user?.name} • {r.user?.email}</p>
              {r.comment && <p className="mt-1.5 text-slate-700 break-words">{r.comment}</p>}
              {r.images?.length > 0 && <div className="mt-2 flex gap-2 overflow-x-auto no-scrollbar">
                {r.images.map((src: string, i: number) => <a key={i} href={src} target="_blank" rel="noreferrer" className="shrink-0"><img src={src} alt="" className="w-20 h-20 object-cover rounded-xl" /></a>)}
              </div>}
              <div className="mt-3 flex flex-wrap gap-2 text-sm font-black">
                {r.status === "hidden"
                  ? <button onClick={() => act(r, "visible")} className="bg-green-100 text-green-700 px-4 py-2 rounded-full">{L("আবার দেখান", "Show again")}</button>
                  : <button onClick={() => act(r, "hidden")} className="bg-amber-100 text-amber-700 px-4 py-2 rounded-full">{L("লুকান", "Hide")}</button>}
                <button onClick={() => act(r, "delete")} className="bg-red-100 text-red-700 px-4 py-2 rounded-full">{L("মুছুন", "Delete")}</button>
              </div>
            </article>
          ))}
      </div>
    </div>
  );
}
