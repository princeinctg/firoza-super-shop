"use client";
import { useEffect, useRef, useState } from "react";
import { api, token, fmtDate } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { Star, BadgeCheck, Camera, ImagePlus, Pencil, Trash2, Flag, X, Settings, ChevronDown, Check } from "lucide-react";
import { optimizedImage } from "@/lib/image";
import { nativeBridge, openAppSettings, permissionStatus, requestCameraPermission } from "@/lib/push";

// King: Daraz-style verified reviews. Only a customer whose order is
// Paid (not Cancelled/Refunded) can review (backend enforces), one per
// order item, own edit/delete,
// report others. Guest panel = read-only public reviews.
const STAR_LABELS_BN = ["", "খুব খারাপ", "খারাপ", "মোটামুটি", "ভালো", "অসাধারণ"];
const STAR_LABELS_EN = ["", "Very bad", "Bad", "Average", "Good", "Excellent"];

function Stars({ value, size = "text-lg" }: { value: number; size?: string }) {
  const px = size.includes("xl") ? 20 : 17;
  return <span className="inline-flex items-center gap-0.5 leading-none" aria-label={`${value}/5`}>
    {[1, 2, 3, 4, 5].map(i => <Star key={i} size={px} className={i <= Math.round(value) ? "text-amber-400" : "text-slate-300"} fill="currentColor" aria-hidden="true" />)}
  </span>;
}

async function fileToDataUrl(file: File): Promise<string> {
  const raw = await new Promise<string>((res, rej) => {
    const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(file);
  });
  // Compress so review photos stay small in DB.
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = raw;
    });
    const scale = Math.min(1, 800 / Math.max(img.width, img.height));
    if (scale >= 1 && raw.length < 350_000) return raw;
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
    const webp = c.toDataURL("image/webp", 0.75); return webp.startsWith("data:image/webp") ? webp : c.toDataURL("image/jpeg", 0.75);
  } catch { return raw; }
}

export default function ProductReviews({ productId, initialReviews, initialSummary, guest = false, onSummary }:
  { productId: string; initialReviews: any[]; initialSummary: any; guest?: boolean; onSummary?: (s: any) => void }) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [reviews, setReviews] = useState<any[]>(initialReviews || []);
  const [summary, setSummary] = useState<any>(initialSummary || { average: 0, total: 0, distribution: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 } });
  const [sort, setSort] = useState("latest");
  const [eligible, setEligible] = useState<any[]>([]);
  const [myReviews, setMyReviews] = useState<any[]>([]);
  const [me, setMe] = useState<any>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [orderKey, setOrderKey] = useState("");
  const [editing, setEditing] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [cameraDenied, setCameraDenied] = useState(false);
  const [nameChoice, setNameChoice] = useState<"delivery" | "account">("delivery");
  const [nameOpen, setNameOpen] = useState(false);
  const nameBoxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!nameOpen) return;
    const close = (e: MouseEvent | TouchEvent) => {
      if (nameBoxRef.current && !nameBoxRef.current.contains(e.target as Node)) setNameOpen(false);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setNameOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("touchstart", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("touchstart", close); document.removeEventListener("keydown", esc); };
  }, [nameOpen]);

  async function load(nextSort = sort) {
    try {
      const d = await api(`/api/products/${productId}/reviews?sort=${nextSort}`);
      setReviews(d.data || []);
      // King: header rating recalcs with the list — delete/hide/edit
      // never leaves a stale rating on the product page.
      if (d.reviewSummary) { setSummary(d.reviewSummary); onSummary?.(d.reviewSummary); }
    } catch {}
  }
  async function loadEligibility() {
    if (guest || !token()) return;
    try {
      const d = await api(`/api/products/${productId}/reviews/eligibility`);
      setEligible(d.eligible || []); setMyReviews(d.myReviews || []);
      // My Orders / notification deep link preselects that exact item.
      const q = new URLSearchParams(window.location.search);
      const wanted = `${q?.get("reviewOrder") || ""}:${q?.get("reviewItem") || ""}`;
      const picked = (d.eligible || []).find((e: any) => `${e.orderId}:${e.orderItemId}` === wanted) || d.eligible?.[0];
      if (picked) setOrderKey(`${picked.orderId}:${picked.orderItemId}`);
    } catch {}
  }
  useEffect(() => {
    // Deep link from My Orders / notification: land on the form itself.
    if (!guest && eligible.length && window.location.hash === "#review-form")
      document.getElementById("review-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [eligible.length, guest]);
  useEffect(() => {
    try { setMe(JSON.parse(localStorage.getItem("firoza-user") || "null")); } catch {}
    loadEligibility();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);

  async function pickImages(files: FileList | null) {
    if (!files || files.length === 0) return; // cancelled picker: review text still submits
    const picked = Array.from(files).slice(0, 3 - images.length);
    const urls: string[] = [];
    for (const f of picked) {
      if (f.type.startsWith("image/")) urls.push(await fileToDataUrl(f));
      else setMsg(L("শুধু JPG/PNG/WebP ছবি দিন", "Only JPG/PNG/WebP photos"));
    }
    if (urls.length) { setCameraDenied(false); setImages(prev => [...prev, ...urls].slice(0, 3)); }
  }
  // King: picture access on tap only (never forced at startup). Camera
  // permission is requested when Take photo is tapped; gallery uses the
  // Android photo picker (no broad storage permission needed).
  function onTakePhoto() {
    // King 2026-12-24 bug: requesting CAMERA permission in the same tap
    // as the file input made the permission dialog collide with the
    // WebView file chooser and the camera never opened. The native
    // wrapper now opens the camera app directly (ACTION_IMAGE_CAPTURE),
    // which needs no CAMERA permission. Just clear old guidance.
    setCameraDenied(false);
  }

  async function submit() {
    setBusy(true); setMsg("");
    try {
      if (editing) {
        await api(`/api/reviews/${editing._id}`, { method: "PATCH", body: JSON.stringify({ rating, comment, images, displayNameChoice: nameChoice }) });
        setMsg(L("রিভিউ আপডেট হয়েছে", "Review updated"));
      } else {
        const [orderId, orderItemId] = orderKey.split(":");
        await api(`/api/products/${productId}/reviews`, { method: "POST", body: JSON.stringify({ rating, comment, images, orderId, orderItemId, displayNameChoice: nameChoice }) });
        setMsg(L("ধন্যবাদ! রিভিউ প্রকাশ হয়েছে", "Thank you! Review published"));
      }
      setEditing(null); setComment(""); setImages([]); setRating(5); setNameChoice("delivery");
      await load(); await loadEligibility();
    } catch (e: any) { setMsg(e?.message || L("হয়নি, আবার চেষ্টা করুন", "Failed, try again")); }
    setBusy(false);
  }

  async function remove(r: any) {
    if (!confirm(L("নিজের রিভিউ মুছে ফেলবেন?", "Delete your review?"))) return;
    try { await api(`/api/reviews/${r._id}`, { method: "DELETE" }); await load(); await loadEligibility(); }
    catch (e: any) { setMsg(e?.message || ""); }
  }
  async function report(r: any) {
    if (guest || !token()) { setMsg(L("রিপোর্ট করতে লগইন করুন", "Login to report")); return; }
    try { await api(`/api/reviews/${r._id}/report`, { method: "POST", body: JSON.stringify({ reason: "" }) });
      setMsg(L("রিপোর্ট পাঠানো হয়েছে, অ্যাডমিন দেখবে", "Reported — admin will check")); }
    catch (e: any) { setMsg(e?.message || ""); }
  }
  function startEdit(r: any) {
    const mine = myReviews.find((x: any) => String(x._id) === String(r._id));
    setEditing(mine || r); setRating(r.rating); setComment(r.comment || ""); setImages(r.images || []);
    setNameChoice((mine?.displayNameChoice || r.displayNameChoice) === "account" ? "account" : "delivery");
    document.getElementById("review-form")?.scrollIntoView({ behavior: "smooth" });
  }

  const dist = summary.distribution || {};
  const showForm = !guest && token() && (eligible.length > 0 || editing);
  return (
    <section id="reviews" className="mt-10 bg-white rounded-3xl shadow-sm p-4 sm:p-6 min-w-0 scroll-mt-[9.5rem] md:scroll-mt-[13.5rem]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl sm:text-2xl font-black">{L("ক্রেতাদের মতামত", "Customer Reviews")}</h2>
        <select value={sort} onChange={e => { setSort(e.target.value); load(e.target.value); }}
          className="min-h-10 border-2 border-purple-100 rounded-full px-3 py-2 text-sm font-bold bg-white" aria-label={L("সাজান", "Sort")}>
          <option value="latest">{L("সর্বশেষ আগে", "Latest first")}</option>
          <option value="highest">{L("বেশি রেটিং আগে", "Highest rating")}</option>
          <option value="lowest">{L("কম রেটিং আগে", "Lowest rating")}</option>
        </select>
      </div>

      <div className="mt-4 grid sm:grid-cols-[auto_1fr] gap-4 sm:gap-8 items-center bg-gradient-to-r from-purple-50 to-pink-50 rounded-2xl p-4">
        <div className="text-center">
          <p className="text-4xl font-black text-purple-700">{Number(summary.average || 0).toFixed(1)}<span className="text-lg text-slate-400">/5</span></p>
          <Stars value={summary.average || 0} size="text-xl" />
          <p className="text-sm text-slate-500 mt-1">{summary.total || 0} {L("টি যাচাইকৃত মতামত", "verified reviews")}</p>
        </div>
        <div className="space-y-1.5 min-w-0">
          {[5, 4, 3, 2, 1].map(s => (
            <div key={s} className="flex items-center gap-2 text-sm">
              <span className="w-8 shrink-0 font-bold inline-flex items-center gap-1">{s}<Star size={13} className="text-amber-400" fill="currentColor" aria-hidden="true" /></span>
              <div className="flex-1 h-2.5 bg-white rounded-full overflow-hidden min-w-0">
                <div className="h-full grad rounded-full" style={{ width: summary.total ? `${((dist[s] || 0) / summary.total) * 100}%` : "0%" }} />
              </div>
              <span className="w-16 shrink-0 text-slate-500">{dist[s] || 0} ({summary.total ? Math.round(((dist[s] || 0) / summary.total) * 100) : 0}%)</span>
            </div>
          ))}
        </div>
      </div>

      {msg && <p className="mt-3 bg-purple-50 border border-purple-100 text-purple-800 font-bold rounded-2xl px-4 py-2.5 text-sm">{msg}</p>}

      {showForm && (
        <div id="review-form" className="mt-5 border-2 border-dashed border-purple-200 rounded-2xl p-4">
          <h3 className="font-black">{editing ? L("নিজের রিভিউ বদলান", "Edit your review") : L("আপনার মতামত দিন", "Write a Review")}</h3>
          {!editing && eligible.length > 1 && (
            <select value={orderKey} onChange={e => setOrderKey(e.target.value)} className="mt-2 w-full border-2 border-purple-100 rounded-xl px-3 py-2.5 font-bold bg-white">
              {eligible.map(e => <option key={`${e.orderId}:${e.orderItemId}`} value={`${e.orderId}:${e.orderItemId}`}>
                {L("অর্ডার", "Order")} {e.orderNumber} — {fmtDate(e.purchasedAt)}</option>)}
            </select>
          )}
          <div className="mt-3 flex items-center gap-1">
            {[1, 2, 3, 4, 5].map(s => (
              <button key={s} type="button" onClick={() => setRating(s)} aria-label={L(`${s} স্টার`, `${s} star`)}
                className={`grid h-11 w-11 place-items-center leading-none transition active:scale-90 ${s <= rating ? "text-amber-400" : "text-slate-300"}`}><Star size={36} fill="currentColor" aria-hidden="true" /></button>
            ))}
            <span className="ml-2 font-bold text-purple-700">{(lang === "en" ? STAR_LABELS_EN : STAR_LABELS_BN)[rating]}</span>
          </div>
          {(() => {
            const sel = eligible.find(e => `${e.orderId}:${e.orderItemId}` === orderKey) || eligible[0];
            const accountName = editing?.accountName || sel?.accountName || me?.name || "";
            const deliveryName = editing?.deliveryName || editing?.orderName || sel?.deliveryName || accountName;
            const preview = nameChoice === "account" ? accountName : deliveryName;
            const options = [
              { v: "delivery" as const, label: L("ডেলিভারির নাম", "Delivery name"), nm: deliveryName },
              { v: "account" as const, label: L("অ্যাকাউন্টের নাম", "Account name"), nm: accountName },
            ];
            const selected = options.find(o => o.v === nameChoice) || options[0];
            return (
              <div ref={nameBoxRef} className="relative mt-3 max-w-full">
                <button type="button" aria-haspopup="listbox" aria-expanded={nameOpen}
                  aria-label={L("রিভিউতে কোন নাম দেখাবে?", "Which name will show on your review?")}
                  onClick={() => setNameOpen(o => !o)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border-2 border-purple-600 bg-purple-50 px-3 py-1.5 text-left min-h-11">
                  <span className="min-w-0">
                    <span className="block text-[11px] leading-tight font-semibold text-purple-700">{L("রিভিউতে কোন নাম দেখাবে?", "Which name will show on your review?")}</span>
                    <span className="block truncate text-sm leading-tight font-bold text-slate-900">{selected.nm || "—"}</span>
                  </span>
                  <ChevronDown size={18} aria-hidden="true" className={`shrink-0 text-purple-700 transition ${nameOpen ? "rotate-180" : ""}`} />
                </button>
                {nameOpen && (
                  <div role="listbox" aria-label={L("রিভিউর নাম", "Review name")}
                    className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-lg border border-purple-100 bg-white shadow-lg">
                    {options.map((o, idx) => (
                      <button key={o.v} type="button" role="option" aria-selected={nameChoice === o.v}
                        onClick={() => { setNameChoice(o.v); setNameOpen(false); }}
                        className={`flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm min-h-11 ${nameChoice === o.v ? "bg-purple-600 text-white" : "bg-white text-slate-800"}`}>
                        <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-black ${nameChoice === o.v ? "bg-white text-purple-700" : "bg-purple-600 text-white"}`}>{idx + 1}</span>
                        <span className="min-w-0 flex-1 truncate"><b>{o.label}</b> - {o.nm || "—"}</span>
                        {nameChoice === o.v && <Check size={16} aria-hidden="true" className="shrink-0" />}
                      </button>
                    ))}
                  </div>
                )}
                <p className="mt-1.5 text-[13px] text-slate-600">{L("দেখাবে", "Will show")}: <b className="text-slate-900">{preview}</b> ✓ {L("যাচাইকৃত ক্রেতা", "Verified Purchase")}</p>
              </div>
            );
          })()}
          <textarea value={comment} onChange={e => setComment(e.target.value)} rows={3} maxLength={1000}
            placeholder={L("পণ্যটি কেমন লাগলো লিখুন…", "How was the product?")} aria-label={L("পণ্যটি কেমন লাগলো লিখুন…", "How was the product?")}
            className="mt-3 w-full border-2 border-purple-100 rounded-xl px-3 py-2.5 outline-none focus:border-purple-400" />
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {images.map((src, i) => (
              <span key={i} className="relative">
                <img decoding="async" loading="lazy" src={optimizedImage(src, 320)} alt="" className="w-16 h-16 object-cover rounded-xl" />
                <button type="button" onClick={() => setImages(images.filter((_, j) => j !== i))}
                  className="absolute -top-3 -right-3 grid h-10 w-10 place-items-center" aria-label={L("ছবি বাদ দিন", "Remove photo")}><span className="grid h-6 w-6 place-items-center rounded-full bg-red-600 text-white shadow"><X size={13} aria-hidden="true" /></span></button>
              </span>
            ))}
            {images.length < 3 && (
              <>
                <label onClick={onTakePhoto} className="border-2 border-dashed border-purple-300 text-purple-700 font-bold rounded-xl px-4 py-3 cursor-pointer text-sm inline-flex items-center gap-2 min-h-11">
                  <Camera size={17} aria-hidden="true" />{L("ছবি তুলুন", "Take photo")}
                  <input type="file" accept="image/*" capture="environment" className="sr-only absolute opacity-0 pointer-events-none"
                    onChange={e => { pickImages(e.target.files); e.target.value = ""; }} />
                </label>
                <label className="border-2 border-dashed border-purple-300 text-purple-700 font-bold rounded-xl px-4 py-3 cursor-pointer text-sm inline-flex items-center gap-2 min-h-11">
                  <ImagePlus size={17} aria-hidden="true" />{L("গ্যালারি থেকে দিন", "Add from gallery")}
                  <input type="file" accept="image/*" multiple className="sr-only absolute opacity-0 pointer-events-none"
                    onChange={e => { pickImages(e.target.files); e.target.value = ""; }} />
                </label>
              </>
            )}
          </div>
          {cameraDenied && (
            <p className="mt-2 text-sm font-bold text-red-700 bg-red-50 rounded-2xl p-3 flex flex-wrap items-center gap-2">
              {L("ক্যামেরার অনুমতি বন্ধ আছে। Settings থেকে Camera চালু করুন, অথবা গ্যালারি থেকে ছবি দিন। ছবি ছাড়াও রিভিউ দেওয়া যাবে।",
                 "Camera access is off. Turn on Camera in Settings, or add a photo from gallery. You can still submit the review without a photo.")}
              {!!nativeBridge() && <button type="button" onClick={openAppSettings}
                className="border-2 border-red-200 bg-white text-red-700 font-black rounded-full px-4 min-h-11 inline-flex items-center gap-1.5">
                <Settings size={15} aria-hidden="true" />{L("Settings খুলুন", "Open Settings")}</button>}
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button disabled={busy} onClick={submit} className="grad text-white font-black px-6 py-3 rounded-full disabled:opacity-50">
              {busy ? L("পাঠানো হচ্ছে…", "Sending…") : editing ? L("আপডেট করুন", "Update review") : L("রিভিউ প্রকাশ করুন", "Publish review")}
            </button>
            {editing && <button onClick={() => { setEditing(null); setComment(""); setImages([]); setRating(5); }}
              className="border-2 border-slate-200 font-bold px-5 py-3 rounded-full">{L("বাতিল", "Cancel")}</button>}
          </div>
        </div>
      )}
      {!guest && !token() && (
        <p className="mt-4 text-sm text-slate-500 bg-slate-50 rounded-2xl p-3">
          {L("শুধু যাদের পেমেন্ট Paid হয়েছে, তারাই রিভিউ দিতে পারবেন।", "Only verified buyers whose payment is Paid can review.")}{" "}
          <a href="/login" className="inline-flex min-h-10 items-center px-1 text-purple-700 font-black">{L("লগইন করুন", "Login")}</a>
        </p>
      )}
      {!guest && token() && eligible.length === 0 && myReviews.length === 0 && (
        <p className="mt-4 text-sm text-slate-500 bg-slate-50 rounded-2xl p-3">
          {L("এই পণ্যের পেমেন্ট Paid হলেই এখানে রিভিউ দিতে পারবেন।", "Once payment for this product is Paid, you can write a review here.")}
        </p>
      )}

      <div className="mt-5 space-y-3">
        {reviews.length === 0
          ? <p className="text-slate-500 bg-slate-50 rounded-2xl p-5 text-center">{L("এখনো কোনো মতামত নেই।", "No reviews yet.")}</p>
          : reviews.map((r: any) => {
            const mine = me && String(r.user?._id || r.user) === String(me._id || me.id);
            return (
              <article key={r._id} className="border border-slate-100 rounded-2xl p-4 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="w-9 h-9 rounded-full grad text-white grid place-items-center font-black shrink-0">
                    {String(r.displayName || r.orderName || r.user?.name || "?").slice(0, 1).toUpperCase()}</span>
                  <b className="break-words">{r.displayName || r.orderName || r.user?.name || L("ক্রেতা", "Customer")}</b>
                  {r.verifiedPurchase && <span className="bg-green-100 text-green-700 text-xs font-black px-2 py-0.5 rounded-full inline-flex items-center gap-1"><BadgeCheck size={13} aria-hidden="true" />{L("যাচাইকৃত ক্রেতা", "Verified Purchase")}</span>}
                  <span className="text-xs text-slate-400 ml-auto">{fmtDate(r.createdAt)}</span>
                </div>
                <div className="mt-2 flex items-center gap-2"><Stars value={r.rating} />
                  <span className="text-sm font-bold text-slate-500">{(lang === "en" ? STAR_LABELS_EN : STAR_LABELS_BN)[r.rating]}</span></div>
                {r.comment && <p className="mt-1.5 text-slate-700 leading-relaxed break-words">{r.comment}</p>}
                {r.images?.length > 0 && (
                  <div className="mt-2 flex gap-2 overflow-x-auto no-scrollbar">
                    {r.images.map((src: string, i: number) => (
                      <a key={i} href={src} target="_blank" rel="noreferrer" className="shrink-0">
                        <img decoding="async" loading="lazy" src={optimizedImage(src, 320)} alt="" className="w-20 h-20 object-cover rounded-xl" /></a>
                    ))}
                  </div>
                )}
                {r.reply?.text && (
                  <div className="mt-3 ml-3 sm:ml-8 bg-purple-50 border border-purple-100 rounded-2xl p-3 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <img decoding="async" loading="lazy" src="/logo-mark.svg" alt="Firoza Super Shop logo" className="w-6 h-6 rounded-md object-cover shrink-0" />
                      <b className="text-sm break-words">Firoza Super Shop</b>
                      <span className="bg-blue-600 text-white text-[11px] font-black px-2 py-0.5 rounded-full inline-flex items-center gap-1"><BadgeCheck size={12} aria-hidden="true" />{L("যাচাইকৃত দোকান", "Verified Shop")}</span>
                      <span className="text-xs text-slate-400 ml-auto">{r.reply.at ? fmtDate(r.reply.at) : ""}{r.reply.editedAt ? ` • ${L("বদলানো", "Edited")}` : ""}</span>
                    </div>
                    <p className="mt-1.5 text-slate-700 leading-relaxed break-words">{r.reply.text}</p>
                  </div>
                )}
                <div className="mt-3 flex flex-wrap gap-2 text-sm font-bold">
                  {mine && !guest && <>
                    <button onClick={() => startEdit(r)} className="text-purple-700 bg-purple-50 px-3 min-h-10 rounded-full inline-flex items-center gap-1.5"><Pencil size={14} aria-hidden="true" />{L("বদলান", "Edit")}</button>
                    <button onClick={() => remove(r)} className="text-red-600 bg-red-50 px-3 min-h-10 rounded-full inline-flex items-center gap-1.5"><Trash2 size={14} aria-hidden="true" />{L("মুছুন", "Delete")}</button>
                  </>}
                  {!mine && !guest && <button onClick={() => report(r)} className="text-slate-500 bg-slate-50 px-3 min-h-10 rounded-full inline-flex items-center gap-1.5"><Flag size={14} aria-hidden="true" />{L("রিপোর্ট", "Report")}</button>}
                </div>
              </article>
            );
          })}
      </div>
    </section>
  );
}
