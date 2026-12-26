import "./globals.css";
import { LEGACY_POLYFILL } from "@/lib/legacy-polyfill";
import AutoScrollClicked from "@/components/AutoScrollClicked";
import type { Metadata, Viewport } from "next";
import { Header, Footer } from "@/components/ui";
import dynamic from "next/dynamic";
import BootSplash from "@/components/BootSplash";
// King 2026-12-26 app fast load: chat/marketing/install are not needed
// for first paint — code-split them out of the initial bundle.
const ChatWidget = dynamic(() => import("@/components/ChatWidget"));
import ContactButtons from "@/components/ContactButtons";
const Marketing = dynamic(() => import("@/components/Marketing"));
const InstallApp = dynamic(() => import("@/components/InstallApp"));
// A malformed NEXT_PUBLIC_SITE_URL (no https://, trailing slash) must not
// crash the Vercel build or produce "//shop" canonicals.
function siteUrl(fallback: string): URL {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "");
  try { return new URL(raw || fallback); } catch { return new URL(fallback); }
}
export const metadata: Metadata = {
  metadataBase: siteUrl("https://firoza-super-shop-wv57.vercel.app"),
  openGraph: { title: "Firoza Super Shop", description: "আসল পণ্য, ক্যাশ অন ডেলিভারি — হালিশহর এল ব্লকে ডেলিভারি ফ্রি", siteName: "Firoza Super Shop", type: "website", locale: "bn_BD", images: [{ url: "/pwa-icon/512", alt: "Firoza Super Shop" }] },
  twitter: { card: "summary_large_image", title: "Firoza Super Shop", description: "আসল পণ্য, ক্যাশ অন ডেলিভারি", images: ["/pwa-icon/512"] },
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Firoza", statusBarStyle: "default" },
  icons: { icon: [{ url: "/favicon.svg", type: "image/svg+xml" }, { url: "/pwa-icon/192", sizes: "192x192", type: "image/png" }], shortcut: "/favicon.svg", apple: [{ url: "/pwa-icon/192", sizes: "192x192", type: "image/png" }] }, other: { "mobile-web-app-capable": "yes" },
  title: "Firoza Super Shop — Imported Chocolates, Cosmetics & Grocery",
  description: "100% authentic imported and local products delivered across Bangladesh. Chocolates, cosmetics, skincare, grocery, baby care and more.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#6d28d9", colorScheme: "light dark" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en" suppressHydrationWarning style={{ background: "#fbfaff" }}><head><link rel="preconnect" href="https://firoza-super-shop-server.onrender.com" crossOrigin="anonymous" /><script dangerouslySetInnerHTML={{ __html: LEGACY_POLYFILL }} /><script dangerouslySetInnerHTML={{ __html: "(function(){try{var d=localStorage.getItem('firoza-theme')==='dark';document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light';document.documentElement.style.background=d?'#17102e':'#fbfaff';document.documentElement.lang=localStorage.getItem('firoza-lang')==='bn'?'bn':'en';}catch(e){document.documentElement.classList.remove('dark');document.documentElement.style.colorScheme='light';}document.addEventListener('error',function(e){var t=e.target;if(!t||t.tagName!=='IMG'||t.dataset.cdnFallback)return;var s=t.src||'';var i=s.indexOf('/_next/image?');if(i<0)return;try{var u=new URL(s).searchParams.get('url');if(u&&u!==s){t.dataset.cdnFallback='1';t.src=u;}}catch(x){}},true);})();" }} /></head><body style={{ background: "#fbfaff" }}><BootSplash label="Super Shop" /><Header /><main className="w-full max-w-7xl mx-auto px-3 sm:px-4 min-w-0 pb-20 md:pb-0">{children}</main><Footer /><div className="h-16 md:hidden" aria-hidden="true" /><ChatWidget /><ContactButtons /><Marketing /><InstallApp /><AutoScrollClicked /></body></html>;
}
