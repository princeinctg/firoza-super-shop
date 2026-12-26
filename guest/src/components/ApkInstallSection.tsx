"use client";
// King 2026-12-26: Guest home page-e (Render guest site, customer site-er motoi) BORO banner kore app install
// system thakbe. Admin + Operator app ekhane na — ogula footer-e
// (staff only). App-er vitore (APK/PWA standalone) banner dekhabe na:
// app auto update hoi, download banner lagbe na.
// App update: King bolle ekhane version/size bodle notun APK data
// (lib/apk-data/customer.ts) regenerate korte hobe.
import { useEffect, useState } from "react";
import { useLang } from "@/lib/i18n";
import { Download, Smartphone, Zap, BellRing, BadgeCheck } from "lucide-react";

export default function ApkInstallSection() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [insideApp, setInsideApp] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches
      || (navigator as any).standalone === true
      || !!(window as any).FirozaNative;
    if (standalone) setInsideApp(true);
  }, []);

  if (insideApp) return null;

  return (
    <section aria-label={L("ফিরোজা সুপার শপ অ্যাপ ইনস্টল করুন", "Install Firoza Super Shop App")} className="mt-6">
      <div className="relative overflow-hidden rounded-[2rem] grad text-white px-5 py-8 sm:px-10 sm:py-12 shadow-xl">
        <div aria-hidden className="absolute -right-14 -top-16 w-64 h-64 rounded-full bg-white/15" />
        <div aria-hidden className="absolute right-32 -bottom-24 w-48 h-48 rounded-full bg-white/10" />
        <div aria-hidden className="absolute -left-16 bottom-0 w-40 h-40 rounded-full bg-black/10" />
        <div className="relative flex flex-col items-center text-center gap-5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img decoding="async" src="/logo-mark.svg" alt="Firoza Super Shop app logo"
            className="w-24 h-24 sm:w-28 sm:h-28 rounded-[1.75rem] bg-white object-cover shadow-2xl ring-4 ring-white/40" />
          <div className="min-w-0 max-w-2xl">
            <p className="text-xs sm:text-sm font-black uppercase tracking-[0.25em] text-white/85 inline-flex items-center gap-2">
              <Smartphone size={18} aria-hidden="true" />
              {L("অফিসিয়াল ওয়েবসাইট • অফিসিয়াল Android অ্যাপ", "Official Website • Official Android App")}
            </p>
            <h2 className="mt-2 text-3xl sm:text-5xl font-black leading-tight">
              {L("ফিরোজা সুপার শপ অ্যাপ ইনস্টল করুন", "Install Firoza Super Shop App")}
            </h2>
            <p className="mt-3 text-base sm:text-lg text-white/92">
              {L("এটাই ফিরোজা সুপার শপের অফিসিয়াল ওয়েবসাইট। এক চাপে দোকান খুলবে, ওয়েবসাইটের চেয়ে দ্রুত চলবে — অর্ডার, অফার আর ডেলিভারির খবর সরাসরি ফোনে। ফ্রি অফিসিয়াল APK (v2.5, মাত্র 121KB)।",
                 "This is the official website of Firoza Super Shop. Opens the shop in one tap and runs faster than the website — orders, offers and delivery updates straight on your phone. Free official APK (v2.5, only 121KB).")}
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2 text-sm font-bold">
            <span className="inline-flex items-center gap-1.5 bg-white/15 border border-white/35 rounded-full px-4 py-2"><Zap size={16} aria-hidden="true" />{L("দ্রুত লোড", "Fast loading")}</span>
            <span className="inline-flex items-center gap-1.5 bg-white/15 border border-white/35 rounded-full px-4 py-2"><BellRing size={16} aria-hidden="true" />{L("অর্ডারের খবর", "Order updates")}</span>
            <span className="inline-flex items-center gap-1.5 bg-white/15 border border-white/35 rounded-full px-4 py-2"><BadgeCheck size={16} aria-hidden="true" />{L("আসল পণ্য, ক্যাশ অন ডেলিভারি", "Authentic products, cash on delivery")}</span>
          </div>
          <a href="/downloads/firoza-super-shop.apk" download
            aria-label={L("ফিরোজা সুপার শপ Android অ্যাপ ডাউনলোড করুন", "Download Firoza Super Shop Android app")}
            className="bg-white text-purple-800 font-black text-lg sm:text-xl px-10 py-4 sm:px-14 sm:py-5 rounded-full shadow-2xl active:scale-[0.98] transition inline-flex items-center gap-3">
            <Download size={26} aria-hidden="true" />
            {L("অ্যাপ ডাউনলোড করুন", "Download App")}
          </a>
          <p className="text-sm text-white/80 max-w-xl">
            {L("ডাউনলোডের পর ফাইলে চাপ দিয়ে Install করুন। Android জিজ্ঞেস করলে “Install anyway / Allow” দিন।",
               "After download, tap the file and Install. If Android asks, tap “Install anyway / Allow”.")}
          </p>
        </div>
      </div>
    </section>
  );
}
