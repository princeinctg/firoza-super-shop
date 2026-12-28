"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Clock, Flame, Percent, Zap } from "lucide-react";
import { API, fetchApi, localizeSystemText, timeoutSignal } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { optimizedImage } from "@/lib/image";

// King: BIG international-style offer hero at the top of customer + guest
// home, driven ONLY by a real active campaign from the server
// (GET /api/campaigns/active, public). No campaign / expired / not yet
// published => renders nothing; an offer is never fabricated here.
type Campaign = {
  title?: string; message?: string; category?: string;
  discountPercent?: number; link?: string; image?: string;
  publishAt?: string | null; expiresAt?: string | null;
};

const pad = (n: number) => String(n).padStart(2, "0");

// Countdown ticks every second in its OWN tiny component (same hang fix as
// FlashCountdown on the home page): the rest of the page never re-renders.
// Pauses while the tab/app is hidden, resumes + re-syncs when visible again.
function OfferCountdown({ expiresAt, lang, onExpire }: {
  expiresAt: number; lang: string; onExpire: () => void;
}) {
  const [left, setLeft] = useState(() => Math.max(0, expiresAt - Date.now()));
  const expireRef = useRef(onExpire);
  expireRef.current = onExpire;
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null;
    const tick = () => {
      if (document.hidden) return;
      const ms = expiresAt - Date.now();
      if (ms <= 0) { setLeft(0); expireRef.current(); return; }
      setLeft(ms);
    };
    const start = () => { if (!timer) { tick(); timer = setInterval(tick, 1000); } };
    const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
    const onVis = () => (document.hidden ? stop() : start());
    if (!document.hidden) start();
    document.addEventListener("visibilitychange", onVis);
    return () => { stop(); document.removeEventListener("visibilitychange", onVis); };
  }, [expiresAt]);

  const totalSec = Math.floor(left / 1000);
  const parts = [
    { v: Math.floor(totalSec / 86400), bn: "দিন", en: "Days" },
    { v: Math.floor(totalSec % 86400 / 3600), bn: "ঘণ্টা", en: "Hours" },
    { v: Math.floor(totalSec % 3600 / 60), bn: "মিনিট", en: "Mins" },
    { v: totalSec % 60, bn: "সেকেন্ড", en: "Secs" },
  ];
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  return (
    <div className="mt-5">
      <p className="flex items-center gap-1.5 text-[11px] sm:text-xs font-black uppercase tracking-[0.18em] text-amber-200">
        <Clock size={14} aria-hidden="true" />{L("অফার শেষ হতে বাকি", "Offer ends in")}
      </p>
      <div role="timer"
        aria-label={L(
          `অফার শেষ হতে বাকি ${parts[0].v} দিন ${parts[1].v} ঘণ্টা ${parts[2].v} মিনিট`,
          `Offer ends in ${parts[0].v} days ${parts[1].v} hours ${parts[2].v} minutes`)}
        className="mt-2 grid grid-cols-4 gap-1.5 sm:gap-2.5 max-w-[340px] sm:max-w-sm">
        {parts.map(p => (
          <div key={p.en} aria-hidden="true"
            className="min-w-0 rounded-2xl border border-white/25 bg-white/15 px-1 py-2 sm:py-2.5 text-center shadow-inner backdrop-blur-sm">
            <span className="block text-xl sm:text-3xl font-black leading-none tabular-nums text-white">{pad(p.v)}</span>
            <span className="mt-1 block text-[11px] font-bold uppercase tracking-wider text-white/80">{L(p.bn, p.en)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function OfferHero() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [imgOk, setImgOk] = useState(true);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.hidden) return;
      const timer = timeoutSignal(25_000);
      try {
        // Public endpoint: no auth header, no token side effects.
        const r = await fetchApi("/api/campaigns/active",
          { cache: "no-store", signal: timer.signal });
        const d = await r.json().catch(() => ({}));
        if (!alive) return;
        const c: Campaign | null = r.ok && d?.data && typeof d.data === "object" ? d.data : null;
        const now = Date.now();
        const publishMs = c?.publishAt ? new Date(c.publishAt).getTime() : NaN;
        const expiresMs = c?.expiresAt ? new Date(c.expiresAt).getTime() : NaN;
        const valid = !!c && !!String(c.title || "").trim()
          && !(Number.isFinite(publishMs) && publishMs > now)
          && !(Number.isFinite(expiresMs) && expiresMs <= now);
        setCampaign(valid ? c : null);
        if (valid) setImgOk(true);
      } catch { /* offline / endpoint not up yet: show nothing, never fake */ }
      finally { timer.done(); }
    };
    load();
    const iv = setInterval(load, 60000);
    const onVis = () => { if (!document.hidden) load(); };
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", onVis);
    return () => { alive = false; clearInterval(iv);
      window.removeEventListener("focus", load);
      document.removeEventListener("visibilitychange", onVis); };
  }, []);

  if (!campaign) return null;

  const en = lang === "en";
  const title = localizeSystemText(String(campaign.title || ""), en);
  const message = campaign.message ? localizeSystemText(String(campaign.message), en) : "";
  const mega = campaign.category === "mega";
  const discount = Number(campaign.discountPercent) || 0;
  const expiresMs = campaign.expiresAt ? new Date(campaign.expiresAt).getTime() : NaN;
  const hasCountdown = Number.isFinite(expiresMs) && expiresMs > Date.now();
  const rawLink = String(campaign.link || "").trim();
  const href = /^\/[^/]/.test(rawLink) || rawLink === "/" ? rawLink
    : /^https?:\/\//i.test(rawLink) ? rawLink : "/shop";
  const external = /^https?:\/\//i.test(href);
  const image = imgOk && campaign.image ? String(campaign.image) : "";
  const BadgeIcon = mega ? Flame : Zap;

  const cta = (
    <span className="inline-flex items-center gap-2 rounded-full px-6 py-3 text-base font-black shadow-xl transition hover:scale-105"
      style={{ background: "#ffffff", color: "#6d28d9" }}>
      {L("এখনই কিনুন", "Shop Now")}<ArrowRight size={18} aria-hidden="true" />
    </span>
  );

  return (
    <section aria-label={title}
      className="relative mb-5 overflow-hidden rounded-[1.75rem] sm:rounded-[2rem] text-white shadow-xl"
      style={{ background: "linear-gradient(115deg,#2e1065 0%,#6d28d9 38%,#c026d3 72%,#f97316 115%)" }}>
      {/* decorative glow rings (pure CSS, no images) */}
      <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full border-[26px] border-white/10" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-28 left-1/3 h-64 w-64 rounded-full bg-white/10 blur-2xl" />
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-1.5"
        style={{ background: "linear-gradient(90deg,#fbbf24,#f472b6,#38bdf8,#fbbf24)" }} />

      <div className={`relative grid min-w-0 ${image ? "md:grid-cols-[minmax(0,1.12fr)_minmax(0,0.88fr)]" : "md:grid-cols-[minmax(0,1.2fr)_minmax(0,0.8fr)]"}`}>
        {image && (
          <div className="relative order-1 h-44 sm:h-60 md:order-2 md:h-auto md:min-h-[360px]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={optimizedImage(image, 1080)} alt={title} loading="eager" decoding="async" fetchPriority="high" onError={() => setImgOk(false)}
              className="absolute inset-0 h-full w-full object-cover" />
            <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-[#2e1065]/55 via-transparent to-transparent md:bg-gradient-to-r md:from-[#6d28d9]/45 md:via-transparent md:to-transparent" />
            {discount > 0 && (
              <span className="absolute right-3 top-3 grid h-[4.5rem] w-[4.5rem] rotate-6 place-items-center rounded-full bg-amber-400 text-center shadow-xl ring-4 ring-white/40 sm:h-20 sm:w-20">
                <span className="leading-none text-purple-950">
                  <b className="block text-xl font-black sm:text-2xl">{discount}%</b>
                  <b className="block text-[11px] font-black tracking-wide">{L("ছাড়", "OFF")}</b>
                </span>
              </span>
            )}
          </div>
        )}

        <div className="order-2 min-w-0 px-5 py-6 sm:px-9 sm:py-10 md:order-1 lg:px-12 lg:py-12">
          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-amber-400 px-3.5 py-1.5 text-[11px] font-black uppercase tracking-[0.14em] text-purple-950 shadow-lg sm:text-xs">
            <BadgeIcon size={15} fill="currentColor" aria-hidden="true" className="shrink-0" />
            <span className="truncate">{mega ? L("মেগা ধামাকা", "MEGA DHAMAKA") : L("বড় অফার", "BIG OFFER")}</span>
          </span>

          <h2 className="mt-4 break-words text-3xl font-black leading-[1.08] drop-shadow-sm sm:text-5xl lg:text-6xl">
            {title}
          </h2>
          {message && (
            <p className="mt-3 max-w-xl break-words text-sm font-medium text-white/90 sm:text-lg">{message}</p>
          )}

          {/* No image: giant % in content on mobile; on md+ the big
              discount circle on the right carries it instead. */}
          {discount > 0 && !image && (
            <p className="mt-4 flex items-end gap-2 leading-none md:hidden">
              <span className="text-6xl font-black tracking-tight text-amber-300 drop-shadow sm:text-7xl">{discount}%</span>
              <span className="pb-1.5 text-2xl font-black uppercase tracking-wide sm:text-3xl">{L("ছাড়", "OFF")}</span>
            </p>
          )}

          {hasCountdown
            ? <OfferCountdown expiresAt={expiresMs} lang={lang} onExpire={() => setCampaign(null)} />
            : (
              <p className="mt-5 inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/15 px-3.5 py-1.5 text-xs font-black uppercase tracking-[0.14em] text-amber-200 backdrop-blur-sm sm:text-sm">
                <Clock size={15} aria-hidden="true" />{L("সীমিত সময়ের অফার", "Limited time")}
              </p>
            )}

          <div className="mt-6">
            {external
              ? <a href={href} target="_blank" rel="noopener noreferrer" className="inline-block max-w-full">{cta}</a>
              : <Link href={href} className="inline-block max-w-full">{cta}</Link>}
          </div>
        </div>

        {!image && (
          <div aria-hidden="true" className="relative order-1 hidden items-center justify-center md:order-2 md:flex">
            <span className="grid h-56 w-56 rotate-6 place-items-center rounded-full border border-white/25 bg-white/10 shadow-2xl backdrop-blur-sm lg:h-64 lg:w-64">
              {discount > 0 ? (
                <span className="text-center leading-none">
                  <b className="block text-7xl font-black text-amber-300 drop-shadow lg:text-8xl">{discount}%</b>
                  <b className="mt-1 block text-2xl font-black uppercase tracking-[0.2em]">{L("ছাড়", "OFF")}</b>
                </span>
              ) : (
                <Percent size={110} strokeWidth={1.6} className="text-amber-300" />
              )}
            </span>
            <Flame size={44} fill="currentColor" className="absolute right-[16%] top-[14%] text-amber-300 drop-shadow" />
            <Zap size={36} fill="currentColor" className="absolute bottom-[16%] left-[14%] text-sky-300 drop-shadow" />
          </div>
        )}
      </div>
    </section>
  );
}
