"use client";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ProductCard, Reveal, addToLocalCart } from "@/components/ui";
import { api, taka, FALLBACK_PRODUCTS } from "@/lib/api";

export default function ProductPage() {
  const { id } = useParams() as { id: string };
  const router = useRouter();
  const [p, setP] = useState<any>(null);
  const [related, setRelated] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [qty, setQty] = useState(1);
  const [img, setImg] = useState(0);
  useEffect(() => {
    api("/api/products/" + id)
      .then(d => { setP(d.data); setRelated(d.related || []); setReviews(d.reviews || []); })
      .catch(() => setP(FALLBACK_PRODUCTS.find(x => x._id === id) || FALLBACK_PRODUCTS[0]));
  }, [id]);
  if (!p) return <div className="py-16 grid sm:grid-cols-2 gap-6"><div className="bg-white rounded-3xl aspect-square animate-pulse" /><div className="bg-white rounded-3xl animate-pulse" /></div>;
  const out = p.availableStock === 0;
  return (
    <div className="pt-6">
      <div className="grid md:grid-cols-2 gap-6 lg:gap-10">
        <Reveal>
          <div className="bg-gradient-to-br from-purple-50 via-pink-50 to-cyan-50 rounded-3xl aspect-square grid place-items-center overflow-hidden relative">
            {p.images?.[img] ? <img src={p.images[img]} alt={p.name} className="w-full h-full object-cover" /> : <span className="text-9xl">🛍️</span>}
            {p.discountPercent > 0 && <span className="absolute top-4 left-4 grad text-white font-bold px-3 py-1 rounded-full">-{p.discountPercent}% OFF</span>}
          </div>
          {p.images?.length > 1 && <div className="flex gap-2 mt-3">{p.images.map((src: string, i: number) => (
            <button key={i} onClick={() => setImg(i)} className={`w-16 h-16 rounded-xl overflow-hidden border-2 ${i === img ? "border-purple-600" : "border-transparent"}`}><img src={src} alt="" className="w-full h-full object-cover" /></button>
          ))}</div>}
        </Reveal>
        <Reveal delay={0.1}>
          <span className="text-purple-600 font-bold uppercase text-sm">{p.brand?.name} • {p.category?.name}</span>
          <h1 className="text-3xl sm:text-4xl font-black mt-1">{p.name}</h1>
          <p className="text-slate-500 mt-1">SKU: {p.sku || "-"} • {p.packageSize} • ⭐ {Number(p.rating || 0).toFixed(1)} ({p.reviewCount || 0} reviews)</p>
          <div className="mt-4 flex items-end gap-3">
            <span className="text-4xl font-black text-purple-700">{taka(p.effectivePrice ?? p.price)}</span>
            {p.discountPrice && p.discountPrice < p.price && <span className="text-xl text-slate-400 line-through">{taka(p.price)}</span>}
          </div>
          <p className={`mt-2 font-bold ${out ? "text-red-600" : "text-green-600"}`}>{out ? "Out of Stock" : `In Stock (${p.availableStock} available)`}</p>
          <p className="mt-4 text-slate-600 leading-relaxed">{p.description}</p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <div className="flex items-center border-2 rounded-full">
              <button className="px-4 py-2 text-lg" onClick={() => setQty(Math.max(1, qty - 1))}>−</button>
              <span className="w-8 text-center font-bold">{qty}</span>
              <button className="px-4 py-2 text-lg" onClick={() => setQty(qty + 1)}>+</button>
            </div>
            <button disabled={out} onClick={() => addToLocalCart(p, qty)} className="grad text-white font-bold px-7 py-3 rounded-full disabled:opacity-40">Add to Cart</button>
            <button disabled={out} onClick={() => { addToLocalCart(p, qty); router.push("/checkout"); }} className="bg-slate-900 text-white font-bold px-7 py-3 rounded-full disabled:opacity-40">Buy Now</button>
          </div>
          <div className="mt-6 grid grid-cols-3 gap-2 text-center text-xs sm:text-sm">
            {["🚚 Fast Delivery", "🛡️ 100% Original", "↩️ 7-Day Return"].map(x => <div key={x} className="bg-white rounded-2xl py-3 shadow-sm font-medium">{x}</div>)}
          </div>
        </Reveal>
      </div>

      <Reveal className="mt-12">
        <h2 className="text-2xl font-black mb-4">Reviews</h2>
        {reviews.length === 0 ? <p className="text-slate-500 bg-white rounded-2xl p-5">No reviews yet. Be the first!</p>
          : reviews.map((r: any) => <div key={r._id} className="bg-white rounded-2xl p-4 mb-2 shadow-sm"><b>{r.user?.name}</b> {"⭐".repeat(r.rating)}<p className="text-slate-600">{r.comment}</p></div>)}
      </Reveal>

      {related.length > 0 && (
        <section className="mt-12">
          <h2 className="text-2xl font-black mb-4">Related Products</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
            {related.map((r, i) => <ProductCard key={r._id} p={r} delay={(i % 4) * 0.06} />)}
          </div>
        </section>
      )}
    </div>
  );
}
