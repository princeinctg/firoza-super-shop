"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import HeroCarousel from "@/components/HeroCarousel";
import OfferHero from "@/components/OfferHero";
import ApkInstallSection from "@/components/ApkInstallSection";
import { ProductCard, Reveal, SectionTitle } from "@/components/ui";
import { api, FALLBACK_CATEGORIES, FALLBACK_PRODUCTS } from "@/lib/api";
import { useLang, categoryLabel } from "@/lib/i18n";
import { brandLogoSrc, brandMonogram } from "@/lib/brand-logo";
import { Truck, ShieldCheck, CreditCard, RotateCcw, ShoppingBag, Star, Zap, Candy, Flower2, Sparkles, ArrowRight } from "lucide-react";
import { CategoryIcon } from "@/components/icons";


// King: app hang fix — countdown ticks every second in its OWN tiny
// component; before, it re-rendered the whole home page (30+ product
// cards) every second and janked/hung low-end phones.
function FlashCountdown() {
  const [left, setLeft] = useState("");
  useEffect(() => {
    const tick = () => {
      if (document.hidden) return;
      const end = new Date(); end.setHours(23, 59, 59, 999);
      const ms = Math.max(0, end.getTime() - Date.now());
      const h = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000), sec = Math.floor(ms % 60000 / 1000);
      setLeft(`${String(h).padStart(2, "0")} : ${String(m).padStart(2, "0")} : ${String(sec).padStart(2, "0")}`);
    };
    tick(); const t = setInterval(tick, 1000); return () => clearInterval(t);
  }, []);
  return <>{left}</>;
}

export default function Home() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [cats, setCats] = useState<any[]>(FALLBACK_CATEGORIES);
  const [flash, setFlash] = useState<any[]>([]);
  const [best, setBest] = useState<any[]>([]);
  const [imported, setImported] = useState<any[]>([]);
  const [topRated, setTopRated] = useState<any[]>([]);
  const [brands, setBrands] = useState<any[]>([]);
  const [loaded, setLoaded] = useState(false);
  const freshSettled = useRef(false);
  const [all, setAll] = useState<any[]>([]);
  useEffect(() => {
    // King 2026-12-26 app speed: repeat app open shows last home data
    // instantly (stale-while-revalidate, max 6h old) while fresh data
    // loads behind it — no skeleton wait on every open.
    try {
      const c = JSON.parse(localStorage.getItem("firoza-home-cache-v2") || "null");
      if (c && Date.now() - c.at < 6 * 3600000 && (c.flash?.length || c.best?.length)) {
        if (c.cats?.length) setCats(c.cats);
        setFlash(c.flash || []); setBest(c.best || []); setImported(c.imported || []);
        setTopRated(c.topRated || []); setBrands(c.brands || []); setAll(c.all || []); setLoaded(true);
      }
    } catch {}
    // Skeleton until ALL home sections settle — before, `loaded` followed
    // only the flash fetch, so Top Rated / Best / Brands popped in late
    // and shoved the page around on slow phones.
    let pending = 6;
    const tick = () => { if (--pending <= 0) { freshSettled.current = true; setLoaded(true); } };
    api("/api/categories").then(d => d.data?.length && setCats(d.data)).catch(() => {});
    api("/api/products?topRated=1&sort=rating&limit=10").then(d => setTopRated(d.data || [])).catch(() => setTopRated([])).finally(tick);
    api("/api/products?flash=1&sort=rating&limit=10").then(d => setFlash(d.data || [])).catch(() => setFlash([])).finally(tick);
    api("/api/products?best=1&sort=rating&limit=10").then(d => setBest(d.data || [])).catch(() => setBest([])).finally(tick);
    api("/api/products?imported=1&sort=rating&limit=10").then(d => setImported(d.data || [])).catch(() => setImported([])).finally(tick);
    api("/api/products?sort=rating&limit=50").then(d => setAll(d.data || [])).catch(() => setAll([])).finally(tick);
    api("/api/brands").then(d => setBrands((d.data || []).filter((b: any) => !["bisk-club","whiteplus","like","signal","vatika","bakeman-s","hi5","yummy","nur","life-care","kool","radhuni","ruchi","mr-noodles","mithai","memory","millat","mitat","nandini","mama","meril","marks","center-fresh","mentos","kitkat","life","funtastic","happy-bite","no-1","no1","fresh","belleame"].includes(b.slug)))).catch(() => {}).finally(tick);
  }, []);

  useEffect(() => {
    if (!loaded || !freshSettled.current || (!flash.length && !best.length)) return;
    try { localStorage.setItem("firoza-home-cache-v2", JSON.stringify({ at: Date.now(), cats, flash, best, imported, topRated, brands, all })); } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, cats, flash, best, imported, topRated, brands, all]);

  const skeletonGrid = (
    <div aria-hidden="true" data-home-skeleton className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 min-w-0">
      {Array.from({ length: 10 }).map((_, i) => (
        <div key={i} className="bg-white rounded-2xl border border-slate-200/75 shadow-sm overflow-hidden animate-pulse">
          <div className="w-full aspect-[4/3] bg-purple-50" />
          <div className="p-3 space-y-2">
            <div className="h-3 w-1/3 rounded bg-slate-100" />
            <div className="h-4 w-full rounded bg-slate-100" />
            <div className="h-4 w-2/3 rounded bg-slate-100" />
            <div className="h-9 w-full rounded-full bg-purple-50" />
          </div>
        </div>
      ))}
    </div>
  );
  const grid = (items: any[]) => !loaded && items.length === 0 ? skeletonGrid : (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 min-w-0">
      {items.slice(0, 20).map((p, i) => <ProductCard key={p._id} p={p} delay={(i % 5) * 0.06} />)}
    </div>
  );

  return (
    <div className="pt-4">
      {/* King: big offer hero first when a real campaign is active
          (renders nothing otherwise), then the normal carousel. */}
      <OfferHero />
      <Reveal><HeroCarousel /></Reveal>

      <Reveal className="mt-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[[Truck, t("trustDelivery"), t("trustDeliverySub")], [ShieldCheck, t("trustAuthentic"), t("trustAuthenticSub")], [CreditCard, t("trustPayment"), t("trustPaymentSub")], [RotateCcw, t("trustReturn"), t("trustReturnSub")]].map(([Icon, title, s]: any) => (
            <div key={title} className="bg-white rounded-2xl p-3 sm:p-4 shadow-sm flex gap-2.5 sm:gap-3 items-center min-w-0">
              <span className="bg-purple-50 text-purple-700 rounded-full p-2.5 shrink-0 grid place-items-center"><Icon size={22} strokeWidth={1.9} aria-hidden="true" /></span>
              <span className="min-w-0"><b className="block text-sm">{title}</b><span className="text-xs text-slate-500">{s}</span></span>
            </div>
          ))}
        </div>
      </Reveal>

      {/* King 2026-12-26: Render guest site-eo APK install — customer
          app boro banner-e, Admin + Operator footer-e (staff only).
          Live hobe Render deploy-e (build minutes 1 Jan). */}
      <Reveal><ApkInstallSection /></Reveal>

      <section className="mt-10"><SectionTitle title={<span className="inline-flex items-center gap-2"><ShoppingBag size={26} className="text-purple-600" aria-hidden="true" />{L("সব প্রোডাক্ট","All Products")}</span>} sub={L("সব প্রোডাক্টের ছবি, দাম ও তথ্য — পছন্দ করে কিনুন","Every product with photo, price and details — pick and buy")} href="/shop" />{grid(all)}</section>
      <section className="mt-10">
        <SectionTitle title={t("shopByCategory")} sub={t("shopByCategorySub")} href="/shop" />
        <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2 lg:grid lg:grid-cols-8 lg:overflow-visible">
          {cats.slice(0, 16).map((c, i) => (
            <Reveal key={c._id} delay={(i % 8) * 0.05} className="shrink-0 w-24 lg:w-auto">
              <Link href={`/shop?category=${c.slug}`} className="block text-center group">
                <span className="mx-auto grid place-items-center w-20 h-20 lg:w-24 lg:h-24 rounded-full bg-gradient-to-br from-purple-100 via-pink-50 to-cyan-50 text-purple-600 group-hover:scale-110 transition shadow-sm"><CategoryIcon slug={c.slug} name={c.name} size={38} strokeWidth={1.6} /></span>
                <span className="mt-2 block text-xs sm:text-sm font-semibold leading-tight">{categoryLabel(c.name, lang)}</span>
              </Link>
            </Reveal>
          ))}
        </div>
      </section>

      {(!loaded || topRated.length > 0) && <section className="mt-10"><SectionTitle title={<span className="inline-flex items-center gap-2"><Star size={26} className="text-amber-400" fill="currentColor" aria-hidden="true" />{L("সেরা রেটিং পণ্য", "Top Rated Products")}</span>} sub={L("আসল ক্রেতা রিভিউ অনুযায়ী সবার আগে", "Real customer reviews first")} href="/shop?sort=rating" />{grid(topRated)}</section>}

      {(!loaded || flash.length > 0) && <section className="mt-10">
        <Reveal>
          <div className="grad text-white rounded-3xl px-5 py-4 flex flex-wrap items-center gap-3 mb-4">
            <div className="min-w-0"><h2 className="text-xl sm:text-2xl font-black inline-flex items-center gap-1.5"><Zap size={24} fill="currentColor" aria-hidden="true" />{t("flashSale")}</h2><p className="text-sm text-white/85">{t("flashSub")}</p></div>
            <div className="ml-auto bg-black/30 rounded-xl px-4 py-2 font-mono font-bold text-lg" aria-label={L("বাকি সময়", "Time left")}><FlashCountdown /></div>
            <Link href="/shop?flash=1" className="bg-white text-purple-700 font-bold px-4 py-2 rounded-full text-sm inline-flex items-center gap-1">{t("viewAllDeals")}<ArrowRight size={15} aria-hidden="true" /></Link>
          </div>
        </Reveal>
        {grid(flash)}
      </section>}

      <Reveal className="mt-10">
        <div className="grid sm:grid-cols-3 gap-3">
          {[[Candy, L("সপ্তাহান্তের অফার", "WEEKEND DEAL"), L("আমদানি করা চকলেট — ২টি কিনলেই ১টি ফ্রি*", "Imported Chocolates Buy 2 Get 1 Free*"), "/shop?category=chocolate-confectionery", "from-purple-600 to-blue-600"],
            [Flower2, L("সুগন্ধির সংগ্রহ", "FRAGRANCE COLLECTION"), L("বিলাসবহুল সুগন্ধি ৳১,২০০ থেকে", "Luxury Scents from ৳1,200"), "/shop?category=perfumes-fragrances", "from-slate-800 to-purple-800"],
            [Sparkles, L("উজ্জ্বলতার সেল", "GLOW UP SALE"), L("ত্বকের যত্নের পণ্যে সর্বোচ্চ ৩০% ছাড়", "Skincare Essentials Up to 30% OFF"), "/shop?category=skin-care", "from-pink-400 to-rose-300"]].map(([Icon, title, s, href, bg]: any) => (
            <Link key={title} href={href} className={`bg-gradient-to-r ${bg} text-white rounded-3xl p-5 hover:scale-[1.02] transition`}>
              <b className="text-sm inline-flex items-center gap-1.5"><Icon size={16} aria-hidden="true" />{title}</b><p className="mt-1 font-bold">{s}</p><span className="inline-block mt-3 bg-white text-purple-700 text-sm font-bold px-4 py-1.5 rounded-full">{t("shopNow")}</span>
            </Link>
          ))}
        </div>
      </Reveal>

      {(!loaded || best.length > 0) && <section className="mt-12"><SectionTitle title={t("bestSellers")} sub={t("bestSellersSub")} href="/shop?best=1" />{grid(best)}</section>}
      {(!loaded || imported.length > 0) && <section className="mt-12"><SectionTitle title={t("importedProducts")} sub={t("importedSub")} href="/shop?imported=1" />{grid(imported)}</section>}

      <Reveal className="mt-12">
        <div className="grad text-white rounded-3xl p-6 sm:p-8 flex flex-wrap items-center gap-4">
          <div className="min-w-0"><p className="text-sm font-bold inline-flex items-center gap-1.5"><Sparkles size={16} aria-hidden="true" />{t("limitedOffer")}</p><h2 className="text-3xl font-black">{t("getOff")}</h2><p className="text-white/90">{t("offerSub")}</p></div>
          <Link href="/shop" className="ml-auto bg-white text-purple-700 font-black px-6 py-3 rounded-full inline-flex items-center gap-1.5">{t("orderNow")}<ArrowRight size={17} aria-hidden="true" /></Link>
        </div>
      </Reveal>

      {(!loaded || brands.length > 0) && (
        <section className="mt-12">
          <SectionTitle title={t("popularBrands")} href="/shop" />
          <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            {!loaded && brands.length === 0 && Array.from({ length: 6 }).map((_, i) => (
              <div key={"sk" + i} aria-hidden="true" className="bg-white rounded-2xl shadow-sm min-h-[92px] animate-pulse" />
            ))}
            {brands.map((b, i) => (
              <Reveal key={b._id} delay={(i % 6) * 0.05}>
                <Link href={`/shop?brand=${b.slug}`} className="flex flex-col items-center justify-center gap-1.5 bg-white rounded-2xl shadow-sm py-4 px-2 text-center font-black text-slate-700 hover:text-purple-700 hover:shadow-md transition break-words min-h-[92px]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}<img decoding="async" src={brandLogoSrc(b)} alt={`${b.name} ${L("লোগো", "logo")}`} className="h-12 w-auto max-w-full object-contain" loading="lazy" onError={(e) => { const el = e.currentTarget; if (!el.dataset.fb) { el.dataset.fb = "1"; el.src = brandMonogram(b.name); } }} /><span className="text-xs">{b.name}</span>
                </Link>
              </Reveal>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
