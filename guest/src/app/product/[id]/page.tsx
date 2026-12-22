"use client";
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { ProductCard, Reveal, WishlistButton, addToLocalCart, buyNow } from "@/components/ui";
import ShareButton from "@/components/ShareButton";
import ProductReviews from "@/components/ProductReviews";
import { api, taka } from "@/lib/api";
import { useLang, categoryLabel } from "@/lib/i18n";

// King: Daraz-style professional product details — organized image/info
// proportion, clear price/discount/stock, big buy buttons, share row,
// description, verified reviews, related. Mobile/tablet/desktop responsive.
export default function ProductPage() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const { id } = useParams() as { id: string };
  const [p, setP] = useState<any>(null);
  const [related, setRelated] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [coupons, setCoupons] = useState<any[]>([]);
  const [qty, setQty] = useState(1);
  const [img, setImg] = useState(0);
  useEffect(() => {
    api("/api/products/" + id)
      .then(d => { setP(d.data); setRelated(d.related || []); setReviews(d.reviews || []); setSummary(d.reviewSummary || null); setCoupons(d.coupons || []); })
      .catch(() => setP({ notFound: true }));
  }, [id]);
  if (p?.notFound) return <div className="py-16 text-center"><p className="text-6xl">😕</p><h1 className="text-2xl font-black mt-3">{L("পণ্যটি পাওয়া যায়নি", "Product not found")}</h1><p className="text-slate-500 mt-2">{L("পণ্যটি হয়তো শেষ হয়ে গেছে বা লিংকটি ভুল।", "This product may be sold out or the link is wrong.")}</p><a href="/shop" className="grad text-white font-black px-6 py-3 rounded-full inline-block mt-5">{L("সব পণ্য দেখুন", "View All Products")}</a></div>;
  if (!p) return <div className="py-10 grid md:grid-cols-2 gap-6"><div className="bg-white rounded-3xl aspect-square animate-pulse" /><div className="bg-white rounded-3xl min-h-[320px] animate-pulse" /></div>;
  const out = p.availableStock === 0;
  const save = p.discountPrice && p.discountPrice < p.price ? p.price - p.discountPrice : 0;
  return (
    <div className="pt-4 sm:pt-6 pb-4 min-w-0">
      <nav className="text-sm text-slate-500 font-medium mb-3 flex flex-wrap gap-1 items-center">
        <a href="/" className="hover:text-purple-700">{L("হোম", "Home")}</a><span>›</span>
        <a href="/shop" className="hover:text-purple-700">{L("দোকান", "Shop")}</a>
        {p.category?.name && <><span>›</span><span>{categoryLabel(p.category.name, lang)}</span></>}
        <span>›</span><span className="text-purple-700 font-bold truncate max-w-[45vw]">{p.name}</span>
      </nav>

      <div className="bg-white rounded-3xl shadow-sm p-3 sm:p-5 lg:p-7 grid md:grid-cols-2 gap-5 lg:gap-10 min-w-0">
        <div className="min-w-0">
          <div className="bg-gradient-to-br from-purple-50 via-pink-50 to-cyan-50 rounded-2xl w-full aspect-square max-h-[420px] sm:max-h-[500px] mx-auto grid place-items-center overflow-hidden relative">
            {p.images?.[img] ? <img src={p.images[img]} alt={p.name} className="absolute inset-0 w-full h-full object-contain bg-white" /> : <span className="text-7xl sm:text-8xl">🛍️</span>}
            {p.discountPercent > 0 && <span className="absolute top-3 left-3 grad text-white font-black px-3 py-1 rounded-full text-sm">-{p.discountPercent}% {L("ছাড়", "OFF")}</span>}
            {out && <span className="absolute top-3 right-3 bg-red-600 text-white font-black px-3 py-1 rounded-full text-sm">{t("outOfStock")}</span>}
          </div>
          {p.images?.length > 1 && <div className="flex gap-2 mt-3 overflow-x-auto no-scrollbar pb-1">{p.images.map((src: string, i: number) => (
            <button key={i} onClick={() => setImg(i)} className={`w-16 h-16 shrink-0 rounded-xl overflow-hidden border-2 bg-white ${i === img ? "border-purple-600" : "border-slate-200"}`}><img src={src} alt="" className="w-full h-full object-cover" /></button>
          ))}</div>}
        </div>

        <div className="min-w-0 flex flex-col">
          <span className="text-purple-600 font-black uppercase text-xs sm:text-sm tracking-wide">{p.brand?.name}{p.brand?.name && p.category?.name ? " • " : ""}{categoryLabel(p.category?.name, lang)}</span>
          <h1 className="text-[22px] leading-snug sm:text-3xl lg:text-4xl font-black mt-1 break-words">{p.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-500">
            <span className="font-bold text-amber-500">★ {Number(summary?.average ?? p.rating ?? 0).toFixed(1)}</span>
            <a href="#reviews" className="font-bold text-purple-700">({summary?.total ?? p.reviewCount ?? 0} {t("reviews")})</a>
            {p.sku && <span>{L("পণ্য কোড", "SKU")}: {p.sku}</span>}
            {p.packageSize && <span>{p.packageSize}</span>}
            {p.soldCount > 0 && <span>{p.soldCount} {L("টি বিক্রি হয়েছে", "sold")}</span>}
          </div>

          <div className="mt-4 bg-gradient-to-r from-purple-50 to-pink-50 rounded-2xl px-4 py-3">
            <div className="flex flex-wrap items-end gap-x-3 gap-y-1">
              <span className="text-3xl sm:text-4xl font-black text-purple-700">{taka(p.effectivePrice ?? p.price)}</span>
              {save > 0 && <span className="text-lg text-slate-400 line-through font-bold">{taka(p.price)}</span>}
              {save > 0 && <span className="bg-green-100 text-green-700 text-sm font-black px-2.5 py-1 rounded-full">{L("সাশ্রয়", "Save")} {taka(save)}</span>}
            </div>
            <p className={`mt-1.5 font-black text-sm ${out ? "text-red-600" : "text-green-600"}`}>
              {out ? `❌ ${t("outOfStock")}` : `✅ ${t("inStock")} (${p.availableStock} ${t("available")})`}
            </p>
          </div>

          {coupons.length > 0 && (
            <div className="mt-3 border-2 border-dashed border-purple-200 rounded-2xl p-3">
              <p className="text-sm font-black text-purple-800">{L("🎟️ এই পণ্যের কুপন — চাপলেই ছাড়সহ চেকআউট!", "🎟️ Coupon for this product — tap for discount checkout!")}</p>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {coupons.map((c: any) => (
                  <button key={c.code} disabled={out} onClick={() => { try { localStorage.setItem("firoza-pending-coupon", c.code); } catch {} buyNow(p, qty); }}
                    className="bg-purple-50 border-2 border-dashed border-purple-300 text-purple-700 text-sm font-black px-3 py-1.5 rounded-full hover:bg-purple-100 disabled:opacity-40">🎟️ {c.code} • {c.discountType === "percent" ? `${c.discountValue}%` : `৳${c.discountValue}`} {L("ছাড়", "OFF")}</button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-5">
            <p className="text-sm font-black text-slate-600 mb-2">{L("পরিমাণ", "Quantity")}</p>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center border-2 border-purple-100 rounded-full overflow-hidden">
                <button className="px-4 py-2.5 text-lg font-black" aria-label={t("decrease")} onClick={() => setQty(Math.max(1, qty - 1))}>−</button>
                <span className="w-10 text-center font-black">{qty}</span>
                <button className="px-4 py-2.5 text-lg font-black" aria-label={t("increase")} onClick={() => setQty(Math.min(out ? 1 : p.availableStock || 99, qty + 1))}>+</button>
              </div>
              <WishlistButton p={p} big />
              <ShareButton big title={`${p.name} — Firoza Super Shop`} text={`🛍️ ${p.name} — ${taka(p.effectivePrice ?? p.price)} | Firoza Super Shop (আসল পণ্য, ক্যাশ অন ডেলিভারি, হালিশহর এল ব্লকে ডেলিভারি ফ্রি)`} path={`/product/${p.slug || p._id}`} />
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <button disabled={out} onClick={() => addToLocalCart(p, qty)} className="grad text-white font-black px-4 py-3.5 rounded-full disabled:opacity-40 text-[15px] sm:text-base">🛒 {t("addToCart")}</button>
              <button disabled={out} onClick={() => buyNow(p, qty)} className="bg-slate-900 text-white font-black px-4 py-3.5 rounded-full disabled:opacity-40 text-[15px] sm:text-base">⚡ {t("buyNow")}</button>
            </div>
          </div>

          <div className="mt-5 grid grid-cols-3 gap-2 text-center text-xs sm:text-sm">
            {[t("fastDelivery"), t("hundredOriginal"), t("sevenDayReturn")].map(x => <div key={x} className="bg-slate-50 rounded-2xl py-3 px-1 font-bold break-words">{x}</div>)}
          </div>
        </div>
      </div>

      {(p.description || (p.specifications && Object.keys(p.specifications).length > 0)) && (
        <section className="mt-6 bg-white rounded-3xl shadow-sm p-4 sm:p-6 min-w-0">
          <h2 className="text-xl sm:text-2xl font-black">{L("পণ্যের বিবরণ", "Product Description")}</h2>
          {p.description && <p className="mt-3 text-slate-700 leading-relaxed whitespace-pre-line break-words">{p.description}</p>}
          {p.specifications && Object.keys(p.specifications).length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-sm min-w-[280px]">
                <tbody>{Object.entries(p.specifications).map(([k, v]: any) => (
                  <tr key={k} className="border-b border-slate-100"><td className="py-2 pr-4 font-black text-slate-600 w-2/5">{k}</td><td className="py-2 break-words">{String(v)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <div id="reviews" className="scroll-mt-24">
        <ProductReviews productId={String(p._id)} initialReviews={reviews} initialSummary={summary} guest />
      </div>

      {related.length > 0 && (
        <section className="mt-10">
          <h2 className="text-xl sm:text-2xl font-black mb-4">{t("relatedProducts")}</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 min-w-0">
            {related.map((r, i) => <ProductCard key={r._id} p={r} delay={(i % 4) * 0.06} />)}
          </div>
        </section>
      )}
    </div>
  );
}
