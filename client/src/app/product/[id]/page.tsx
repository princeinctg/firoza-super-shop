"use client";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ProductCard, Reveal, WishlistButton, addToLocalCart, buyNow } from "@/components/ui";
import ShareButton from "@/components/ShareButton";
import { api, taka, FALLBACK_PRODUCTS } from "@/lib/api";
import { useLang, categoryLabel } from "@/lib/i18n";

export default function ProductPage() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const { id } = useParams() as { id: string };
  const router = useRouter();
  const [p, setP] = useState<any>(null);
  const [related, setRelated] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [coupons, setCoupons] = useState<any[]>([]);
  const [qty, setQty] = useState(1);
  const [img, setImg] = useState(0);
  useEffect(() => {
    api("/api/products/" + id)
      .then(d => { setP(d.data); setRelated(d.related || []); setReviews(d.reviews || []); setCoupons(d.coupons || []); })
      .catch(() => setP({ notFound: true }));
  }, [id]);
  if (p?.notFound) return <div className="py-16 text-center"><p className="text-6xl">😕</p><h1 className="text-2xl font-black mt-3">{L("পণ্যটি পাওয়া যায়নি", "Product not found")}</h1><p className="text-slate-500 mt-2">{L("পণ্যটি হয়তো শেষ হয়ে গেছে বা লিংকটি ভুল।", "This product may be sold out or the link is wrong.")}</p><a href="/shop" className="grad text-white font-black px-6 py-3 rounded-full inline-block mt-5">{L("সব পণ্য দেখুন", "View All Products")}</a></div>;
  if (!p) return <div className="py-16 grid sm:grid-cols-2 gap-6"><div className="bg-white rounded-3xl aspect-square animate-pulse" /><div className="bg-white rounded-3xl animate-pulse" /></div>;
  const out = p.availableStock === 0;
  return (
    <div className="pt-6">
      <div className="grid md:grid-cols-2 gap-6 lg:gap-10">
        <Reveal>
          <div className="bg-gradient-to-br from-purple-50 via-pink-50 to-cyan-50 rounded-3xl w-full aspect-square max-h-[440px] sm:max-h-[520px] mx-auto grid place-items-center overflow-hidden relative">
            {p.images?.[img] ? <img src={p.images[img]} alt={p.name} className="absolute inset-0 w-full h-full object-cover" /> : <span className="text-7xl sm:text-8xl">🛍️</span>}
            {p.discountPercent > 0 && <span className="absolute top-4 left-4 grad text-white font-bold px-3 py-1 rounded-full">-{p.discountPercent}% {L("ছাড়", "OFF")}</span>}
          </div>
          {p.images?.length > 1 && <div className="flex gap-2 mt-3 overflow-x-auto no-scrollbar pb-1">{p.images.map((src: string, i: number) => (
            <button key={i} onClick={() => setImg(i)} className={`w-16 h-16 shrink-0 rounded-xl overflow-hidden border-2 ${i === img ? "border-purple-600" : "border-transparent"}`}><img src={src} alt="" className="w-full h-full object-cover" /></button>
          ))}</div>}
        </Reveal>
        <Reveal delay={0.1}>
          <span className="text-purple-600 font-bold uppercase text-sm">{p.brand?.name} • {categoryLabel(p.category?.name, lang)}</span>
          <h1 className="text-2xl sm:text-4xl font-black mt-1 break-words">{p.name}</h1>
          <p className="text-slate-500 mt-1">{L("পণ্য কোড", "SKU")}: {p.sku || "-"} • {p.packageSize} • ⭐ {Number(p.rating || 0).toFixed(1)} ({p.reviewCount || 0} {t("reviews")})</p>
          <div className="mt-4 flex flex-wrap items-end gap-x-3 gap-y-1">
            <span className="text-4xl font-black text-purple-700">{taka(p.effectivePrice ?? p.price)}</span>
            {p.discountPrice && p.discountPrice < p.price && <span className="text-xl text-slate-400 line-through">{taka(p.price)}</span>}
          </div>
          <p className={`mt-2 font-bold ${out ? "text-red-600" : "text-green-600"}`}>{out ? t("outOfStock") : `${t("inStock")} (${p.availableStock} ${t("available")})`}</p>
          {coupons.length > 0 && (
            <div className="mt-4 bg-gradient-to-r from-purple-50 to-pink-50 border border-purple-100 rounded-2xl p-3">
              <p className="text-sm font-black text-purple-800">{L("🎟️ এই পণ্যের কুপন — চাপলেই ছাড়সহ চেকআউট!", "🎟️ Coupon for this product — tap for discount checkout!")}</p>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {coupons.map((c: any) => (
                  <button key={c.code} disabled={out} onClick={() => { try { localStorage.setItem("firoza-pending-coupon", c.code); } catch {} buyNow(p, qty); }}
                    className="bg-white border-2 border-dashed border-purple-300 text-purple-700 text-sm font-black px-3 py-1.5 rounded-full hover:bg-purple-100 disabled:opacity-40">🎟️ {c.code} • {c.discountType === "percent" ? `${c.discountValue}%` : `৳${c.discountValue}`} {L("ছাড়", "OFF")}</button>
                ))}
              </div>
            </div>
          )}
          <p className="mt-4 text-slate-600 leading-relaxed">{p.description}</p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <div className="flex items-center border-2 rounded-full">
              <button className="px-4 py-2 text-lg" aria-label={t("decrease")} onClick={() => setQty(Math.max(1, qty - 1))}>−</button>
              <span className="w-8 text-center font-bold">{qty}</span>
              <button className="px-4 py-2 text-lg" aria-label={t("increase")} onClick={() => setQty(qty + 1)}>+</button>
            </div>
            <button disabled={out} onClick={() => addToLocalCart(p, qty)} className="grad text-white font-bold px-7 py-3 rounded-full disabled:opacity-40">{t("addToCart")}</button>
            <button disabled={out} onClick={() => buyNow(p, qty)} className="bg-slate-900 text-white font-bold px-7 py-3 rounded-full disabled:opacity-40">{t("buyNow")}</button>
            <WishlistButton p={p} big />
            <ShareButton big title={`${p.name} — Firoza Super Shop`} text={`🛍️ ${p.name} — ${taka(p.effectivePrice ?? p.price)} | Firoza Super Shop (আসল পণ্য, ক্যাশ অন ডেলিভারি, হালিশহর এল ব্লকে ডেলিভারি ফ্রি)`} path={`/product/${p.slug || p._id}`} />
          </div>
          <div className="mt-6 grid grid-cols-3 gap-2 text-center text-xs sm:text-sm">
            {[t("fastDelivery"), t("hundredOriginal"), t("sevenDayReturn")].map(x => <div key={x} className="bg-white rounded-2xl py-3 px-1 shadow-sm font-medium break-words">{x}</div>)}
          </div>
        </Reveal>
      </div>

      <Reveal className="mt-12">
        <h2 className="text-2xl font-black mb-4">{t("reviews")}</h2>
        {reviews.length === 0 ? <p className="text-slate-500 bg-white rounded-2xl p-5">{t("noReviews")}</p>
          : reviews.map((r: any) => <div key={r._id} className="bg-white rounded-2xl p-4 mb-2 shadow-sm"><b>{r.user?.name}</b> {"⭐".repeat(r.rating)}<p className="text-slate-600">{r.comment}</p></div>)}
      </Reveal>

      {related.length > 0 && (
        <section className="mt-12">
          <h2 className="text-2xl font-black mb-4">{t("relatedProducts")}</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 min-w-0">
            {related.map((r, i) => <ProductCard key={r._id} p={r} delay={(i % 4) * 0.06} />)}
          </div>
        </section>
      )}
    </div>
  );
}
