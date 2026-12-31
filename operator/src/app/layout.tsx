import "./globals.css";
import OfflineBanner from "@/components/OfflineBanner";
import { LEGACY_POLYFILL } from "@/lib/legacy-polyfill";
import AutoScrollClicked from "@/components/AutoScrollClicked";
import BugReporter from "@/components/BugReporter";
import type { Metadata, Viewport } from "next";
import Shell from "@/components/Shell";
import BootSplash from "@/components/BootSplash";
import InstallApp from "@/components/InstallApp";
import AppUpdate from "@/components/AppUpdate";
import { LangProvider } from "@/lib/i18n";
export const metadata: Metadata = { title: "Firoza Super Shop — Operator", manifest: "/manifest.webmanifest", appleWebApp: { capable: true, title: "Firoza Operator", statusBarStyle: "default" }, icons: { icon: [{ url: "/favicon.svg", type: "image/svg+xml" }, { url: "/pwa-icon/192", sizes: "192x192", type: "image/png" }], shortcut: "/favicon.svg", apple: [{ url: "/pwa-icon/192", sizes: "192x192", type: "image/png" }] }, other: { "mobile-web-app-capable": "yes" } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", colorScheme: "light dark", themeColor: "#059669" };
// Runs before first paint so a explicitly saved dark theme never flashes light; first visit is always light, ignoring system dark mode, and the
// document language matches the saved choice (default খাঁটি বাংলা).
const bootScript = `(function(){try{var d=localStorage.getItem('firoza-theme')==='dark';document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light';document.documentElement.style.background=d?'#17102e':'#fbfaff';var l=localStorage.getItem('firoza-lang');document.documentElement.lang=(l==='bn')?'bn':'en';}catch(e){document.documentElement.classList.remove('dark');document.documentElement.style.colorScheme='light';}document.addEventListener('error',function(e){var t=e.target;if(!t||t.tagName!=='IMG'||t.dataset.cdnFallback)return;var s=t.src||'';var i=s.indexOf('/_next/image?');if(i<0)return;try{var u=new URL(s).searchParams.get('url');if(u&&u!==s){t.dataset.cdnFallback='1';t.src=u;}}catch(x){}},true);})();`;
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning style={{ background: "#fbfaff" }}>
      <head><link rel="preconnect" href="https://fonts.googleapis.com" /><link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" /><link href="https://fonts.googleapis.com/css2?family=Hind+Siliguri:wght@400;500;600;700&display=swap" rel="stylesheet" /><link rel="preconnect" href="https://firoza-api-backup.vercel.app" crossOrigin="anonymous" /><link rel="preconnect" href="https://firoza-super-shop-wv57.vercel.app" crossOrigin="anonymous" />
        <script dangerouslySetInnerHTML={{ __html: LEGACY_POLYFILL }} /><script dangerouslySetInnerHTML={{ __html: bootScript }} />
      </head>
      <body style={{ background: "#fbfaff" }}><BootSplash label="Operator Panel" /><noscript><div style={{ padding: 16, textAlign: "center", fontWeight: 700 }}>JavaScript off / old browser? <a href="/lite.html">Lite page — call / WhatsApp order</a></div></noscript><LangProvider><Shell>{children}</Shell><InstallApp /><AppUpdate /><AutoScrollClicked /><BugReporter /><OfflineBanner /></LangProvider></body>
    </html>
  );
}
