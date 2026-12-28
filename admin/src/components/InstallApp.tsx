"use client";
import { Apple, Download, Smartphone, Store, X } from "lucide-react";
// King: beautiful app download/install option on every panel (PWA).
// Android/Chrome: real install prompt. iPhone: Share -> Add to Home Screen
// steps. Hidden when already installed, on login/register, or dismissed
// (reappears after 7 days). Registers the service worker for installability.
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useLang } from "@/lib/i18n";
import { initPwaAutoUpdate } from "@/lib/pwa-update";

const APP_BN = "ফিরোজা অ্যাডমিন অ্যাপ";
const APP_EN = "Firoza Admin App";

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
          className="absolute top-2 right-2.5 z-10 w-11 h-11 grid place-items-center rounded-full bg-white/20 font-black"><X size={17} strokeWidth={2.2} aria-hidden="true" className="inline-block shrink-0" /></button>
        <div className="relative flex items-center gap-3">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white text-purple-700 shadow-lg"><Store size={30} strokeWidth={2.1} aria-hidden="true" /></span>
          <span className="min-w-0 pr-6">
            <b className="block text-base leading-snug"><Smartphone size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" />{L(APP_BN, APP_EN)}</b>
            <span className="block text-[13px] opacity-95 leading-snug">
              {L("ফোনে অ্যাপ হিসেবে বসান — এক চাপে খুলবে, দ্রুত চলবে!", "Install as an app — opens in one tap, runs faster!")}
            </span>
          </span>
        </div>
        <button onClick={install}
          className="relative mt-3 w-full bg-white text-purple-800 font-black text-base py-3 rounded-full shadow-lg active:scale-[0.98] transition">
          <Download size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("অ্যাপ ইনস্টল করুন", "Install App")}
        </button>
        {iosHelp && (
          <p className="relative mt-3 bg-white/20 rounded-2xl p-3 text-sm leading-relaxed">
            <Apple size={17} strokeWidth={2.2} aria-hidden="true" className="mr-1.5 inline-block shrink-0 align-[-3px]" /> {L("iPhone-এ: নিচের Share বাটন চাপুন, তারপর “Add to Home Screen”, তারপর Add।",
            "On iPhone: tap Share below, then “Add to Home Screen”, then Add.")}
          </p>
        )}
      </div>
    </div>
  );
}
