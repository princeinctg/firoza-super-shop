"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Search, Zap, LayoutGrid } from "lucide-react";
import { ProductCard, CategoryIcon } from "@/components/ui";
import ShareButton from "@/components/ShareButton";
import { api, FALLBACK_CATEGORIES } from "@/lib/api";
import { useLang, categoryLabel } from "@/lib/i18n";

// King search-speed: repeat shop/search views render instantly from
// this in-memory cache while fresh data loads behind them.
const shopCache = new Map<string, any>();

function ShopInner() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const params = useSearchParams();
  const [products, setProducts] = useState<any[]>([]);
  const [cats, setCats] = useState<any[]>(FALLBACK_CATEGORIES);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState(() => ["newest","priceAsc","priceDesc","discount","popular","rating"].includes(params?.get("sort") || "") ? params?.get("sort")! : "rating");
  const category = params?.get("category") || "";
  const search = params?.get("search") || params?.get("q") || ""; // q = legacy product-page links
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const filterKey = [category, sort, search, params?.get("brand") || "", params?.get("flash") || "", params?.get("best") || "", params?.get("imported") || ""].join("|");
  useEffect(() => { setPage(1); }, [filterKey]);
  useEffect(() => { api("/api/categories").then(d => d.data?.length && setCats(d.data)).catch(() => {}); }, []);
  useEffect(() => {
    let stale = false;
    setLoading(true); setLoadError(false);
    const q = new URLSearchParams();
    if (category) q.set("category", category);
    if (params?.get("brand")) q.set("brand", params?.get("brand")!);
    if (params?.get("flash")) q.set("flash", "1");
    if (params?.get("best")) q.set("best", "1");
    if (params?.get("imported")) q.set("imported", "1");
    if (search) q.set("search", search);
    q.set("sort", sort); q.set("limit", "48"); q.set("page", String(page));
    const cacheKey = q.toString();
    const cached = page === 1 ? shopCache?.get(cacheKey) : null;
    if (cached) {
      setProducts(cached.data || []);
      setTotalPages(cached.pagination?.pages || 1);
      setTotal(cached.pagination?.total ?? (cached.data || []).length);
      setLoading(false);
    }
    // Audit 2027-01-02: cosmetics-beauty category has 0 products; real
    // beauty items live under personal/skin/hair/perfume. Aggregate them
    // (real products only, nothing moved in DB) so Cosmetics is not empty.
    const BEAUTY = ["cosmetics-beauty", "personal-care", "skin-care", "hair-care", "perfumes-fragrances"];
    const fetchProducts = category === "cosmetics-beauty" && !search && !params?.get("brand") && !params?.get("flash") && !params?.get("imported")
      ? Promise.all(BEAUTY.map(c => { const qq = new URLSearchParams(q); qq.set("category", c); qq.set("limit", "48"); qq.set("page", "1"); return api("/api/products?" + qq.toString()).catch(() => ({ data: [] })); }))
          .then(rows => {
            const merged = Array.from(new Map(rows.flatMap((r: any) => r.data || []).map((x: any) => [x._id, x])).values());
            const price = (x: any) => x.effectivePrice ?? x.price ?? 0;
            if (sort === "priceAsc") merged.sort((a: any, b: any) => price(a) - price(b));
            else if (sort === "priceDesc") merged.sort((a: any, b: any) => price(b) - price(a));
            else if (sort === "discount") merged.sort((a: any, b: any) => (b.discountPercent || 0) - (a.discountPercent || 0));
            else if (sort === "newest") merged.sort((a: any, b: any) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
            else merged.sort((a: any, b: any) => (b.rating || 0) - (a.rating || 0));
            return { data: merged, pagination: { pages: 1, total: merged.length } };
          })
      : api("/api/products?" + cacheKey);
    fetchProducts
      .then(d => {
        if (page === 1) shopCache.set(cacheKey, d);
        if (stale) return;
        setProducts(prev => page > 1
          ? Array.from(new Map([...prev, ...(d.data || [])].map((x: any) => [x._id, x])).values())
          : (d.data || []));
        setTotalPages(d.pagination?.pages || d.totalPages || d.pages || 1);
        setTotal(d.pagination?.total ?? (d.data || []).length);
      })
      .catch(() => { if (!stale && !cached) { setLoadError(true); if (page === 1) { setProducts([]); setTotal(0); } else setPage(p => Math.max(1, p - 1)); } })
      .finally(() => { if (!stale) setLoading(false); });
    return () => { stale = true; };
  }, [category, sort, search, params, page]);

  const pill = (active: boolean) =>
    `px-3.5 min-h-10 rounded-full text-xs font-bold whitespace-nowrap transition shrink-0 inline-flex items-center gap-1.5 ${active ? "grad text-white shadow-sm" : "bg-white text-slate-700 border border-slate-200/80 hover:border-purple-300"}`;

  return (
    <div className="pt-4 space-y-4 min-w-0">
      {/* King shop template: horizontal category pills (real categories) */}
      <section aria-label={t("categories")} className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 -mx-3 px-3 sm:mx-0 sm:px-0">
        <Link href="/shop" className={pill(!category && !params?.get("flash") && !params?.get("imported"))}><LayoutGrid size={14} aria-hidden="true" />{t("allProducts")}</Link>
        {cats.map(c => (
          <Link key={c._id} href={`/shop?category=${c.slug}`} className={pill(category === c.slug)}><CategoryIcon slug={c.slug} name={c.name} size={14} />{categoryLabel(c.name, lang)}</Link>
        ))}
      </section>

      {/* Toolbar: Shop + count | Share + Sort */}
      <section className="flex items-center justify-between gap-2 min-w-0">
        <div className="flex items-baseline gap-2 min-w-0">
          <h1 className="text-lg sm:text-xl font-black tracking-tight capitalize break-words min-w-0">
            {params?.get("flash") && !category ? <span className="inline-flex items-center gap-1.5"><Zap size={19} className="text-pink-600" fill="currentColor" aria-hidden="true" />{t("flashSale")}</span> : category ? categoryLabel(category, lang) : params?.get("imported") ? t("importedProducts") : search ? `“${search}”` : t("shop")}
          </h1>
          <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">{total} {t("items")}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <ShareButton title={lang === "en" ? "Firoza Super Shop — All Products" : "Firoza Super Shop — সব পণ্য"} text={lang === "en" ? "See all products at Firoza Super Shop — authentic products, cash on delivery, free delivery in Halishahar L Block" : "Firoza Super Shop-এর সব পণ্য দেখুন — আসল পণ্য, ক্যাশ অন ডেলিভারি, হালিশহর এল ব্লকে ডেলিভারি ফ্রি"} path="/shop" />
          <select value={sort} onChange={e => setSort(e.target.value)} aria-label={L("সাজান", "Sort products")}
            className="h-10 pl-3 pr-2 rounded-full bg-white border border-slate-200 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500/40 shadow-sm cursor-pointer max-w-[46vw]">
            <option value="newest">{t("sortNewest")}</option>
            <option value="priceAsc">{t("sortPriceAsc")}</option>
            <option value="priceDesc">{t("sortPriceDesc")}</option>
            <option value="discount">{L("ছাড়", "Discount")}</option>
            <option value="popular">{t("sortPopular")}</option>
            <option value="rating">{t("sortRating")}</option>
          </select>
        </div>
      </section>

      {loading && page === 1
        ? <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 min-w-0">{[...Array(8)].map((_, i) => <div key={i} className="bg-white rounded-2xl aspect-[3/4] animate-pulse" />)}</div>
        : products.length === 0
          ? (
            <div className="py-14 text-center">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-purple-100 text-purple-700 grid place-items-center mb-3"><Search size={22} /></div>
              <p className="text-sm font-bold">{loadError ? L("পণ্য লোড হয়নি। আবার চেষ্টা করুন।", "Could not load products. Please retry.") : t("noProducts")}</p>
              <p className="text-xs text-slate-500 mt-1">{L("অন্য সার্চ বা ক্যাটাগরি চেষ্টা করুন।", "Try another search or category.")}</p>
              {loadError
                ? <button onClick={() => location.reload()} className="mt-4 grad text-white font-bold px-5 min-h-11 rounded-full">{L("আবার চেষ্টা করুন", "Retry")}</button>
                : <Link href="/shop" className="mt-4 inline-flex items-center grad text-white font-bold px-5 min-h-11 rounded-full">{t("allProducts")}</Link>}
            </div>
          )
          : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 min-w-0">
                {products.map((p, i) => <ProductCard key={p._id} p={p} delay={(i % 4) * 0.06} />)}
              </div>
              {page < totalPages && (
                <div className="text-center mt-6">
                  <button disabled={loading} onClick={() => setPage(p => p + 1)} className="grad text-white font-bold px-6 min-h-11 rounded-full disabled:opacity-50">
                    {loading ? t("loading") : L("আরো পণ্য দেখুন", "Load more")}
                  </button>
                </div>
              )}
            </>
          )}
    </div>
  );
}
export default function Shop() { const { t } = useLang(); return <Suspense fallback={<div className="py-16 text-center">{t("loading")}</div>}><ShopInner /></Suspense>; }
