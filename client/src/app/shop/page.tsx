"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ProductCard, Reveal } from "@/components/ui";
import ShareButton from "@/components/ShareButton";
import { api, FALLBACK_CATEGORIES, FALLBACK_PRODUCTS } from "@/lib/api";
import { useLang, categoryLabel } from "@/lib/i18n";

function ShopInner() {
  const { lang, t } = useLang();
  const params = useSearchParams();
  const [products, setProducts] = useState<any[]>([]);
  const [cats, setCats] = useState<any[]>(FALLBACK_CATEGORIES);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState("newest");
  const [search, setSearch] = useState(params.get("search") || "");
  const category = params.get("category") || "";
  useEffect(() => { api("/api/categories").then(d => d.data?.length && setCats(d.data)).catch(() => {}); }, []);
  useEffect(() => {
    setLoading(true);
    const q = new URLSearchParams();
    if (category) q.set("category", category);
    if (params.get("brand")) q.set("brand", params.get("brand")!);
    if (params.get("flash")) q.set("flash", "1");
    if (params.get("best")) q.set("best", "1");
    if (params.get("imported")) q.set("imported", "1");
    if (search) q.set("search", search);
    q.set("sort", sort); q.set("limit", "48");
    api("/api/products?" + q.toString())
      .then(d => setProducts(d.data || []))
      .catch(() => setProducts([]))
      .finally(() => setLoading(false));
  }, [category, sort, search, params]);

  return (
    <div className="pt-6 grid lg:grid-cols-[230px_minmax(0,1fr)] gap-6">
      <aside className="lg:sticky lg:top-36 h-fit min-w-0">
        <Reveal>
          <div className="bg-white rounded-2xl shadow-sm p-4">
            <h2 className="font-black mb-3">{t("categories")}</h2>
            <div className="flex lg:flex-col gap-2 overflow-x-auto no-scrollbar">
              <a href="/shop" className={`whitespace-nowrap px-3 py-2 rounded-full text-sm font-medium ${!category ? "grad text-white" : "bg-purple-50"}`}>{t("allProducts")}</a>
              {cats.map(c => (
                <a key={c._id} href={`/shop?category=${c.slug}`} className={`whitespace-nowrap px-3 py-2 rounded-full text-sm font-medium ${category === c.slug ? "grad text-white" : "bg-purple-50 hover:bg-purple-100"}`}>{c.icon} {categoryLabel(c.name, lang)}</a>
              ))}
            </div>
          </div>
        </Reveal>
      </aside>
      <section className="min-w-0">
        <Reveal>
          <div className="flex flex-wrap gap-3 items-center mb-4">
            <ShareButton title="Firoza Super Shop — সব পণ্য" text="🛍️ Firoza Super Shop-এর সব পণ্য দেখুন — আসল পণ্য, ক্যাশ অন ডেলিভারি, হালিশহর এল ব্লকে ডেলিভারি ফ্রি" path="/shop" />
            <h1 className="text-2xl font-black capitalize break-words min-w-0">{category ? categoryLabel(category, lang) : params.get("flash") ? `⚡ ${t("flashSale")}` : t("shop")}</h1>
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t("searchProducts")} className="border rounded-full px-4 py-2 flex-1 min-w-[160px] outline-none focus:border-purple-500" />
            <select value={sort} onChange={e => setSort(e.target.value)} className="border rounded-full px-3 py-2 bg-white max-w-full min-w-0">
              <option value="newest">{t("sortNewest")}</option><option value="popular">{t("sortPopular")}</option>
              <option value="priceAsc">{t("sortPriceAsc")}</option><option value="priceDesc">{t("sortPriceDesc")}</option>
              <option value="rating">{t("sortRating")}</option>
            </select>
          </div>
        </Reveal>
        {loading
          ? <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 min-w-0">{[...Array(8)].map((_, i) => <div key={i} className="bg-white rounded-2xl aspect-[3/4] animate-pulse" />)}</div>
          : products.length === 0
            ? <div className="bg-white rounded-3xl p-10 text-center text-slate-500">{t("noProducts")}</div>
            : <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 min-w-0">{products.map((p, i) => <ProductCard key={p._id} p={p} delay={(i % 4) * 0.06} />)}</div>}
      </section>
    </div>
  );
}
export default function Shop() { const { t } = useLang(); return <Suspense fallback={<div className="py-16 text-center">{t("loading")}</div>}><ShopInner /></Suspense>; }
