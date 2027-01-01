import "./globals.css";
import OfflineBanner from "@/components/OfflineBanner";
import { LEGACY_POLYFILL } from "@/lib/legacy-polyfill";
import AutoScrollClicked from "@/components/AutoScrollClicked";
import BugReporter from "@/components/BugReporter";
import type { Metadata, Viewport } from "next";
import { Header, Footer } from "@/components/ui";
import dynamic from "next/dynamic";
import BootSplash from "@/components/BootSplash";
import MetaPixel from "@/components/MetaPixel";
// King 2026-12-26 app fast load: chat/marketing/install are not needed
// for first paint — code-split them out of the initial bundle.
const ChatWidget = dynamic(() => import("@/components/ChatWidget"));
import ContactButtons from "@/components/ContactButtons";
const Marketing = dynamic(() => import("@/components/Marketing"));
const InstallApp = dynamic(() => import("@/components/InstallApp"));
const AppUpdate = dynamic(() => import("@/components/AppUpdate"));
const VoiceOrder = dynamic(() => import("@/components/VoiceOrder"));
// A malformed NEXT_PUBLIC_SITE_URL (no https://, trailing slash) must not
// crash the Vercel build or produce "//shop" canonicals.
function siteUrl(fallback: string): URL {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
  try { return new URL(raw || fallback); } catch { return new URL(fallback); }
}
const SITE = siteUrl("https://firoza-super-shop-wv57.vercel.app");
export const metadata: Metadata = {
  metadataBase: SITE,
  title: {
    default: "Firoza Super Shop Official Website — Imported Chocolates, Cosmetics & Grocery | ফিরোজা সুপার শপ অফিসিয়াল ওয়েবসাইট",
    template: "%s | Firoza Super Shop",
  },
  description: "Official website of Firoza Super Shop (ফিরোজা সুপার শপের অফিসিয়াল ওয়েবসাইট) — 100% authentic imported and local products delivered across Bangladesh. Chocolates, cosmetics, skincare, grocery, baby care and more. Cash on delivery, free delivery in Halishahar L Block, Chattogram. Download the free official Android app.",
  keywords: ["Halishahar L Block", "Firoza", "Firoza Super", "Firoza Shop", "Firoza Super Shop Halishahar Chattogram", "Firoza Super Shop official website", "Firoza Super Shop", "ফিরোজা সুপার শপ অফিসিয়াল ওয়েবসাইট", "ফিরোজা সুপার শপ", "Firoza Super Shop app", "Firoza app download", "online shop Bangladesh", "imported chocolate Bangladesh", "imported cosmetics Bangladesh", "grocery delivery Chattogram", "Halishahar online shop", "cash on delivery Bangladesh", "authentic imported products BD"],
  authors: [{ name: "Firoza Super Shop" }],
  creator: "Firoza Super Shop",
  publisher: "Firoza Super Shop",
  category: "shopping",
  alternates: { canonical: "/" },
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1 } },
  openGraph: { title: "Firoza Super Shop Official Website — ফিরোজা সুপার শপ অফিসিয়াল ওয়েবসাইট", description: "ফিরোজা সুপার শপের অফিসিয়াল ওয়েবসাইট। আসল পণ্য, ক্যাশ অন ডেলিভারি — হালিশহর এল ব্লকে ডেলিভারি ফ্রি। ফ্রি Android অ্যাপ ডাউনলোড করুন।", siteName: "Firoza Super Shop", type: "website", locale: "bn_BD", alternateLocale: ["en_US"], url: "/", images: [{ url: "/pwa-icon/512", alt: "Firoza Super Shop" }] },
  twitter: { card: "summary_large_image", title: "Firoza Super Shop Official Website", description: "অফিসিয়াল ওয়েবসাইট। আসল পণ্য, ক্যাশ অন ডেলিভারি — ফ্রি Android অ্যাপ ডাউনলোড করুন", images: ["/pwa-icon/512"] },
  verification: { google: "w5YEJ-XMoWWyyk8JXaRslu4W2q1BuJmXauIz_VpNwU8" },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Firoza", statusBarStyle: "default" },
  icons: { icon: [{ url: "/favicon.svg", type: "image/svg+xml" }, { url: "/pwa-icon/192", sizes: "192x192", type: "image/png" }], shortcut: "/favicon.svg", apple: [{ url: "/pwa-icon/192", sizes: "192x192", type: "image/png" }] }, other: { "mobile-web-app-capable": "yes" },
};
// King 2026-12-26 SEO: structured data so Google can show the shop and
// the free Android app download in search results.
const JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Store",
      "@id": `${SITE.origin}/#store`,
      name: "Firoza Super Shop",
      alternateName: "ফিরোজা সুপার শপ",
      url: `${SITE.origin}/`,
      logo: `${SITE.origin}/pwa-icon/512`,
      image: `${SITE.origin}/pwa-icon/512`,
      description: "Official website of Firoza Super Shop. Authentic imported and local products — chocolates, cosmetics, skincare, grocery and baby care, delivered across Bangladesh with cash on delivery.",
      address: { "@type": "PostalAddress", addressLocality: "Halishahar, Chattogram", addressCountry: "BD" },
      currenciesAccepted: "BDT",
      paymentAccepted: "Cash on Delivery, Bangla QR",
    },
    {
      "@type": "MobileApplication",
      "@id": `${SITE.origin}/#app`,
      name: "Firoza Super Shop",
      operatingSystem: "Android",
      applicationCategory: "ShoppingApplication",
      downloadUrl: `${SITE.origin}/downloads/firoza-super-shop.apk`,
      installUrl: `${SITE.origin}/downloads/firoza-super-shop.apk`,
      softwareVersion: "3.5",
      fileSize: "2.8MB",
      offers: { "@type": "Offer", price: "0", priceCurrency: "BDT" },
      publisher: { "@id": `${SITE.origin}/#store` },
    },
    {
      "@type": "WebSite",
      "@id": `${SITE.origin}/#website`,
      name: "Firoza Super Shop Official Website",
      alternateName: "ফিরোজা সুপার শপ অফিসিয়াল ওয়েবসাইট",
      url: `${SITE.origin}/`,
      inLanguage: ["bn-BD", "en"],
      publisher: { "@id": `${SITE.origin}/#store` },
    },
  ],
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#6d28d9", colorScheme: "light dark" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en" suppressHydrationWarning style={{ background: "#fbfaff" }}><head><link rel="preconnect" href="https://fonts.googleapis.com" /><link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" /><link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&display=swap" rel="stylesheet" /><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} /><link rel="preconnect" href="https://firoza-api-backup.vercel.app" crossOrigin="anonymous" /><link rel="preconnect" href="https://connect.facebook.net" crossOrigin="anonymous" /><script dangerouslySetInnerHTML={{ __html: LEGACY_POLYFILL }} /><script dangerouslySetInnerHTML={{ __html: "(function(){try{var d=localStorage.getItem('firoza-theme')==='dark';document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light';document.documentElement.style.background=d?'#17102e':'#fbfaff';document.documentElement.lang=localStorage.getItem('firoza-lang')==='bn'?'bn':'en';}catch(e){document.documentElement.classList.remove('dark');document.documentElement.style.colorScheme='light';}document.addEventListener('error',function(e){var t=e.target;if(!t||t.tagName!=='IMG'||t.dataset.cdnFallback)return;var s=t.src||'';var i=s.indexOf('/_next/image?');if(i<0)return;try{var u=new URL(s).searchParams.get('url');if(u&&u!==s){t.dataset.cdnFallback='1';t.src=u;}}catch(x){}},true);})();" }} /></head><body style={{ background: "#fbfaff" }}><MetaPixel /><BootSplash label="Super Shop" /><noscript><div style={{ padding: 16, textAlign: "center", fontWeight: 700 }}>JavaScript off / old browser? <a href="/lite.html">Lite page — call / WhatsApp order</a></div></noscript><a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded-full focus:bg-purple-700 focus:px-4 focus:py-2.5 focus:font-bold focus:text-white">Skip to content</a><Header /><main id="main-content" tabIndex={-1} className="w-full max-w-7xl mx-auto px-3 sm:px-4 min-w-0 pb-20 md:pb-0">{children}</main><Footer /><div className="h-16 md:hidden" aria-hidden="true" /><ChatWidget /><VoiceOrder /><ContactButtons /><Marketing /><InstallApp /><AppUpdate /><AutoScrollClicked /><BugReporter /><OfflineBanner /></body></html>;
}
