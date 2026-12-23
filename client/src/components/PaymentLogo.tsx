"use client";
import { useLang } from "@/lib/i18n";
import { optimizedImage } from "@/lib/image";

// Original payment brand logos (public brand artwork: Wikimedia Commons for
// bKash/Nagad/Rocket/Upay/Visa/Mastercard/Bangla QR, official OK Wallet app
// icon from Google Play), hosted locally in /public/payment so they always
// load. Bank/COD are generic (no single brand), so they keep a simple badge.
const LOGOS: Record<string, string> = {
  bKash: "/payment/bkash.svg",
  Nagad: "/payment/nagad.svg",
  Rocket: "/payment/rocket.svg",
  Upay: "/payment/upay.svg",
  OKWallet: "/payment/okwallet.svg",
  Visa: "/payment/visa.svg",
  Mastercard: "/payment/mastercard.svg",
  BanglaQR: "/payment/banglaqr.svg",
};
export function PaymentLogo({ method, height = 34 }: { method: string; height?: number }) {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const src = LOGOS[method];
  if (src) {
    return (
      <span className="inline-flex items-center justify-center bg-white rounded-lg border border-slate-100 px-1.5 shrink-0 overflow-hidden" style={{ height, width: 92 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img decoding="async" src={optimizedImage(src, 320)} alt={L(`${method} লোগো`, `${method} logo`)} style={{ maxHeight: height - 6, maxWidth: 82 }} className="object-contain" loading="lazy" />
      </span>
    );
  }
  const isBank = method === "Bank";
  const isSureCash = method === "SureCash";
  return (
    <svg width={92} height={height} viewBox="0 0 92 34" role="img" aria-label={isBank ? L("ব্যাংক", "Bank") : L("ক্যাশ অন ডেলিভারি", "Cash on Delivery")} className="shrink-0">
      <rect width="92" height="34" rx="8" fill={isBank ? "#0B3D91" : isSureCash ? "#7C3AED" : "#16A34A"} />
      {isBank
        ? <path d="M14 24h18M16 24v-8M22 24v-8M28 24v-8M12 14l11-7 11 7z" stroke="#fff" strokeWidth="2.4" fill="none" />
        : <><rect x="9" y="9" width="26" height="16" rx="3" fill="#BBF7D0" /><circle cx="22" cy="17" r="5" fill="#16A34A" /><text x="22" y="20" textAnchor="middle" fontFamily="Arial" fontSize="9" fontWeight="900" fill="#fff">৳</text></>}
      <text x="62" y="22" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontSize="14" fontWeight="900" fill="#fff">{isBank ? L("ব্যাংক", "Bank") : isSureCash ? "SureCash" : L("ক্যাশ", "COD")}</text>
    </svg>
  );
}
