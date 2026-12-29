"use client";
// King 2026-12-29: dedicated Search Results page — search icon / Enter land
// here (not Shop). Shop navigation stays independent at /shop.
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Search, Clock, X } from "lucide-react";
import { ProductCard } from "@/components/ui";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { loadSearchHistory, addSearchHistory, removeSearchHistory, clearSearchHistory, searchResultsUrl } from "@/lib/search-history";

function SearchInner() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const params = useSearchParams();
  const q = (params?.get("q") || params?.get("search") || "").trim();
  const [products, setProducts] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(!!q);
  const [loadError, setLoadError] = useState(false);
  const [history, setHistory] = useState<string[]>([]);

  useEffect(() => { setHistory(q ? addSearchHistory(q) : loadSearchHistory()); }, [q]);
  useEffect(() => { setPage(1); }, [q]);
  useEffect(() => {
    if (!q) { setProducts([]); setTotal(0); setTotalPages(1); setLoading(false); return; }
    let stale = false;
    setLoading(true); setLoadError(false);
    api("/api/products?search=" + encodeURIComponent(q) + "&limit=48&sort=rating&page=" + page)
      .then(d => {
        if (stale) return;
        // Load-more appends (deduped); page 1 replaces.
        setProducts(prev => page > 1
          ? Array.from(new Map([...prev, ...(d.data || [])].map((x: any) => [x._id, x])).values())
          : (d.data || []));
        setTotal(d.pagination?.total ?? (d.data || []).length);
        setTotalPages(d.pagination?.pages || d.pagination?.totalPages || 1);
      })
      .catch(() => {
        if (stale) return;
        setLoadError(true);
        if (page === 1) { setProducts([]); setTotal(0); setTotalPages(1); }
        else setPage(p => Math.max(1, p - 1)); // keep shown results, allow retry
      })
      .finally(() => { if (!stale) setLoading(false); });
    return () => { stale = true; };
  }, [q, page]);

  return (
    <div className="pt-4 space-y-4 min-w-0">
      <section className="flex items-baseline gap-2 min-w-0">
        <h1 className="text-lg sm:text-xl font-black tracking-tight break-words min-w-0">
          {q ? <>{L("সার্চ ফলাফল", "Search results")}: <span className="grad-text">“{q}”</span></> : L("সার্চ", "Search")}
        </h1>
        {q && <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">{total} {t("items")}</span>}
      </section>

      {history.length > 0 && (
        <section aria-label={L("সাম্প্রতিক সার্চ", "Recent searches")} className="rounded-2xl border border-slate-200 bg-white p-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-sm font-black text-slate-700"><Clock size={15} className="text-purple-600" aria-hidden="true" />{L("সাম্প্রতিক সার্চ", "Recent searches")}</h2>
            <button type="button" onClick={() => setHistory(clearSearchHistory())} className="text-xs font-bold text-pink-600 hover:underline">{L("সব মুছুন", "Clear all")}</button>
          </div>
          <ul className="mt-2 divide-y divide-slate-100">
            {history.map(h => (
              <li key={h} className="flex items-center gap-2">
                <Link href={searchResultsUrl(h)} className="flex min-h-10 flex-1 min-w-0 items-center gap-2 text-sm font-semibold text-slate-700 hover:text-purple-700">
                  <Clock size={14} className="shrink-0 text-slate-400" aria-hidden="true" /><span className="truncate">{h}</span>
                </Link>
                <button type="button" aria-label={L("মুছুন", "Delete") + " " + h} onClick={() => setHistory(removeSearchHistory(h))}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-pink-50 hover:text-pink-600"><X size={15} /></button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!q ? (
        <div className="py-14 text-center">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-purple-100 text-purple-700 grid place-items-center mb-3"><Search size={22} /></div>
          <p className="text-sm font-bold">{L("উপরে লিখে বা ভয়েসে সার্চ করুন", "Type above or search by voice")}</p>
          <Link href="/shop" className="mt-4 inline-flex items-center grad text-white font-bold px-5 min-h-11 rounded-full">{t("allProducts")}</Link>
        </div>
      ) : loading && page === 1 ? (
        <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 min-w-0">{[...Array(8)].map((_, i) => <div key={i} className="bg-white rounded-2xl aspect-[3/4] animate-pulse" />)}</div>
      ) : products.length === 0 ? (
        <div className="py-14 text-center">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-purple-100 text-purple-700 grid place-items-center mb-3"><Search size={22} /></div>
          <p className="text-sm font-bold">{loadError ? L("পণ্য লোড হয়নি। আবার চেষ্টা করুন।", "Could not load products. Please retry.") : t("noProducts")}</p>
          <p className="text-xs text-slate-500 mt-1">{L("অন্য নামে সার্চ চেষ্টা করুন।", "Try searching with another name.")}</p>
          {loadError
            ? <button onClick={() => location.reload()} className="mt-4 grad text-white font-bold px-5 min-h-11 rounded-full">{L("আবার চেষ্টা করুন", "Retry")}</button>
            : <Link href="/shop" className="mt-4 inline-flex items-center grad text-white font-bold px-5 min-h-11 rounded-full">{t("allProducts")}</Link>}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 min-w-0">
            {products.map((p, i) => <ProductCard key={p._id} p={p} delay={(i % 4) * 0.06} />)}
          </div>
          {loadError && page >= 1 && (
            <p role="alert" className="text-center text-sm font-bold text-red-600">{L("আরো পণ্য লোড হয়নি — আবার চেষ্টা করুন।", "Could not load more — please retry.")}</p>
          )}
          {page < totalPages && (
            <div className="text-center">
              <button type="button" disabled={loading} onClick={() => setPage(p => p + 1)}
                className="grad text-white font-bold px-6 min-h-11 rounded-full disabled:opacity-50">
                {loading ? t("loading") : L("আরো পণ্য দেখুন", "Load more")} ({products.length}/{total})
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
export default function SearchPage() { const { t } = useLang(); return <Suspense fallback={<div className="py-16 text-center">{t("loading")}</div>}><SearchInner /></Suspense>; }
