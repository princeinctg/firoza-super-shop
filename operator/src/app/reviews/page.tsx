"use client";
import { useEffect, useState } from "react";
import { api, fmtDate } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import AppIcon from "@/components/AppIcon";
import { optimizedImage } from "@/lib/image";

// King: operator can reply to customer reviews (verified shop badge
// under the review on customer/guest). No moderation powers here —
// approve/hide/delete review stays admin-only, and the server never
// sends customer email/phone to operators.
export default function OperatorReviewsPage() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [rows, setRows] = useState<any[] | null>(null);
  const [meId, setMeId] = useState("");
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");

  async function load() {
    try { const d = await api("/api/staff/reviews"); setRows(d.data || []); }
    catch (e: any) { setRows([]); setMsg(e?.message || ""); }
  }
  useEffect(() => {
    load();
    api("/api/auth/me").then(d => setMeId(String(d.user?.id || d.user?._id || ""))).catch(() => {});
    /* eslint-disable-next-line */
  }, []);

  async function saveReply(r: any) {
    const text = (draft[r._id] ?? r.reply?.text ?? "").trim();
    if (!text) { setMsg(L("উত্তর লিখুন", "Write a reply")); return; }
    setBusy(r._id);
    try {
      await api(`/api/staff/reviews/${r._id}/reply`, { method: "PUT", body: JSON.stringify({ text }) });
      setMsg(L("উত্তর প্রকাশ হয়েছে, কাস্টমার notification পেয়েছে", "Reply published, customer notified"));
      load();
    } catch (e: any) { setMsg(e?.message || ""); }
    setBusy("");
  }
  async function deleteReply(r: any) {
    if (!confirm(L("আপনার উত্তর মুছে ফেলবেন?", "Delete your reply?"))) return;
    try { await api(`/api/staff/reviews/${r._id}/reply`, { method: "DELETE" }); setMsg(L("উত্তর মুছে গেছে", "Reply deleted")); load(); }
    catch (e: any) { setMsg(e?.message || ""); }
  }

  const stars = (n: number) => { const v = Math.min(5, Math.max(0, Math.round(Number(n) || 0)));
    return (<span className="inline-flex items-center gap-0.5" role="img" aria-label={`${v}/5`}>
      {[1, 2, 3, 4, 5].map(i => <AppIcon key={i} kind="star" size={15} className={i <= v ? "fill-amber-400 text-amber-500" : "text-slate-300"} />)}
    </span>); };

  return (
    <div className="min-w-0">
      <h1 className="flex items-center gap-2 text-2xl sm:text-3xl font-black"><AppIcon kind="star" size={26} className="fill-amber-400 text-amber-500" />{L("রিভিউসমূহ", "Reviews")}</h1>
      <p className="text-slate-500 mt-1 text-sm">{L("কাস্টমার রিভিউতে উত্তর দিন — উত্তরটি যাচাইকৃত দোকান ব্যাজসহ রিভিউয়ের নিচে দেখাবে।", "Reply to customer reviews — your reply shows under the review with the Verified Shop badge.")}</p>
      {msg && <p className="mt-3 bg-purple-50 border border-purple-100 text-purple-800 font-bold rounded-2xl px-4 py-2.5 text-sm">{msg}</p>}
      <div className="mt-4 space-y-3">
        {rows === null ? <div className="bg-white rounded-2xl h-32 animate-pulse" />
          : rows.length === 0 ? <p className="bg-white rounded-2xl p-6 text-center text-slate-500">{L("কোনো রিভিউ নেই।", "No reviews.")}</p>
          : rows.map((r: any) => {
            const ownReply = !r.reply?.text || String(r.reply.by) === meId;
            return (
              <article key={r._id} className={`bg-white rounded-2xl shadow-sm p-4 min-w-0 ${r.status === "hidden" ? "opacity-60" : ""}`}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <b className="break-words">{r.product?.name || "-"}</b>
                  {stars(r.rating)}
                  {r.verifiedPurchase && <span className="inline-flex items-center gap-1 bg-green-100 text-green-700 text-xs font-black px-2 py-0.5 rounded-full"><AppIcon kind="verified" size={13} />{L("যাচাইকৃত ক্রেতা", "Verified Purchase")}</span>}
                  {r.status === "hidden" && <span className="bg-slate-200 text-slate-600 text-xs font-black px-2 py-0.5 rounded-full">{L("লুকানো", "Hidden")}</span>}
                  <span className="text-xs text-slate-400 ml-auto">{fmtDate(r.createdAt)}</span>
                </div>
                <div className="mt-2 rounded-2xl border border-purple-100 bg-purple-50/70 p-3"><ol className="space-y-1.5"><li className="flex items-center gap-2.5 rounded-xl bg-white px-2.5 py-2 shadow-sm"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-purple-600 text-xs font-black text-white">1</span><span className="min-w-0"><span className="block text-xs font-black uppercase tracking-wide text-purple-700">{L("অ্যাকাউন্ট", "Account")}</span><b className="block break-words text-sm text-slate-900">{r.accountName || r.user?.name}</b></span></li><li className="flex items-center gap-2.5 rounded-xl bg-white px-2.5 py-2 shadow-sm"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-purple-600 text-xs font-black text-white">2</span><span className="min-w-0"><span className="block text-xs font-black uppercase tracking-wide text-purple-700">{L("ডেলিভারি নাম", "Delivery name")}</span><b className="block break-words text-sm text-slate-900">{r.deliveryName || r.orderName || r.displayName}</b></span></li></ol><p className="mt-2 text-xs font-semibold text-slate-500 break-words">{L("রিভিউতে দেখাচ্ছে", "Review shows")}: <b className="text-slate-700">{r.displayName}</b> ({r.displayNameChoice === "account" ? L("অ্যাকাউন্টের নাম", "account name") : L("ডেলিভারির নাম", "delivery name")})</p></div>
                {r.comment && <p className="mt-1.5 text-slate-700 break-words">{r.comment}</p>}
                {r.images?.length > 0 && <div className="mt-2 flex gap-2 overflow-x-auto no-scrollbar">
                  {r.images.map((src: string, i: number) => <a key={i} href={src} target="_blank" rel="noreferrer" aria-label={L(`রিভিউয়ের ছবি ${i + 1} বড় করে দেখুন (নতুন ট্যাব)`, `Open review photo ${i + 1} full size (new tab)`)} className="shrink-0 rounded-xl"><img decoding="async" loading="lazy" src={optimizedImage(src, 320)} alt="" className="w-20 h-20 object-cover rounded-xl" /></a>)}
                </div>}
                <div className="mt-3 bg-purple-50 border border-purple-100 rounded-2xl p-3">
                  <p className="font-black text-sm flex flex-wrap items-center gap-2"><AppIcon kind="message" size={16} className="text-purple-600" />{L("দোকানের উত্তর", "Shop reply")}
                    <span className="inline-flex items-center gap-1 bg-blue-600 text-white text-[11px] font-black px-2 py-0.5 rounded-full"><AppIcon kind="verified" size={12} />{L("যাচাইকৃত দোকান", "Verified Shop")}</span>
                    {r.reply?.text && <span className="text-xs text-slate-500 font-bold">{r.reply.byRole === "operator" ? L("অপারেটর", "Operator") : L("অ্যাডমিন", "Admin")} • {r.reply.byName} • {r.reply.at ? fmtDate(r.reply.at) : ""}{r.reply.editedAt ? ` • ${L("বদলানো", "Edited")}` : ""}</span>}
                  </p>
                  {ownReply ? (<>
                    <textarea aria-label={L("কাস্টমারকে উত্তর লিখুন", "Reply to the customer")} rows={2} maxLength={1000} value={draft[r._id] ?? r.reply?.text ?? ""}
                      onChange={e => setDraft(d => ({ ...d, [r._id]: e.target.value }))}
                      placeholder={L("কাস্টমারকে উত্তর লিখুন…", "Reply to the customer…")}
                      className="mt-2 w-full border-2 border-purple-100 rounded-xl px-3 py-2.5 bg-white outline-none focus:border-purple-400 text-sm" />
                    <div className="mt-2 flex flex-wrap gap-2 text-sm font-black">
                      <button disabled={busy === r._id} onClick={() => saveReply(r)} className="grad inline-flex items-center gap-1.5 text-white px-4 py-2 rounded-full disabled:opacity-50"><AppIcon kind="send" size={14} />
                        {busy === r._id ? L("পাঠানো হচ্ছে…", "Sending…") : r.reply?.text ? L("উত্তর বদলান", "Edit reply") : L("উত্তর দিন", "Post reply")}</button>
                      {r.reply?.text && <button onClick={() => deleteReply(r)} className="inline-flex items-center gap-1.5 bg-red-100 text-red-700 px-4 py-2 rounded-full"><AppIcon kind="trash" size={14} />{L("উত্তর মুছুন", "Delete reply")}</button>}
                    </div>
                  </>) : (
                    <p className="mt-1.5 text-slate-700 break-words">{r.reply.text}
                      <span className="block text-xs text-slate-400 mt-1">{L("এই উত্তর অন্যের — বদলাতে অ্যাডমিন লাগবে।", "Another staff reply — admin can edit it.")}</span></p>
                  )}
                </div>
              </article>
            );
          })}
      </div>
    </div>
  );
}
