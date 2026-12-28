"use client";
import { Check, MessageCircle, ReceiptText, Star, Flag,
} from "lucide-react";
import { useEffect, useState } from "react";
import { api, fmtDate } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { optimizedImage } from "@/lib/image";

// King: admin review moderation — filter by product/rating/status,
// approve (show) / hide / delete, verified-purchase info (order +
// Paid, not Cancelled/Refunded), overall + per-product rating averages.
export default function ReviewsPage() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [rows, setRows] = useState<any[] | null>(null);
  const [filter, setFilter] = useState("all"); // all | reported | hidden | visible
  const [product, setProduct] = useState("");
  const [rating, setRating] = useState("");
  const [summary, setSummary] = useState<any>(null);
  const [productAverages, setProductAverages] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const [replyDraft, setReplyDraft] = useState<Record<string, string>>({});
  const [replyBusy, setReplyBusy] = useState("");

  async function load(f = filter, prod = product, rate = rating) {
    try {
      const q = new URLSearchParams();
      if (f === "reported") q.set("reported", "1");
      if (f === "hidden" || f === "visible") q.set("status", f);
      if (prod) q.set("product", prod);
      if (rate) q.set("rating", rate);
      const d = await api("/api/admin/reviews" + (q.toString() ? `?${q}` : ""));
      const data = d.data || [];
      data.sort((a: any, b: any) => (b.reports?.length || 0) - (a.reports?.length || 0));
      setRows(data);
      setSummary(d.summary || null);
      setProductAverages(d.productAverages || []);
    } catch (e: any) { setRows([]); setMsg(e?.message || ""); }
  }
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  async function act(r: any, action: string) {
    try {
      if (action === "delete") {
        if (!confirm(L("রিভিউটি স্থায়ীভাবে মুছবেন?", "Delete this review permanently?"))) return;
        await api(`/api/admin/reviews/${r._id}`, { method: "DELETE" });
      } else {
        // approve = visible publicly; hidden = hide (backend accepts both words)
        await api(`/api/admin/reviews/${r._id}`, { method: "PATCH", body: JSON.stringify({ status: action }) });
      }
      setMsg(L("হয়েছে", "Done")); load();
    } catch (e: any) { setMsg(e?.message || ""); }
  }

  async function saveReply(r: any) {
    const text = (replyDraft[r._id] ?? r.reply?.text ?? "").trim();
    if (!text) { setMsg(L("উত্তর লিখুন", "Write a reply")); return; }
    setReplyBusy(r._id);
    try {
      await api(`/api/staff/reviews/${r._id}/reply`, { method: "PUT", body: JSON.stringify({ text }) });
      setMsg(L("উত্তর প্রকাশ হয়েছে কাস্টমার notification পেয়েছে", "Reply published customer notified")); load();
    } catch (e: any) { setMsg(e?.message || ""); }
    setReplyBusy("");
  }
  async function deleteReply(r: any) {
    if (!confirm(L("দোকানের উত্তর মুছে ফেলবেন?", "Delete the shop reply?"))) return;
    try { await api(`/api/staff/reviews/${r._id}/reply`, { method: "DELETE" }); setMsg(L("উত্তর মুছে গেছে", "Reply deleted")); load(); }
    catch (e: any) { setMsg(e?.message || ""); }
  }

  const dist = summary?.distribution || {};
  const stars = (n: number) => { const v = Math.min(5, Math.max(0, Math.round(Number(n) || 0))); return (<span role="img" className="inline-flex items-center gap-0.5" aria-label={`${v} / 5`}>{[1, 2, 3, 4, 5].map(i => <Star key={i} size={15} strokeWidth={2.2} aria-hidden="true" className={i <= v ? "fill-amber-400 text-amber-400" : "text-slate-300"} />)}</span>); };
  const selectCls = "min-h-[44px] border-2 border-purple-100 rounded-full px-4 py-2 text-sm font-bold bg-white max-w-full";

  return (
    <div className="min-w-0">
      <h1 className="text-2xl sm:text-3xl font-black"><Star size={24} strokeWidth={2.2} aria-hidden="true" className="mr-2 inline-block shrink-0 align-[-4px]" /> {L("রিভিউসমূহ", "Reviews")}</h1>
      <p className="text-slate-500 mt-1 text-sm">{L("শুধু Paid অর্ডারের যাচাইকৃত ক্রেতারাই রিভিউ দিতে পারে। রিপোর্ট হলে এখানে দেখা যাবে।", "Only verified buyers with Paid orders can review. Reports appear here.")}</p>

      {/* Averages + rating breakdown (current filter) */}
      {summary && (
        <div className="mt-4 bg-white rounded-3xl shadow-sm p-4 grid sm:grid-cols-[auto_1fr] gap-4 sm:gap-8 items-center">
          <div className="text-center">
            <p className="text-4xl font-black text-purple-700">{Number(summary.average || 0).toFixed(1)}<span className="text-lg text-slate-400">/5</span></p>
            <p className="text-amber-500 font-black">{stars(summary.average || 0)}</p>
            <p className="text-sm text-slate-500 mt-1">{summary.total || 0} {L("টি রিভিউ", "reviews")} • <Check size={14} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0 align-[-2px] text-green-600" /> {summary.verified || 0} {L("যাচাইকৃত", "verified")}</p>
            <p className="text-xs text-slate-400">{L("দেখানো", "Visible")} {summary.visible || 0} • {L("লুকানো", "Hidden")} {summary.hidden || 0} • <Flag size={14} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0 align-[-2px] text-red-500" /> {summary.reported || 0}</p>
          </div>
          <div className="space-y-1.5 min-w-0">
            {[5, 4, 3, 2, 1].map(s => (
              <div key={s} className="flex items-center gap-2 text-sm">
                <span className="inline-flex w-10 shrink-0 items-center gap-1 font-bold">{s}<Star size={14} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0 fill-amber-400 text-amber-400" /></span>
                <div className="flex-1 h-2.5 bg-purple-50 rounded-full overflow-hidden min-w-0">
                  <div className="h-full grad rounded-full" style={{ width: summary.total ? `${((dist[s] || 0) / summary.total) * 100}%` : "0%" }} />
                </div>
                <span className="w-16 shrink-0 text-slate-500">{dist[s] || 0} ({summary.total ? Math.round(((dist[s] || 0) / summary.total) * 100) : 0}%)</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Per-product averages */}
      {productAverages.length > 0 && (
        <div className="mt-3 flex gap-2 overflow-x-auto no-scrollbar pb-1">
          {productAverages.map((pa: any) => (
            <button key={pa.product?._id} aria-pressed={product === String(pa.product?._id)} onClick={() => { const v = product === String(pa.product?._id) ? "" : String(pa.product?._id); setProduct(v); load(filter, v, rating); }}
              className={`min-h-[48px] shrink-0 text-left rounded-2xl px-3.5 py-2 border-2 ${product === String(pa.product?._id) ? "border-purple-500 bg-purple-50" : "border-purple-100 bg-white"}`}>
              <span className="block text-xs font-black max-w-[160px] truncate">{pa.product?.name || "-"}</span>
              <span className="block text-xs text-slate-500"><Star size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {Number(pa.average || 0).toFixed(1)} • {pa.total || 0} {L("রিভিউ", "reviews")}{pa.hidden ? ` • ${pa.hidden} ${L("লুকানো", "hidden")}` : ""}</span>
            </button>
          ))}
        </div>
      )}

      {/* Filters: status + product + rating */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {[["all", L("সব", "All")], ["visible", L("অনুমোদিত", "Approved")], ["reported", L("রিপোর্ট হয়েছে", "Reported")], ["hidden", L("লুকানো", "Hidden")]].map(([k, label]) => (
          <button key={k} aria-pressed={filter === k} onClick={() => { setFilter(k); load(k); }}
            className={`min-h-[44px] min-h-[44px] px-4 py-2 rounded-full font-black text-sm ${filter === k ? "grad text-white" : "bg-white border-2 border-purple-100"}`}>{label}</button>
          ))}
        <select value={product} aria-label={L("পণ্য দিয়ে খুঁজুন", "Filter by product")} className={selectCls}
          onChange={e => { setProduct(e.target.value); load(filter, e.target.value, rating); }}>
          <option value="">{L("সব পণ্য", "All products")}</option>
          {productAverages.map((pa: any) => (
            <option key={pa.product?._id} value={String(pa.product?._id)}>
              {pa.product?.name} ({Number(pa.average || 0).toFixed(1)} • {pa.total || 0})
            </option>
          ))}
        </select>
        <select value={rating} aria-label={L("রেটিং দিয়ে খুঁজুন", "Filter by rating")} className={selectCls}
          onChange={e => { setRating(e.target.value); load(filter, product, e.target.value); }}>
          <option value="">{L("সব রেটিং", "All ratings")}</option>
          {[5, 4, 3, 2, 1].map(s => <option key={s} value={String(s)}>{s} / 5</option>)}
        </select>
        {(product || rating || filter !== "all") && (
          <button onClick={() => { setFilter("all"); setProduct(""); setRating(""); load("all", "", ""); }}
            className="min-h-[44px] min-h-[44px] px-4 py-2 rounded-full font-black text-sm bg-slate-100 text-slate-600">{L("ফিল্টার মুছুন", "Clear filters")}</button>
          )}
      </div>

      {msg && <p role="status" className="mt-3 bg-purple-50 border border-purple-100 text-purple-800 font-bold rounded-2xl px-4 py-2.5 text-sm">{msg}</p>}
      <div className="mt-4 space-y-3">
        {rows === null ? <div role="status" aria-busy="true" aria-label={L("লোড হচ্ছে", "Loading")} className="bg-white rounded-3xl h-32 animate-pulse" />
          : rows.length === 0 ? <p className="bg-white rounded-3xl p-6 text-center text-slate-500">{L("কোনো রিভিউ নেই।", "No reviews.")}</p>
          : rows.map((r: any) => (
            <article key={r._id} className={`bg-white rounded-3xl shadow-sm p-4 min-w-0 ${r.status === "hidden" ? "opacity-60" : ""}`}>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <b className="break-words">{r.product?.name || "-"}</b>
                <span className="text-amber-500 font-black">{stars(r.rating)}</span>
                {r.product?.rating !== undefined && (
                  <span className="bg-purple-50 text-purple-700 text-xs font-black px-2.5 py-1 rounded-full">
                    <Star size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {Number(r.product.rating || 0).toFixed(1)} ({r.product.reviewCount || 0})
                  </span>
                )}
                {r.verifiedPurchase && <span className="bg-green-100 text-green-700 text-xs font-black px-2.5 py-1 rounded-full"><Check size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("যাচাইকৃত ক্রেতা", "Verified Purchase")}</span>}
                {r.status === "hidden"
                  ? <span className="bg-slate-200 text-slate-600 text-xs font-black px-2.5 py-1 rounded-full">{L("লুকানো", "Hidden")}</span>
                  : <span className="bg-green-50 text-green-700 text-xs font-black px-2.5 py-1 rounded-full"><Check size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("অনুমোদিত", "Approved")}</span>}
                {(r.reports?.length || 0) > 0 && <span className="bg-red-100 text-red-700 text-xs font-black px-2.5 py-1 rounded-full"><Flag size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {r.reports.length} {L("রিপোর্ট", "reports")}</span>}
                <span className="text-xs text-slate-400 ml-auto">{fmtDate(r.createdAt)}</span>
              </div>
              <div className="mt-2 rounded-2xl border border-purple-100 bg-purple-50/70 p-3"><ol className="space-y-1.5"><li className="flex items-center gap-2.5 rounded-xl bg-white px-2.5 py-2"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-purple-600 text-xs font-black text-white">1</span><span className="min-w-0"><span className="block text-xs font-black uppercase tracking-wide text-purple-700">{L("অ্যাকাউন্ট", "Account")}</span><b className="block break-words text-sm text-slate-900">{r.accountName || r.user?.name}</b></span></li><li className="flex items-center gap-2.5 rounded-xl bg-white px-2.5 py-2 shadow-sm"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-purple-600 text-xs font-black text-white">2</span><span className="min-w-0"><span className="block text-xs font-black uppercase tracking-wide text-purple-700">{L("ডেলিভারি নাম", "Delivery name")}</span><b className="block break-words text-sm text-slate-900">{r.deliveryName || r.orderName || r.displayName}</b></span></li></ol><p className="mt-2 text-xs font-semibold text-slate-500 break-words">{L("রিভিউতে দেখাচ্ছে", "Review shows")}: <b className="text-slate-700">{r.displayName}</b> ({r.displayNameChoice === "account" ? L("অ্যাকাউন্টের নাম", "account name") : L("ডেলিভারির নাম", "delivery name")}) • {r.user?.email}{r.user?.phone ? ` • ${r.user.phone}` : ""}</p></div>
              {r.order && (
                <p className="text-xs text-slate-500 mt-0.5 break-words">
                  <ReceiptText size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("অর্ডার", "Order")} {r.order.orderNumber} • {r.order.status} • {r.order.paymentStatus}
                  {r.editedAt ? ` •  ${L("বদলানো হয়েছে", "Edited")} ${fmtDate(r.editedAt)}` : ""}
                </p>
              )}
              {r.comment && <p className="mt-1.5 text-slate-700 break-words">{r.comment}</p>}
              {r.images?.length > 0 && <div className="mt-2 flex gap-2 overflow-x-auto no-scrollbar">
                {r.images.map((src: string, i: number) => <a key={i} href={src} target="_blank" rel="noreferrer" className="shrink-0"><img decoding="async" loading="lazy" src={optimizedImage(src, 320)} alt="" className="w-20 h-20 object-cover rounded-xl" /></a>)}
              </div>}
              {/* King: shop reply with verified badge, shown under the review */}
              <div className="mt-3 bg-purple-50 border border-purple-100 rounded-2xl p-3">
                <p className="font-black text-sm flex flex-wrap items-center gap-2"><MessageCircle size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("দোকানের উত্তর", "Shop reply")}
                  <span className="bg-blue-600 text-white text-[11px] font-black px-2 py-0.5 rounded-full"><Check size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("যাচাইকৃত দোকান", "Verified Shop")}</span>
                  {r.reply?.text && <span className="text-xs text-slate-500 font-bold">{r.reply.byRole === "operator" ? L("অপারেটর", "Operator") : L("অ্যাডমিন", "Admin")} • {r.reply.byName} • {r.reply.at ? fmtDate(r.reply.at) : ""}{r.reply.editedAt ? ` • ${L("বদলানো", "Edited")}` : ""}</span>}
                </p>
                <textarea rows={2} maxLength={1000} aria-label={L("কাস্টমারকে উত্তর", "Reply to the customer")} value={replyDraft[r._id] ?? r.reply?.text ?? ""}
                  onChange={e => setReplyDraft(d => ({ ...d, [r._id]: e.target.value }))}
                  placeholder={L("কাস্টমারকে উত্তর লিখুন…", "Reply to the customer…")}
                  className="mt-2 w-full border-2 border-purple-100 rounded-xl px-3 py-2.5 bg-white outline-none focus:border-purple-400 text-sm" />
                <div className="mt-2 flex flex-wrap gap-2 text-sm font-black">
                  <button disabled={replyBusy === r._id} onClick={() => saveReply(r)} className="grad text-white min-h-[44px] px-4 py-2 rounded-full disabled:opacity-50">
                    {replyBusy === r._id ? L("পাঠানো হচ্ছে…", "Sending…") : r.reply?.text ? L("উত্তর বদলান", "Edit reply") : L("উত্তর দিন", "Post reply")}</button>
                  {r.reply?.text && <button onClick={() => deleteReply(r)} className="bg-red-100 text-red-700 min-h-[44px] px-4 py-2 rounded-full">{L("উত্তর মুছুন", "Delete reply")}</button>}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-sm font-black">
                {r.status === "hidden"
                  ? <button onClick={() => act(r, "approved")} className="bg-green-100 text-green-700 min-h-[44px] px-4 py-2 rounded-full"><Check size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("অনুমোদন করুন", "Approve")}</button>
                  : <button onClick={() => act(r, "hidden")} className="bg-amber-100 text-amber-700 min-h-[44px] px-4 py-2 rounded-full">{L("লুকান", "Hide")}</button>}
                <button onClick={() => act(r, "delete")} className="bg-red-100 text-red-700 min-h-[44px] px-4 py-2 rounded-full">{L("মুছুন", "Delete")}</button>
              </div>
            </article>
          ))}
      </div>
    </div>
  );
}
