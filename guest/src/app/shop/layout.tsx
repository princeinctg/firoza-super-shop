import type { Metadata } from "next";
const SITE = (() => {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
  try { return new URL(raw || "https://firoza-super-shop-guest.onrender.com").origin; } catch { return "https://firoza-super-shop-guest.onrender.com"; }
})();
const title = "সব পণ্য — Firoza Super Shop";
const description = "Firoza Super Shop-এর সব পণ্য: চকলেট, কসমেটিকস, স্কিন কেয়ার, গ্রোসারি ও আরও অনেক কিছু। ✅ আসল পণ্য • ক্যাশ অন ডেলিভারি • হালিশহর এল ব্লকে ডেলিভারি ফ্রি";
export const metadata: Metadata = {
  title, description, alternates: { canonical: `${SITE}/shop` },
  openGraph: { title, description, url: `${SITE}/shop`, siteName: "Firoza Super Shop", type: "website", locale: "bn_BD",
    images: [{ url: `${SITE}/pwa-icon/512`, alt: "Firoza Super Shop" }] },
  twitter: { card: "summary_large_image", title, description, images: [`${SITE}/pwa-icon/512`] },
};
export default function ShopLayout({ children }: { children: React.ReactNode }) { return <>{children}</>; }
