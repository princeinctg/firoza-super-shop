"use client";
import { useEffect, useState } from "react";
// King 2026-12-28: offline hole friendly banner + Retry, cached data
// dekhale seta janano, internet firle banner nijei sore jai.
export default function OfflineBanner() {
  const [show, setShow] = useState(false);
  const [cached, setCached] = useState(false);
  const [bn, setBn] = useState(false);
  useEffect(() => {
    const lang = () => { try { setBn(localStorage.getItem("firoza-lang") === "bn"); } catch {} };
    lang();
    const off = (e: any) => { lang(); setCached(!!e?.detail?.cached); setShow(true); };
    const on = () => { setShow(false); try { window.dispatchEvent(new Event("firoza-retry")); } catch {} };
    const data = () => setShow(false);
    if (typeof navigator !== "undefined" && navigator.onLine === false) off(null);
    window.addEventListener("offline", off);
    window.addEventListener("firoza-offline", off as any);
    window.addEventListener("online", on);
    window.addEventListener("firoza-online-data", data);
    return () => { window.removeEventListener("offline", off);
      window.removeEventListener("firoza-offline", off as any);
      window.removeEventListener("online", on);
      window.removeEventListener("firoza-online-data", data); };
  }, []);
  if (!show) return null;
  return (
    <div role="alert" className="fixed left-3 right-3 bottom-20 md:bottom-4 z-[190] mx-auto max-w-xl rounded-2xl bg-amber-50 border-2 border-amber-300 text-amber-900 shadow-xl px-4 py-3 flex items-center gap-3">
      <p className="text-sm font-bold leading-snug flex-1">
        {bn ? "ইন্টারনেট নেই — সংযোগ ফিরলেই নিজে নিজে আবার চেষ্টা হবে।"
            : "No internet — it will retry automatically when the connection returns."}
        {cached ? (bn ? " আগের তথ্য দেখাচ্ছে।" : " Showing last saved data.") : ""}
      </p>
      <button onClick={() => { try { window.dispatchEvent(new Event("firoza-retry")); } catch {} window.location.reload(); }}
        className="shrink-0 min-h-[44px] rounded-full bg-amber-500 text-white font-black px-4 py-2">
        {bn ? "আবার চেষ্টা" : "Retry"}
      </button>
    </div>
  );
}
