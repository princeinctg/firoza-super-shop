"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { usePathname } from "next/navigation";
import { Target } from "lucide-react";
import { META_PIXEL_CONSENT_KEY, setMetaPixelConsent } from "@/lib/meta-pixel";

// Facebook Page/chat + marketing consent banner (King).
// The Meta Pixel itself lives in components/MetaPixel + lib/meta-pixel
// (mounted in the root layout) and loads ONLY after the visitor accepts
// this consent banner. No consent = no pixel, no tracking. Facebook
// Page link/chat is a plain link — it does not pull customer info
// from Facebook.
const CONSENT_KEY = META_PIXEL_CONSENT_KEY; // "yes" | "no"
const ENV_PAGE = process.env.NEXT_PUBLIC_FACEBOOK_PAGE_URL || "";

export { trackMeta } from "@/lib/meta-pixel";

export default function Marketing() {
  const { lang } = useLang();
  const pathname = usePathname();
  const bn = lang !== "en";
  const [cfg, setCfg] = useState<any>(null);
  const [choice, setChoice] = useState<string | null>(null);

  useEffect(() => {
    try { setChoice(localStorage.getItem(CONSENT_KEY)); } catch {}
    api("/api/settings/marketing").then(d => setCfg(d.data)).catch(() => setCfg({}));
  }, []);

  const pageUrl = cfg?.facebookPageUrl || ENV_PAGE;
  const chatUrl = cfg?.chatUrl || "";

  const decide = (v: "yes" | "no") => {
    setChoice(v);
    // Notifies MetaPixel (layout) — on "yes" it loads the pixel and
    // fires PageView for the current route.
    setMetaPixelConsent(v === "yes");
  };

  return (
    <>
      {/* Facebook Page / Messenger chat buttons (only when admin configured;
          hidden on product details so they never cover the sticky Chat|Buy|Add bar) */}
      {!(["/login","/register","/cart","/checkout"].includes(pathname)) && !pathname.startsWith("/product/") && (pageUrl || chatUrl) && (
        <div className="fixed bottom-[10.5rem] md:bottom-24 right-3 sm:right-5 z-[59] flex flex-col gap-3 items-end">
          {chatUrl && (
            <a href={chatUrl} target="_blank" rel="noopener noreferrer"
              aria-label={bn ? "Messenger-এ চ্যাট করুন" : "Chat on Messenger"}
              className="flex items-center gap-2 bg-[#0084FF] text-white font-bold rounded-full pl-3.5 pr-4 py-3 shadow-2xl hover:scale-105 transition">
              <svg viewBox="0 0 24 24" className="w-6 h-6 fill-current" aria-hidden>
                <path d="M12 2C6.4 2 2 6.1 2 11.2c0 2.9 1.4 5.5 3.7 7.1V22l3.4-1.9c.9.3 1.9.4 2.9.4 5.6 0 10-4.1 10-9.3S17.6 2 12 2zm1.1 12.5-2.6-2.7-5 2.7 5.5-5.8 2.6 2.7 4.9-2.7-5.4 5.8z"/>
              </svg>
              <span className="hidden sm:inline text-sm">{bn ? "Messenger চ্যাট" : "Messenger chat"}</span>
            </a>
          )}
          {pageUrl && (
            <a href={pageUrl} target="_blank" rel="noopener noreferrer"
              aria-label={bn ? "আমাদের Facebook Page" : "Our Facebook Page"}
              className="flex items-center gap-2 bg-[#1877F2] text-white font-bold rounded-full pl-3.5 pr-4 py-3 shadow-2xl hover:scale-105 transition">
              <svg viewBox="0 0 24 24" className="w-6 h-6 fill-current" aria-hidden>
                <path d="M22 12a10 10 0 1 0-11.6 9.9v-7H7.9V12h2.5V9.8c0-2.5 1.5-3.9 3.8-3.9 1.1 0 2.2.2 2.2.2v2.5h-1.3c-1.2 0-1.6.8-1.6 1.6V12h2.8l-.4 2.9h-2.4v7A10 10 0 0 0 22 12z"/>
              </svg>
              <span className="hidden sm:inline text-sm">{bn ? "Facebook পেজ" : "Facebook Page"}</span>
            </a>
          )}
        </div>
      )}

      {/* Marketing consent banner — pixel stays off until "yes" */}
      {!(["/login","/register","/cart","/checkout"].includes(pathname) || pathname.startsWith("/product/") || pathname.startsWith("/profile")) && cfg?.consentBanner !== false && choice === null && (
        <div className="fixed bottom-20 md:bottom-3 left-3 right-3 sm:left-auto sm:right-5 sm:max-w-sm z-[70] bg-white dark:bg-slate-900 border border-purple-200 dark:border-slate-700 rounded-2xl shadow-2xl p-4">
          <p className="font-black text-sm flex items-center gap-1.5">
            <Target size={16} className="text-purple-700 shrink-0" aria-hidden="true" />{bn ? "আপনার জন্য বিশেষ অফার!" : "A special offer for you!"}
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            {bn
              ? "আপনার পছন্দ অনুযায়ী আকর্ষণীয় অফার ও বিজ্ঞাপন পেতে সম্মতি দিন।"
              : "Give your consent to receive attractive offers and ads based on your preferences."}
          </p>
          <div className="flex gap-2 mt-3">
            <button onClick={() => decide("yes")}
              className="flex-1 grad text-white font-black py-2.5 rounded-full text-sm">
              {bn ? "রাজি আছি" : "I agree"}
            </button>
            <button onClick={() => decide("no")}
              className="flex-1 border border-slate-300 dark:border-slate-600 font-bold py-2.5 rounded-full text-sm">
              {bn ? "রাজি নই" : "Decline"}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
