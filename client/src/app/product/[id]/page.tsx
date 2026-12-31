"use client";
import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Search, ShoppingCart, Star, TicketPercent, Truck, RotateCcw, ShieldCheck, MessageCircle, ChevronRight, Zap, WifiOff, PackageSearch, ShoppingBag, Check, X, Minus, Plus } from "lucide-react";
import { ProductCard, WishlistButton, addToLocalCart, buyNow, cartCount } from "@/components/ui";
import ShareButton from "@/components/ShareButton";
import ProductReviews from "@/components/ProductReviews";
import { api, taka } from "@/lib/api";
import { useLang, categoryLabel } from "@/lib/i18n";
import { optimizedImage, onImageError } from "@/lib/image";
import { META_PIXEL_CONSENT_EVENT, metaProductParams, trackMeta } from "@/lib/meta-pixel";

// King 2026-12-23: product choose korle Daraz screenshot moto hbe —
// top search/back/cart/share bar, sticky Overview/Ratings/Details/
// Recommendations tabs, large gallery with counter + badges, flash-sale
// banner ONLY from a real published campaign, promo price, rating/sold +
// wishlist/share icons, real return/delivery/voucher rows, vouchers
// section, sticky bottom Chat | Buy Now | Add to Cart. Firoza branding,
// verified reviews and share bottom-sheet preserved. No fake data.
export default function ProductPage() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const { id } = useParams() as { id: string };
  const router = useRouter();
  const [p, setP] = useState<any>(null);
  const [related, setRelated] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [coupons, setCoupons] = useState<any[]>([]);
  const [campaign, setCampaign] = useState<any>(null);
  const [areas, setAreas] = useState<any[]>([]);
  const [qty, setQty] = useState(1);
  const [img, setImg] = useState(0);
  const [galleryPaused, setGalleryPaused] = useState(false);
  const galleryResume = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [q, setQ] = useState("");
  const [count, setCount] = useState(0);
  const [tab, setTab] = useState("overview");
  const [added, setAdded] = useState(false);
  useEffect(() => {
    if (!added) return;
    const id = setTimeout(() => setAdded(false), 2200);
    return () => clearTimeout(id);
  }, [added]);
  useEffect(() => { setImg(0); setQty(1); setGalleryPaused(false); }, [id]);
  const [now, setNow] = useState(Date.now());
  const touchX = useRef<number | null>(null);

  useEffect(() => {
    let stale = false;
    api("/api/products/" + encodeURIComponent(id))
      .then(d => { if (!stale) { setP(d.data); setRelated(d.related || []); setReviews(d.reviews || []); setSummary(d.reviewSummary || null); setCoupons(d.coupons || []); setCampaign(d.campaign || null); setAreas(d.deliveryAreas || []); } })
      .catch((e: any) => { if (!stale) setP(/not found/i.test(e?.message || "") ? { notFound: true } : { loadError: true }); });
    return () => { stale = true; };
  }, [id]);
  // Meta Pixel ViewContent: once per real loaded product (not on
  // loading / not-found / error states, not on re-renders).
  const viewedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!p?._id) return;
    const fire = () => {
      if (viewedRef.current === String(p._id)) return;
      if (trackMeta("ViewContent", metaProductParams(p, 1))) viewedRef.current = String(p._id);
    };
    fire();
    // Consent granted while still on this product page: fire then.
    window.addEventListener(META_PIXEL_CONSENT_EVENT, fire);
    return () => window.removeEventListener(META_PIXEL_CONSENT_EVENT, fire);
  }, [p]);
  useEffect(() => {
    const sync = () => setCount(cartCount());
    sync(); window.addEventListener("firoza-cart", sync);
    return () => window.removeEventListener("firoza-cart", sync);
  }, []);
  // King: multi-pic product gallery auto-slide (front/Arabic side),
  // pause on touch/hover/manual select, resume after a few seconds.
  useEffect(() => {
    const count = p?.images?.length || 0;
    if (count < 2 || galleryPaused) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const iv = setInterval(() => {
      if (!document.hidden) setImg(i => (i + 1) % count);
    }, 3000);
    return () => clearInterval(iv);
  }, [p?.images?.length, galleryPaused, id]);
  useEffect(() => () => { if (galleryResume.current) clearTimeout(galleryResume.current); }, []);
  useEffect(() => {
    if (!campaign?.expiresAt) return;
    const iv = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(iv);
  }, [campaign?.expiresAt]);
  // "Write a Review" notification deep link: /product/<slug>#ratings
  // must land on the review section even though product data loads async.
  useEffect(() => {
    if (!p || p.notFound || p.loadError) return;
    if (!["#ratings", "#reviews", "#review-form"].includes(window.location.hash)) return;
    const t = setTimeout(() => {
      const target = window.location.hash === "#review-form"
        ? document.getElementById("review-form") || document.getElementById("ratings")
        : document.getElementById("ratings");
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
      setTab("ratings");
    }, 150);
    return () => clearTimeout(t);
  }, [p]);
  // Sticky tab highlight follows scroll position.
  useEffect(() => {
    const ids = ["overview", "ratings", "details", "recommendations"];
    const onScroll = () => {
      let current = "overview";
      for (const s of ids) { const el = document.getElementById(s); if (el && el.getBoundingClientRect().top <= 180) current = s; }
      setTab(current);
    };
    onScroll(); window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [p]);

  if (p?.loadError) return <div className="py-16 text-center"><p className="grid place-items-center text-purple-300"><WifiOff size={64} strokeWidth={1.4} aria-hidden="true" /></p><h1 className="text-2xl font-black mt-3">{L("পণ্য লোড হয়নি", "Could not load product")}</h1><p className="text-slate-500 mt-2">{L("সংযোগ যাচাই করে আবার চেষ্টা করুন।", "Check your connection and try again.")}</p><button onClick={() => location.reload()} className="grad text-white font-black px-6 py-3 rounded-full inline-block mt-5">{L("আবার চেষ্টা করুন", "Retry")}</button></div>;
  if (p?.notFound) return <div className="py-16 text-center"><p className="grid place-items-center text-purple-300"><PackageSearch size={64} strokeWidth={1.4} aria-hidden="true" /></p><h1 className="text-2xl font-black mt-3">{L("পণ্যটি পাওয়া যায়নি", "Product not found")}</h1><p className="text-slate-500 mt-2">{L("পণ্যটি হয়তো শেষ হয়ে গেছে বা লিংকটি ভুল।", "This product may be sold out or the link is wrong.")}</p><a href="/shop" className="grad text-white font-black px-6 py-3 rounded-full inline-block mt-5">{L("সব পণ্য দেখুন", "View All Products")}</a></div>;
  if (!p) return <div className="py-10 grid md:grid-cols-2 gap-6"><div className="bg-white rounded-3xl aspect-square animate-pulse" /><div className="bg-white rounded-3xl min-h-[320px] animate-pulse" /></div>;

  const out = p.availableStock === 0;
  const save = p.discountPrice && p.discountPrice < p.price ? p.price - p.discountPrice : 0;
  const images: string[] = p.images?.length ? p.images : [];
  const pauseGallery = (resumeMs = 5000) => {
    setGalleryPaused(true);
    if (galleryResume.current) clearTimeout(galleryResume.current);
    galleryResume.current = setTimeout(() => setGalleryPaused(false), resumeMs);
  };
  const freeArea = areas.find((a: any) => Number(a.charge) === 0);
  const shareProps = {
    title: `${p.name} — Firoza Super Shop`,
    text: lang === "en"
      ? `${p.name} — ${taka(p.effectivePrice ?? p.price)} | Firoza Super Shop (authentic products, cash on delivery, free delivery in Halishahar L Block)`
      : `${p.name} — ${taka(p.effectivePrice ?? p.price)} | Firoza Super Shop (আসল পণ্য, ক্যাশ অন ডেলিভারি, হালিশহর এল ব্লকে ডেলিভারি ফ্রি)`,
    path: `/product/${p.slug || p._id}`,
  };
  const tabs = [
    ["overview", L("সারসংক্ষেপ", "Overview")],
    ["ratings", L("রেটিং", "Ratings")],
    ["details", L("পণ্যের বিবরণ", "Product Details")],
    ["recommendations", L("সুপারিশ", "Recommendations")],
  ] as const;
  const goTab = (s: string) => { setTab(s); document.getElementById(s)?.scrollIntoView({ behavior: "smooth", block: "start" }); };
  const applyCoupon = (c: any) => { try { localStorage.setItem("firoza-pending-coupon", c.code); } catch {} buyNow(p, qty); };
  const couponLabel = (c: any) => c.discountType === "percent" ? `${c.discountValue}% ${L("ছাড়", "OFF")}` : `${taka(c.discountValue)} ${L("ছাড়", "OFF")}`;
  const left = campaign?.expiresAt ? Math.max(0, new Date(campaign.expiresAt).getTime() - now) : 0;
  const cd = { d: Math.floor(left / 86400000), h: Math.floor(left / 3600000) % 24, m: Math.floor(left / 60000) % 60, s: Math.floor(left / 1000) % 60 };
  const pad = (n: number) => String(n).padStart(2, "0");

  return (
    <div className="pb-28 md:pb-24 min-w-0">
      {/* Daraz-style top bar: back | search | cart | share */}
      <div className="flex items-center gap-2 pt-3 pb-2">
        <button onClick={() => (window.history.length > 1 ? router.back() : router.push("/shop"))} aria-label={L("পেছনে", "Back")} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white shadow-sm border border-purple-100"><ArrowLeft size={20} /></button>
        <form className="flex-1 min-w-0" onSubmit={e => { e.preventDefault(); router.push("/shop" + (q.trim() ? `?search=${encodeURIComponent(q.trim())}` : "")); }}>
          <label className="flex items-center gap-2 rounded-full border-2 border-purple-200 bg-white px-4 h-11 focus-within:border-purple-500 focus-within:ring-2 focus-within:ring-purple-500/30">
            <Search size={18} className="shrink-0 text-purple-600" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder={L("ফিরোজা সুপার শপে খুঁজুন", "Search in Firoza Super Shop")} aria-label={L("ফিরোজা সুপার শপে খুঁজুন", "Search in Firoza Super Shop")} className="w-full min-w-0 bg-transparent outline-none focus-visible:outline-none text-sm font-medium" />
          </label>
        </form>
        <a href="/cart" aria-label={t("cart")} className="relative grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white shadow-sm border border-purple-100">
          <ShoppingCart size={20} />
          {count > 0 && <span className="absolute -top-1 -right-1 grad text-white text-[11px] font-black min-w-5 h-5 px-1 rounded-full grid place-items-center">{count}</span>}
        </a>
        <ShareButton compact {...shareProps} />
      </div>

      {/* Sticky tabs */}
      <div className="sticky top-[112px] sm:top-[112px] md:top-[161px] z-40 -mx-3 sm:-mx-4 px-3 sm:px-4 bg-white border-b border-purple-100">
        <div className="flex gap-1 overflow-x-auto no-scrollbar">
          {tabs.map(([s, label]) => (
            <button key={s} onClick={() => goTab(s)} aria-current={tab === s ? "true" : undefined}
              className={`shrink-0 px-3 sm:px-4 py-3 text-sm sm:text-[15px] font-black border-b-[3px] ${tab === s ? "text-purple-700 border-purple-600" : "text-slate-500 border-transparent"}`}>{label}</button>
          ))}
        </div>
      </div>

      <div id="overview" className="scroll-mt-[9.5rem] md:scroll-mt-[13.5rem] bg-white rounded-b-3xl shadow-sm overflow-hidden min-w-0">
        <div className="grid md:grid-cols-2 min-w-0">
          {/* Large gallery */}
          <div className="min-w-0">
            <div className="relative w-full aspect-square max-h-[560px] bg-gradient-to-br from-purple-50 via-pink-50 to-cyan-50 grid place-items-center overflow-hidden"
              onTouchStart={e => { touchX.current = e.touches[0].clientX; if (images.length > 1) { setGalleryPaused(true); if (galleryResume.current) clearTimeout(galleryResume.current); } }}
              onTouchEnd={e => {
                if (touchX.current !== null && images.length > 1) {
                  const dx = e.changedTouches[0].clientX - touchX.current;
                  if (Math.abs(dx) > 40) setImg(i => (i + (dx < 0 ? 1 : -1) + images.length) % images.length);
                }
                touchX.current = null;
                if (images.length > 1) pauseGallery();
              }}
              onMouseEnter={() => { if (images.length > 1) { setGalleryPaused(true); if (galleryResume.current) clearTimeout(galleryResume.current); } }}
              onMouseLeave={() => { if (images.length > 1) pauseGallery(1500); }}>
              {images.length ? (
                <div className="absolute inset-0 flex transition-transform duration-500 ease-out" style={{ transform: `translateX(-${img * 100}%)` }}>
                  {images.map((src, i) => <img key={src + i} src={optimizedImage(src, 900)} onError={onImageError(src)} alt={p.name} loading={i < 2 ? "eager" : "lazy"} decoding="async" fetchPriority={i === 0 ? "high" : "low"} draggable={false} className="h-full w-full shrink-0 object-contain bg-white" />)}
                </div>
              ) : <span className="text-purple-300"><ShoppingBag size={110} strokeWidth={1.2} aria-hidden="true" /></span>}
              <div className={`absolute left-3 flex flex-wrap gap-1.5 ${images.length > 1 ? "bottom-16" : "bottom-3"}`}>
                {freeArea && <span className="bg-green-600 text-white text-xs font-black px-2.5 py-1.5 rounded-full inline-flex items-center gap-1.5"><Truck size={14} aria-hidden="true" />{L("ফ্রি ডেলিভারি", "FREE DELIVERY")} · {freeArea.name}</span>}
                {p.isImported && <span className="bg-blue-600 text-white text-xs font-black px-2.5 py-1.5 rounded-full">{L("আমদানি করা", "IMPORTED")}</span>}
                {coupons.length > 0 && <span className="bg-pink-600 text-white text-xs font-black px-2.5 py-1.5 rounded-full inline-flex items-center gap-1.5"><TicketPercent size={14} aria-hidden="true" />{L("ভাউচার আছে", "VOUCHER")}</span>}
              </div>
              {p.discountPercent > 0 && <span className="absolute top-3 left-3 grad text-white font-black px-3 py-1 rounded-full text-sm">-{p.discountPercent}% {L("ছাড়", "OFF")}</span>}
              {out && <span className="absolute left-3 top-14 bg-red-600 text-white font-black px-3 py-1 rounded-full text-sm">{t("outOfStock")}</span>}
              {/* Template: floating share + wishlist column, top-right */}
              <span className="absolute right-3 top-3 z-10 flex flex-col gap-2">
                <ShareButton floating {...shareProps} />
                <WishlistButton p={p} />
              </span>
              {images.length > 1 && <span className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center rounded-full bg-black/35 px-1">
                {images.map((_, i) => <button key={i} type="button" aria-label={`${L("ছবি", "Photo")} ${i + 1}`} aria-current={i === img ? "true" : undefined} onClick={() => { setImg(i); pauseGallery(); }} className="grid h-10 min-w-8 place-items-center px-1"><span aria-hidden="true" className={`h-2 rounded-full transition-all ${i === img ? "w-5 bg-white" : "w-2 bg-white/55"}`} /></button>)}
              </span>}
              {images.length > 0 && <span className="absolute right-3 bottom-3 bg-black/60 text-white text-xs font-black px-2 py-1 rounded-md">{img + 1}/{images.length}</span>}
            </div>
            {images.length > 1 && <div className="flex gap-2 p-3 overflow-x-auto no-scrollbar">{images.map((src, i) => (
              <button key={i} onClick={() => { setImg(i); pauseGallery(); }} aria-label={`${L("ছবি", "Photo")} ${i + 1}`} className={`w-16 h-16 shrink-0 rounded-xl overflow-hidden border-2 bg-white ${i === img ? "border-purple-600" : "border-slate-200"}`}><img src={optimizedImage(src, 320)} onError={onImageError(src)} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" /></button>
            ))}</div>}
          </div>

          <div className="min-w-0 flex flex-col p-4 sm:p-6">
            {/* Flash sale — real campaign only */}
            {campaign && (!campaign.expiresAt || left > 0) && (
              <div className="grad text-white rounded-2xl px-4 py-3 mb-4">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="inline-flex items-center gap-1.5 font-black text-lg"><Zap size={20} fill="currentColor" />{campaign.category === "mega" ? L("ধামাকা অফার", "MEGA / DHAMAKA") : L("ফ্ল্যাশ সেল", "FLASH SALE")}</span>
                  {campaign.discountPercent > 0 && <span className="bg-white/25 font-black px-2 py-0.5 rounded-full text-sm">-{campaign.discountPercent}%</span>}
                  {campaign.expiresAt && left > 0 && <span className="ml-auto font-black tabular-nums">{cd.d > 0 ? `${cd.d} ${L("দিন", "day")} ` : ""}{pad(cd.h)}:{pad(cd.m)}:{pad(cd.s)}</span>}
                </div>
                <p className="font-bold text-white/95 mt-0.5 break-words">{campaign.title}{campaign.message ? ` — ${campaign.message}` : ""}</p>
              </div>
            )}

            {/* Template price box: promo price, old price, save chip, stock */}
            <div className="rounded-2xl border border-purple-100 bg-purple-50/80 p-4 dark:border-purple-900/50 dark:bg-purple-950/30">
              {save > 0 && <p className="text-pink-600 font-black">{taka(save)} {L("ছাড়", "off")}{coupons.length > 0 ? ` ${L("ভাউচারসহ আরো ছাড়", "+ voucher")}` : ""}</p>}
              <div className="flex flex-wrap items-end gap-x-3 gap-y-1">
                <span className="text-4xl sm:text-5xl font-black text-purple-700">{taka(p.effectivePrice ?? p.price)}</span>
                {save > 0 && <span className="text-lg text-slate-400 line-through font-bold pb-1">{taka(p.price)}</span>}
                {save > 0 && <span className="bg-emerald-100 text-emerald-700 text-sm font-black px-2.5 py-1 rounded-full mb-1.5">{L("সাশ্রয়", "Save")} {taka(save)}</span>}
                {p.discountPercent > 0 && <span className="bg-pink-100 text-pink-700 text-sm font-black px-2.5 py-1 rounded-full mb-1.5">{L("আরো", "Extra")} {p.discountPercent}% {L("ছাড়", "OFF")}</span>}
              </div>
              <p className={`mt-1 font-black text-sm ${out ? "text-red-600" : "text-green-600"}`}>
                {out ? <span className="inline-flex items-center gap-1.5"><X size={15} aria-hidden="true" />{t("outOfStock")}</span> : <span className="inline-flex items-center gap-1.5"><Check size={15} aria-hidden="true" />{t("inStock")} ({p.availableStock} {t("available")})</span>}
              </p>
            </div>

            <span className="text-purple-600 font-black uppercase text-xs tracking-wide mt-3">{p.brand?.name}{p.brand?.name && p.category?.name ? " • " : ""}{categoryLabel(p.category?.name, lang)}</span>
            <h1 className="text-[22px] leading-snug sm:text-3xl font-black mt-1 break-words">{p.name}</h1>

            <div className="mt-2.5 flex items-center gap-3 min-w-0">
              <span className="inline-flex items-center gap-1 font-black text-amber-500"><Star size={18} fill="currentColor" />{Number(summary?.average ?? p.rating ?? 0).toFixed(1)}</span>
              <a href="#ratings" onClick={e => { e.preventDefault(); goTab("ratings"); }} className="inline-flex min-h-10 items-center px-1 font-bold text-purple-700" aria-label={L("রিভিউ দেখুন", "See reviews")}>({summary?.total ?? p.reviewCount ?? 0})</a>
              {p.soldCount > 0 && <span className="text-slate-500 font-bold">| {p.soldCount} {L("টি বিক্রি", "sold")}</span>}
              <span className="ml-auto flex items-center gap-2 shrink-0">
                <WishlistButton p={p} />
                <ShareButton compact {...shareProps} />
              </span>
            </div>
            <div className="mt-1 flex flex-wrap gap-x-3 text-sm text-slate-500">
              {p.sku && <span>{L("পণ্য কোড", "SKU")}: {p.sku}</span>}
              {p.packageSize && <span>{p.packageSize}</span>}
            </div>

            {/* Real return / delivery / voucher rows */}
            <div className="mt-4 divide-y divide-slate-100 border-y border-slate-100 text-[15px]">
              <div className="flex items-center gap-3 py-3">
                <RotateCcw size={20} className="shrink-0 text-purple-600" />
                <span className="font-bold">{t("sevenDayReturn")}</span>
                <span className="ml-auto inline-flex items-center gap-1 text-slate-500 font-bold"><ShieldCheck size={17} className="text-green-600" />{t("hundredOriginal")}</span>
              </div>
              <div className="flex items-start gap-3 py-3">
                <Truck size={20} className="shrink-0 text-purple-600 mt-0.5" />
                <div className="min-w-0">
                  <p className="font-bold">{t("fastDelivery")} · {L("ক্যাশ অন ডেলিভারি", "Cash on Delivery")}</p>
                  {areas.length > 0 && <p className="text-sm text-slate-500 font-medium break-words">{areas.map((a: any) => `${a.name}: ${Number(a.charge) === 0 ? L("ফ্রি", "Free") : taka(a.charge)}`).join(" · ")}</p>}
                </div>
              </div>
              {coupons.length > 0 && (
                <button onClick={() => goTab("vouchers")} className="flex w-full items-center gap-3 py-3 text-left">
                  <TicketPercent size={20} className="shrink-0 text-pink-600" />
                  <span className="font-bold">{L("ভাউচার দিয়ে", "With Voucher")} <span className="text-pink-600">{couponLabel(coupons[0])}</span></span>
                  <ChevronRight size={18} className="ml-auto shrink-0 text-slate-400" />
                </button>
              )}
            </div>

            {/* Quantity */}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <p className="text-sm font-black text-slate-600">{L("পরিমাণ", "Quantity")}</p>
              <div className="flex items-center border-2 border-purple-100 rounded-full overflow-hidden">
                <button type="button" className="grid min-h-11 min-w-11 place-items-center px-4 py-2.5 text-lg font-black" aria-label={t("decrease")} onClick={() => setQty(Math.max(1, qty - 1))}><Minus size={17} className="mx-auto" aria-hidden="true" /></button>
                <span className="w-10 text-center font-black">{qty}</span>
                <button type="button" className="grid min-h-11 min-w-11 place-items-center px-4 py-2.5 text-lg font-black" aria-label={t("increase")} onClick={() => setQty(Math.min(out ? 1 : p.availableStock || 99, qty + 1))}><Plus size={17} className="mx-auto" aria-hidden="true" /></button>
              </div>
              <WishlistButton p={p} big />
            </div>
          </div>
        </div>
      </div>

      {/* Vouchers */}
      {coupons.length > 0 && (
        <section id="vouchers" className="scroll-mt-[9.5rem] md:scroll-mt-[13.5rem] mt-4 bg-white rounded-3xl shadow-sm p-4 sm:p-6 min-w-0">
          <h2 className="text-xl sm:text-2xl font-black flex items-center gap-2"><TicketPercent className="text-pink-600" />{L("ভাউচার", "Vouchers")}</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {coupons.map((c: any) => (
              <button key={c.code} disabled={out} onClick={() => applyCoupon(c)}
                className="border-2 border-dashed border-pink-300 bg-pink-50 text-pink-700 font-black px-4 py-3 rounded-2xl hover:bg-pink-100 disabled:opacity-40 text-left">
                <span className="inline-flex items-center gap-1.5"><TicketPercent size={17} aria-hidden="true" />{c.code} • {couponLabel(c)}</span>
                {c.minOrder > 0 && <span className="block text-xs font-bold text-pink-700">{L("সর্বনিম্ন অর্ডার", "Min order")} {taka(c.minOrder)}</span>}
              </button>
            ))}
          </div>
          <p className="mt-2 text-sm text-slate-500 font-medium">{L("ভাউচারে চাপলেই ছাড়সহ চেকআউটে যাবে।", "Tap a voucher to check out with the discount.")}</p>
        </section>
      )}

      {/* Ratings */}
      <div id="ratings" className="scroll-mt-[9.5rem] md:scroll-mt-[13.5rem]">
        <ProductReviews productId={String(p._id)} initialReviews={reviews} initialSummary={summary} onSummary={setSummary} />
      </div>

      {/* Product details */}
      <section id="details" className="scroll-mt-[9.5rem] md:scroll-mt-[13.5rem] mt-6 bg-white rounded-3xl shadow-sm p-4 sm:p-6 min-w-0">
        <h2 className="text-xl sm:text-2xl font-black">{L("পণ্যের বিবরণ", "Product Details")}</h2>
        {p.description
          ? <p className="mt-3 text-slate-700 leading-relaxed whitespace-pre-line break-words">{p.description}</p>
          : <p className="mt-3 text-slate-500 font-medium">{L("বিবরণ শীঘ্রই যোগ হবে।", "Description coming soon.")}</p>}
        {p.specifications && Object.keys(p.specifications).length > 0 && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm min-w-[280px]">
              <tbody>{Object.entries(p.specifications).map(([k, v]: any) => (
                <tr key={k} className="border-b border-slate-100"><td className="py-2 pr-4 font-black text-slate-600 w-2/5">{k}</td><td className="py-2 break-words">{v && typeof v === "object" ? JSON.stringify(v) : String(v)}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>

      {/* Recommendations */}
      <section id="recommendations" className="scroll-mt-[9.5rem] md:scroll-mt-[13.5rem] mt-10">
        <h2 className="text-xl sm:text-2xl font-black mb-4">{t("relatedProducts")}</h2>
        {related.length > 0
          ? <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 min-w-0">
              {related.map((r, i) => <ProductCard key={r._id} p={r} delay={(i % 4) * 0.06} />)}
            </div>
          : <p className="text-slate-500 font-medium">{L("আরো পণ্য শীঘ্রই আসছে।", "More products coming soon.")}</p>}
      </section>

      {/* Sticky bottom: Chat | Buy Now | Add to Cart */}
      <div className="fixed inset-x-0 bottom-[calc(46px+env(safe-area-inset-bottom))] md:bottom-0 z-40 border-t-2 border-purple-200 bg-white shadow-[0_-8px_28px_rgba(76,29,149,0.25)]">
        <div className="mx-auto flex max-w-7xl items-stretch gap-2 px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:px-4">
          <button onClick={() => window.dispatchEvent(new Event("firoza-open-chat"))} aria-label={t("chatOpen")}
            className="flex w-16 shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl border-2 border-purple-400 bg-purple-100 text-purple-800 font-black text-xs py-2 shadow-sm">
            <MessageCircle size={22} />{L("চ্যাট", "Chat")}
          </button>
          <button disabled={out} onClick={() => buyNow(p, qty)}
            className="flex-1 min-w-0 rounded-2xl grad text-white shadow-lg shadow-purple-600/25 font-black text-[15px] sm:text-lg py-3 active:scale-[0.98] transition disabled:opacity-40 inline-flex items-center justify-center gap-1.5"><Zap size={19} fill="currentColor" aria-hidden="true" />{t("buyNow")}</button>
          <button disabled={out} onClick={() => { addToLocalCart(p, qty); setAdded(true); }}
            className="flex-1 min-w-0 rounded-2xl grad-pink text-white shadow-lg shadow-pink-600/25 font-black text-[15px] sm:text-lg py-3 active:scale-[0.98] transition disabled:opacity-40 inline-flex items-center justify-center gap-1.5">{added ? <><Check size={19} aria-hidden="true" />{t("added")}</> : <><ShoppingCart size={19} aria-hidden="true" />{t("addToCart")}</>}</button>
        </div>
      </div>
    </div>
  );
}
