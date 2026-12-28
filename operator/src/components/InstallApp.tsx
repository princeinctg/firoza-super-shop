"use client";
// King: beautiful app download/install option on every panel (PWA).
// Android/Chrome: real install prompt. iPhone: Share -> Add to Home Screen
// steps. Hidden when already installed, on login/register, or dismissed
// (reappears after 7 days). Registers the service worker for installability.
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useLang } from "@/lib/i18n";
import { initPwaAutoUpdate } from "@/lib/pwa-update";
import AppIcon from "@/components/AppIcon";
import ColorIcon from "@/components/ColorIcon";

const APP_BN = "ফিরোজা অপারেটর অ্যাপ";
const APP_EN = "Firoza Operator App";

export default function InstallApp() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const path = usePathname();
  const [deferred, setDeferred] = useState<any>(null);
  const [show, setShow] = useState(false);
  const [iosHelp, setIosHelp] = useState(false);

  useEffect(() => {
    initPwaAutoUpdate();
    const standalone = window.matchMedia("(display-mode: standalone)").matches
      || (navigator as any).standalone === true
      || !!(window as any).FirozaNative; // inside APK: auto update, no download banner
    if (standalone) return;
    try {
      const until = Number(localStorage.getItem("firoza-install-dismissed") || 0);
      if (Date.now() < until) return;
    } catch {}
    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const onPrompt = (e: Event) => { e.preventDefault(); setDeferred(e); setTimeout(() => setShow(true), 2500); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    const onInstalled = () => setShow(false);
    window.addEventListener("appinstalled", onInstalled);
    let t: any;
    if (isIos) t = setTimeout(() => setShow(true), 4000);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); clearTimeout(t); };
  }, []);

  if (!show || path === "/login" || path === "/register") return null;
  const dismiss = () => {
    setShow(false);
    try { localStorage.setItem("firoza-install-dismissed", String(Date.now() + 7 * 24 * 3600_000)); } catch {}
  };
  const install = async () => {
    if (deferred) {
      deferred.prompt();
      const choice = await deferred.userChoice.catch(() => null);
      if (choice?.outcome === "accepted") setShow(false); else dismiss();
      setDeferred(null);
    } else setIosHelp(v => !v);
  };
  return (
    <div className="fixed z-[55] left-3 right-3 sm:left-auto sm:right-5 sm:w-[380px] bottom-[calc(76px+env(safe-area-inset-bottom))] lg:bottom-6 print:hidden"
      role="dialog" aria-label={L(APP_BN, APP_EN)}>
      <div className="relative overflow-hidden rounded-[1.75rem] shadow-2xl text-white grad p-4">
        <div aria-hidden className="absolute -right-8 -top-10 w-36 h-36 rounded-full bg-white/20" />
        <div aria-hidden className="absolute right-16 -bottom-14 w-28 h-28 rounded-full bg-white/10" />
        <button onClick={dismiss} aria-label={L("বন্ধ করুন", "Dismiss")}
          className="absolute top-1.5 right-2 z-10 w-11 h-11 grid place-items-center rounded-full bg-white/20 font-black"><AppIcon kind="x" size={16} /></button>
        <div className="relative flex items-center gap-3">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white shadow-lg"><ColorIcon kind="orders" size={44} /></span>
          <span className="min-w-0 pr-6">
            <b className="flex items-center gap-1.5 text-base leading-snug">{L(APP_BN, APP_EN)} <AppIcon kind="phoneDevice" size={16} /></b>
            <span className="block text-[13px] opacity-95 leading-snug">
              {L("ফোনে অ্যাপ হিসেবে বসান — এক চাপে খুলবে, দ্রুত চলবে!", "Install as an app — opens in one tap, runs faster!")}
            </span>
          </span>
        </div>
        <button onClick={install}
          className="relative mt-3 flex w-full items-center justify-center gap-2 bg-white text-purple-800 font-black text-base py-3 rounded-full shadow-lg active:scale-[0.98] transition">
          <AppIcon kind="download" size={18} /> {L("অ্যাপ ইনস্টল করুন", "Install App")}
        </button>
        {iosHelp && (
          <p className="relative mt-3 flex items-start gap-2 bg-white/20 rounded-2xl p-3 text-sm leading-relaxed">
            <AppIcon kind="share" size={16} className="mt-0.5" />
            {L("iPhone-এ: নিচের Share বাটন চাপুন, তারপর “Add to Home Screen”, তারপর Add।",
                  "On iPhone: tap Share below, then “Add to Home Screen”, then Add.")}
          </p>
        )}
      </div>
    </div>
  );
}
