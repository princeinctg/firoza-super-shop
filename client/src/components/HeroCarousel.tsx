"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Candy, Zap, Sparkles, ShoppingBasket, Flame, ArrowRight, ShieldCheck, Truck, Wallet } from "lucide-react";
import { useLang } from "@/lib/i18n";
import { api } from "@/lib/api";
import { optimizedImage } from "@/lib/image";

const SLIDES = [
  { bn: { badge: "প্রতিদিনের প্রয়োজন | সর্বোচ্চ ৪০% ছাড়", title: <>আমদানি করা চকলেট<br /><span className="grad-text">ও প্রসাধনী</span></>, sub: "যুক্তরাজ্য, যুক্তরাষ্ট্র, কোরিয়া ও ইউরোপের আসল পণ্য — আপনার দরজায় পৌঁছে যাবে।", cta: "এখনই কিনুন" },
    en: { badge: "DAILY ESSENTIALS | UP TO 40% OFF", title: <>Imported Chocolates<br /><span className="grad-text">& Cosmetics</span></>, sub: "Original products from UK, USA, Korea & Europe — delivered to your doorstep.", cta: "Shop Now" },
    href: "/shop?imported=1", img: "/hero/hero-chocolate.svg", icon: Candy, bg: "from-purple-100 via-pink-50 to-cyan-50" },
  { bn: { badge: "ফ্ল্যাশ সেল | সীমিত সময়", title: <>ফ্ল্যাশ সেল<br /><span className="grad-text">সর্বোচ্চ ৪৫% ছাড়</span></>, sub: "Ferrero, Lindt, L'Oréal, CeraVe ও আরও অনেক কিছু — মজুদ থাকা পর্যন্ত।", cta: "অফার লুফে নিন" },
    en: { badge: "FLASH SALE | LIMITED TIME", title: <>Flash Sale<br /><span className="grad-text">Up to 45% OFF</span></>, sub: "Ferrero, Lindt, L'Oréal, CeraVe and more — while stock lasts.", cta: "Grab Deals" },
    href: "/shop?flash=1", img: "/hero/hero-flash.svg", icon: Zap, bg: "from-pink-100 via-purple-50 to-blue-50" },
  { bn: { badge: "ত্বকের যত্ন ও উজ্জ্বলতা", title: <>উজ্জ্বলতা ও<br /><span className="grad-text">নিজের যত্ন</span></>, sub: "K-Beauty, L'Oréal, CeraVe — ১০০% আসল ত্বকের যত্নের পণ্য।", cta: "সৌন্দর্য পণ্য কিনুন" },
    en: { badge: "SKINCARE & GLOW", title: <>Glow &<br /><span className="grad-text">Self Care</span></>, sub: "K-Beauty, L'Oréal, CeraVe — 100% authentic skincare essentials.", cta: "Shop Beauty" },
    href: "/shop?category=skin-care", img: "/hero/hero-beauty.svg", icon: Sparkles, bg: "from-cyan-50 via-pink-50 to-purple-100" },
  { bn: { badge: "মুদি পণ্য", title: <>প্রতিদিনের মুদি পণ্য<br /><span className="grad-text">ও সকালের নাস্তা</span></>, sub: "চাল, দুধের গুঁড়া, কফি, বিস্কুট ও প্রতিদিনের প্রয়োজনীয় পণ্য সেরা দামে।", cta: "মুদি পণ্য কিনুন" },
    en: { badge: "GROCERY ESSENTIALS", title: <>Everyday Grocery<br /><span className="grad-text">& Breakfast</span></>, sub: "Rice, milk powder, coffee, biscuits and daily essentials at best price.", cta: "Shop Grocery" },
    href: "/shop?category=grocery-essentials", img: "/hero/hero-grocery.svg", icon: ShoppingBasket, bg: "from-blue-50 via-purple-50 to-pink-100" },
];

export default function HeroCarousel() {
  const { lang, t } = useLang();
  const [i, setI] = useState(0);
  const [dir, setDir] = useState(1);
  const [cycle, setCycle] = useState(0); // manual nav resets the 5s timer
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [top, setTop] = useState<any>(null);
  const touchX = useRef<number | null>(null);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const swipedAt = useRef(0);
  // Respect prefers-reduced-motion: no autoplay (CSS already stops the
  // slide animation). Set in effect only — no hydration mismatch.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(mq.matches);
    sync(); mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, []);
  useEffect(() => () => { if (resumeTimer.current) clearTimeout(resumeTimer.current); }, []);
  // King: biggest-discount product is the FIRST hero slide; banner pic +
  // name update automatically when admin changes discount/name/image.
  useEffect(() => {
    let alive = true;
    const load = () => api("/api/products/biggest-discount")
      .then(d => { if (alive) setTop(d.data || null); }).catch(() => {});
    load();
    const iv = setInterval(load, 60000);
    window.addEventListener("focus", load);
    return () => { alive = false; clearInterval(iv); window.removeEventListener("focus", load); };
  }, []);
  const topSlide = top ? {
    bn: { badge: `সবচেয়ে বড় ছাড় | ${top.discountPercent}% ছাড়`,
      title: <>{top.name}</>,
      sub: `এখন মাত্র ৳${top.effectivePrice} — আগে ছিল ৳${top.price}, সাশ্রয় ৳${top.price - top.effectivePrice}! মজুদ থাকা পর্যন্ত।`,
      cta: "এখনই কিনুন" },
    en: { badge: `BIGGEST DISCOUNT | ${top.discountPercent}% OFF`,
      title: <>{top.name}</>,
      sub: `Now only ৳${top.effectivePrice} — was ৳${top.price}, you save ৳${top.price - top.effectivePrice}! While stock lasts.`,
      cta: "Buy Now" },
    href: `/product/${top._id}`,
    img: top.images?.[0] || top.image || "/hero/hero-flash.svg",
    icon: Flame, bg: "from-amber-100 via-pink-50 to-purple-100", product: true,
  } : null;
  const slides: any[] = topSlide ? [topSlide, ...SLIDES] : SLIDES;
  const go = useCallback((d: number, manual = false) => {
    setDir(d < 0 ? -1 : 1);
    setI(v => (v + d + slides.length) % slides.length);
    if (manual) setCycle(c => c + 1);
  }, [slides.length]);
  const goTo = (d: number) => { setDir(d >= i ? 1 : -1); setI(d); setCycle(c => c + 1); };

  // Autoplay every 5s; pauses on hover, focus, touch, hidden tab and
  // reduced-motion. Manual nav (cycle) restarts the full 5s.
  useEffect(() => {
    if (paused || reducedMotion || slides.length < 2) return;
    const t = setInterval(() => { if (!document.hidden) go(1); }, 5000);
    return () => clearInterval(t);
  }, [paused, reducedMotion, cycle, slides.length, go]);

  const slide = slides[Math.min(i, slides.length - 1)];
  const s = { ...slide, ...slide[lang] };
  return (
    <section
      className="relative overflow-hidden rounded-3xl shadow-sm"
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setPaused(false); }}
      onClickCapture={e => { if (Date.now() - swipedAt.current < 350) { e.preventDefault(); e.stopPropagation(); } }}
      onTouchStart={e => { setPaused(true); if (resumeTimer.current) clearTimeout(resumeTimer.current); touchX.current = e.touches[0].clientX; }}
      onTouchEnd={e => {
        const dx = touchX.current !== null ? e.changedTouches[0].clientX - touchX.current : 0;
        touchX.current = null;
        if (Math.abs(dx) > 40) { swipedAt.current = Date.now(); go(dx < 0 ? 1 : -1, true); }
        resumeTimer.current = setTimeout(() => setPaused(false), 3000);
      }}
      onTouchCancel={() => { touchX.current = null; resumeTimer.current = setTimeout(() => setPaused(false), 3000); }}
      aria-roledescription="carousel" aria-label={lang === "en" ? "Promotions" : "অফারসমূহ"}
    >
        <div key={i} role="group" aria-roledescription="slide" aria-label={`${Math.min(i, slides.length - 1) + 1} / ${slides.length}`} className={`${dir < 0 ? "firoza-slide-left" : "firoza-slide"} relative bg-gradient-to-br ${s.bg} overflow-hidden`}>
          {/* King: banner image must be clearly visible — its own panel,
              never hidden behind text/overlay. Mobile: image on top. */}
          <div className="grid md:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] w-full min-w-0">
            <div className="relative order-1 md:order-2 h-56 sm:h-72 md:h-auto md:min-h-[400px]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img onError={(e) => { const el = e.currentTarget; if (!el.dataset.fb) { el.dataset.fb = "1"; el.src = "/hero/hero-flash.svg"; } }} src={optimizedImage(s.img, s.product ? 750 : 1080)} alt={s.badge} loading={i === 0 ? "eager" : "lazy"} decoding="async" fetchPriority={i === 0 ? "high" : "low"} className={`absolute inset-0 w-full h-full ${s.product ? "object-contain p-4 sm:p-8" : "object-cover object-[78%_center]"}`} />
              {s.icon && <span className="absolute top-3 right-3 grid h-11 w-11 place-items-center rounded-full bg-white/90 text-purple-700 shadow-lg" aria-hidden="true"><s.icon size={22} /></span>}
            </div>
            <div className="order-2 md:order-1 min-w-0 px-4 py-6 sm:px-10 sm:py-12 lg:py-16 flex flex-col justify-center">
              <span className="inline-block bg-white/80 text-purple-700 text-[11px] sm:text-xs font-bold px-3 py-1 rounded-full max-w-full">{s.badge}</span>
              <h1 className="mt-3 text-[1.7rem] leading-tight sm:text-5xl lg:text-6xl font-black sm:leading-tight text-slate-900 break-words">{s.title}</h1>
              <p className="mt-3 text-slate-600 max-w-md">{s.sub}</p>
              <div className="mt-5 flex flex-wrap gap-3">
                <Link href={s.href} className="grad text-white font-bold px-6 py-3 rounded-full shadow-lg hover:scale-105 transition inline-flex items-center gap-1.5">{s.cta}<ArrowRight size={17} aria-hidden="true" /></Link>
                <Link href="/shop" className="bg-white font-bold px-6 py-3 rounded-full shadow hover:scale-105 transition">{lang === "bn" ? "সব দেখুন" : "Explore All"}</Link>
              </div>
              <div className="mt-5 flex flex-wrap gap-x-4 gap-y-1 text-xs sm:text-sm text-slate-600 font-medium">
                <span className="inline-flex items-center gap-1"><ShieldCheck size={15} className="text-green-600" aria-hidden="true" />{t("hundredOriginal")}</span><span className="inline-flex items-center gap-1"><Truck size={15} className="text-purple-600" aria-hidden="true" />{t("fastDelivery")}</span><span className="inline-flex items-center gap-1"><Wallet size={15} className="text-pink-600" aria-hidden="true" />{lang === "bn" ? "সেরা দাম" : "Best Price"}</span>
              </div>
            </div>
          </div>
        </div>

      <button type="button" onClick={() => go(-1, true)} aria-label={lang === "en" ? "Previous slide" : "আগের স্লাইড"}
        className="absolute left-2 top-28 sm:top-1/2 z-10 grid h-11 w-11 -translate-y-1/2 place-items-center bg-white/90 text-slate-800 shadow rounded-full hover:scale-110 active:scale-95 transition"><ChevronLeft aria-hidden="true" /></button>
      <button type="button" onClick={() => go(1, true)} aria-label={lang === "en" ? "Next slide" : "পরের স্লাইড"}
        className="absolute right-2 top-28 sm:top-1/2 z-10 grid h-11 w-11 -translate-y-1/2 place-items-center bg-white/90 text-slate-800 shadow rounded-full hover:scale-110 active:scale-95 transition"><ChevronRight aria-hidden="true" /></button>
      <div className="absolute bottom-0 left-1/2 z-10 flex -translate-x-1/2 items-center">
        {slides.map((_, d) => (
          <button key={d} type="button" onClick={() => goTo(d)} aria-current={d === i ? "true" : undefined}
            aria-label={lang === "en" ? `Go to slide ${d + 1} of ${slides.length}` : `${slides.length}টির মধ্যে ${d + 1} নম্বর স্লাইডে যান`}
            className="grid h-10 min-w-8 place-items-center px-1">
            <span aria-hidden="true" className={`h-2.5 rounded-full transition-all ${d === i ? "w-8 grad" : "w-2.5 bg-white/80 shadow"}`} />
          </button>
        ))}
      </div>
    </section>
  );
}
