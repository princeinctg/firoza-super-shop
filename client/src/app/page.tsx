"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import HeroCarousel from "@/components/HeroCarousel";
import { ProductCard, Reveal, SectionTitle } from "@/components/ui";
import { api, FALLBACK_CATEGORIES, FALLBACK_PRODUCTS } from "@/lib/api";

export default function Home() {
  const [cats, setCats] = useState<any[]>(FALLBACK_CATEGORIES);
  const [flash, setFlash] = useState<any[]>(FALLBACK_PRODUCTS);
  const [best, setBest] = useState<any[]>(FALLBACK_PRODUCTS);
  const [imported, setImported] = useState<any[]>(FALLBACK_PRODUCTS);
  const [brands, setBrands] = useState<any[]>([]);
  const [left, setLeft] = useState("");
  useEffect(() => {
    api("/api/categories").then(d => d.data?.length && setCats(d.data)).catch(() => {});
    api("/api/products?flash=1&limit=10").then(d => d.data?.length && setFlash(d.data)).catch(() => {});
    api("/api/products?best=1&limit=10").then(d => d.data?.length && setBest(d.data)).catch(() => {});
    api("/api/products?imported=1&limit=10").then(d => d.data?.length && setImported(d.data)).catch(() => {});
    api("/api/brands").then(d => setBrands(d.data || [])).catch(() => {});
    const tick = () => {
      const end = new Date(); end.setHours(23, 59, 59, 999);
      const ms = Math.max(0, end.getTime() - Date.now());
      const h = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000), s = Math.floor(ms % 60000 / 1000);
      setLeft(`${String(h).padStart(2, "0")} : ${String(m).padStart(2, "0")} : ${String(s).padStart(2, "0")}`);
    };
    tick(); const t = setInterval(tick, 1000); return () => clearInterval(t);
  }, []);

  const grid = (items: any[]) => (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
      {items.slice(0, 10).map((p, i) => <ProductCard key={p._id} p={p} delay={(i % 5) * 0.06} />)}
    </div>
  );

  return (
    <div className="pt-4">
      <Reveal><HeroCarousel /></Reveal>

      <Reveal className="mt-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[["🚚", "Fast Nationwide Delivery", "Inside Dhaka 24-48 hrs"], ["🛡️", "100% Authentic Products", "Sourced from verified stores"], ["💳", "Secure Payment", "bKash, Nagad, COD"], ["↩️", "7-Day Easy Return", "Hassle-free policy"]].map(([icon, t, s]) => (
            <div key={t} className="bg-white rounded-2xl p-4 shadow-sm flex gap-3 items-center">
              <span className="text-2xl bg-purple-50 rounded-full p-2">{icon}</span>
              <span><b className="block text-sm">{t}</b><span className="text-xs text-slate-500">{s}</span></span>
            </div>
          ))}
        </div>
      </Reveal>

      <section className="mt-10">
        <SectionTitle title="Shop by Category" sub="Find everything you need, quickly" href="/shop" />
        <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2 lg:grid lg:grid-cols-8 lg:overflow-visible">
          {cats.slice(0, 16).map((c, i) => (
            <Reveal key={c._id} delay={(i % 8) * 0.05} className="shrink-0 w-24 lg:w-auto">
              <Link href={`/shop?category=${c.slug}`} className="block text-center group">
                <span className="mx-auto grid place-items-center w-20 h-20 lg:w-24 lg:h-24 rounded-full bg-gradient-to-br from-purple-100 via-pink-50 to-cyan-50 text-4xl group-hover:scale-110 transition shadow-sm">{c.icon || "🛍️"}</span>
                <span className="mt-2 block text-xs sm:text-sm font-semibold leading-tight">{c.name}</span>
              </Link>
            </Reveal>
          ))}
        </div>
      </section>

      <section className="mt-10">
        <Reveal>
          <div className="grad text-white rounded-3xl px-5 py-4 flex flex-wrap items-center gap-3 mb-4">
            <div><h2 className="text-xl sm:text-2xl font-black">⚡ Flash Sale</h2><p className="text-sm text-white/85">Up to 45% OFF — Limited Time Only!</p></div>
            <div className="ml-auto bg-black/30 rounded-xl px-4 py-2 font-mono font-bold text-lg" aria-label="Time left">{left}</div>
            <Link href="/shop?flash=1" className="bg-white text-purple-700 font-bold px-4 py-2 rounded-full text-sm">View All Deals →</Link>
          </div>
        </Reveal>
        {grid(flash)}
      </section>

      <Reveal className="mt-10">
        <div className="grid sm:grid-cols-3 gap-3">
          {[["🍫 WEEKEND DEAL", "Imported Chocolates Buy 2 Get 1 Free*", "/shop?category=chocolate-confectionery", "from-purple-600 to-blue-600"],
            ["🌸 FRAGRANCE COLLECTION", "Luxury Scents from ৳1,200", "/shop?category=perfumes-fragrances", "from-slate-800 to-purple-800"],
            ["✨ GLOW UP SALE", "Skincare Essentials Up to 30% OFF", "/shop?category=skin-care", "from-pink-400 to-rose-300"]].map(([t, s, href, bg]) => (
            <Link key={t} href={href} className={`bg-gradient-to-r ${bg} text-white rounded-3xl p-5 hover:scale-[1.02] transition`}>
              <b className="text-sm">{t}</b><p className="mt-1 font-bold">{s}</p><span className="inline-block mt-3 bg-white text-purple-700 text-sm font-bold px-4 py-1.5 rounded-full">Shop Now</span>
            </Link>
          ))}
        </div>
      </Reveal>

      <section className="mt-12"><SectionTitle title="Best Sellers" sub="Loved by our customers every day" href="/shop?best=1" />{grid(best)}</section>
      <section className="mt-12"><SectionTitle title="Imported Products" sub="100% original, from UK, USA, Korea & Europe" href="/shop?imported=1" />{grid(imported)}</section>

      <Reveal className="mt-12">
        <div className="grad text-white rounded-3xl p-6 sm:p-8 flex flex-wrap items-center gap-4">
          <div><p className="text-sm font-bold">✨ LIMITED TIME OFFER</p><h2 className="text-3xl font-black">Get ৳200 Off</h2><p className="text-white/90">On your first order over ৳1,500 — Use Code: <b className="border border-dashed px-2 py-0.5 rounded">FIROZA200</b></p></div>
          <Link href="/shop" className="ml-auto bg-white text-purple-700 font-black px-6 py-3 rounded-full">Order Now →</Link>
        </div>
      </Reveal>

      {brands.length > 0 && (
        <section className="mt-12">
          <SectionTitle title="Popular Brands" href="/shop" />
          <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            {brands.map((b, i) => (
              <Reveal key={b._id} delay={(i % 6) * 0.05}>
                <Link href={`/shop?brand=${b.slug}`} className="block bg-white rounded-2xl shadow-sm py-5 text-center font-black text-slate-700 hover:text-purple-700 hover:shadow-md transition">{b.name}</Link>
              </Reveal>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
