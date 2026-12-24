import "./globals.css";
import AutoScrollClicked from "@/components/AutoScrollClicked";
import type { Metadata, Viewport } from "next";
import Shell from "@/components/Shell";
import InstallApp from "@/components/InstallApp";
import { LangProvider } from "@/lib/i18n";
export const metadata: Metadata = { title: "Firoza Super Shop — Operator", manifest: "/manifest.webmanifest", appleWebApp: { capable: true, title: "Firoza Operator", statusBarStyle: "default" }, icons: { icon: [{ url: "/favicon.svg", type: "image/svg+xml" }, { url: "/pwa-icon/192", sizes: "192x192", type: "image/png" }], shortcut: "/favicon.svg", apple: [{ url: "/pwa-icon/192", sizes: "192x192", type: "image/png" }] }, other: { "mobile-web-app-capable": "yes" } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#059669" };
// Runs before first paint so a explicitly saved dark theme never flashes light; first visit is always light, ignoring system dark mode, and the
// document language matches the saved choice (default খাঁটি বাংলা).
const bootScript = `(function(){try{var d=localStorage.getItem('firoza-theme')==='dark';document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light';var l=localStorage.getItem('firoza-lang');document.documentElement.lang=(l==='bn')?'bn':'en';}catch(e){document.documentElement.classList.remove('dark');document.documentElement.style.colorScheme='light';}})();`;
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><link rel="preconnect" href="https://firoza-super-shop-server.onrender.com" crossOrigin="anonymous" /><link rel="preconnect" href="https://firoza-super-shop-wv57.vercel.app" crossOrigin="anonymous" />
        <script dangerouslySetInnerHTML={{ __html: bootScript }} />
      </head>
      <body><LangProvider><Shell>{children}</Shell><InstallApp /><AutoScrollClicked /></LangProvider></body>
    </html>
  );
}
