"use client";
// King 2026-12-26: Customer home page-e APK install section thakbe —
// upore Customer app, niche Admin + Operator app (staff only).
// App-er vitore (APK/PWA standalone) section dekhabe na: app auto
// update hoi, download banner lagbe na.
import { useEffect, useState } from "react";
import { useLang } from "@/lib/i18n";
import { Download, Smartphone, ShieldCheck, Truck } from "lucide-react";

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
    <section aria-label={L("অ্যাপ ইনস্টল করুন", "Install the app")} className="mt-5">
      <div className="relative overflow-hidden rounded-3xl grad text-white p-5 sm:p-6 shadow-lg">
        <div aria-hidden className="absolute -right-10 -top-12 w-44 h-44 rounded-full bg-white/15" />
        <div aria-hidden className="absolute right-24 -bottom-16 w-32 h-32 rounded-full bg-white/10" />
        <div className="relative flex flex-wrap items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img decoding="async" src="/logo-mark.svg" alt="Firoza Super Shop logo"
            className="shrink-0 w-16 h-16 rounded-2xl bg-white object-cover shadow-lg" />
          <div className="min-w-0 flex-1 basis-56">
            <h2 className="text-xl sm:text-2xl font-black inline-flex items-center gap-2">
              <Smartphone size={24} aria-hidden="true" />
              {L("ফিরোজা সুপার শপ অ্যাপ ইনস্টল করুন", "Install Firoza Super Shop App")}
            </h2>
            <p className="text-sm text-white/90 mt-0.5">
              {L("Android ফোনে এক চাপে খুলবে, দ্রুত চলবে — ফ্রি অফিসিয়াল APK (v2.5, মাত্র 121KB)",
                 "Opens in one tap on Android, runs faster — free official APK (v2.5, only 121KB)")}
            </p>
          </div>
          <a href="/downloads/firoza-super-shop.apk" download
            className="shrink-0 bg-white text-purple-800 font-black text-base px-6 py-3.5 rounded-full shadow-lg active:scale-[0.98] transition inline-flex items-center gap-2">
            <Download size={20} aria-hidden="true" />
            {L("অ্যাপ ডাউনলোড করুন", "Download App")}
          </a>
        </div>

        {/* Staff apps niche — King: Admin & Operator app niche thakbe */}
        <div className="relative mt-5 pt-4 border-t border-white/25">
          <p className="text-xs font-bold uppercase tracking-wide text-white/80">
            {L("শুধু দোকানের স্টাফদের জন্য", "For shop staff only")}
          </p>
          <div className="mt-2.5 flex flex-wrap gap-2.5">
            <a href="/downloads/firoza-admin.apk" download
              className="bg-white/15 hover:bg-white/25 border border-white/40 text-white font-bold text-sm px-5 py-2.5 rounded-full active:scale-[0.98] transition inline-flex items-center gap-2">
              <ShieldCheck size={17} aria-hidden="true" />
              {L("Admin অ্যাপ", "Admin App")} <span className="font-normal text-white/80">v2.6 · 149KB</span>
              <Download size={15} aria-hidden="true" />
            </a>
            <a href="/downloads/firoza-operator.apk" download
              className="bg-white/15 hover:bg-white/25 border border-white/40 text-white font-bold text-sm px-5 py-2.5 rounded-full active:scale-[0.98] transition inline-flex items-center gap-2">
              <Truck size={17} aria-hidden="true" />
              {L("Operator অ্যাপ", "Operator App")} <span className="font-normal text-white/80">v2.6 · 133KB</span>
              <Download size={15} aria-hidden="true" />
            </a>
          </div>
          <p className="mt-2.5 text-xs text-white/75">
            {L("ডাউনলোডের পর ফাইলে চাপ দিয়ে Install করুন। Android জিজ্ঞেস করলে “Install anyway / Allow” দিন।",
               "After download, tap the file and Install. If Android asks, tap “Install anyway / Allow”.")}
          </p>
        </div>
      </div>
    </section>
  );
}
