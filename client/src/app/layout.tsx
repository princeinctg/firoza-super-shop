import "./globals.css";
import type { Metadata, Viewport } from "next";
import { Header, Footer } from "@/components/ui";
import ChatWidget from "@/components/ChatWidget";
import ContactButtons from "@/components/ContactButtons";
import Marketing from "@/components/Marketing";
import InstallApp from "@/components/InstallApp";
export const metadata: Metadata = {
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Firoza", statusBarStyle: "default" },
  icons: { apple: "/pwa-icon/192" },
  title: "Firoza Super Shop — Imported Chocolates, Cosmetics & Grocery",
  description: "100% authentic imported and local products delivered across Bangladesh. Chocolates, cosmetics, skincare, grocery, baby care and more.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="bn" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: "(function(){try{var t=localStorage.getItem('firoza-theme');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark');}catch(e){}})();" }} /></head><body><Header /><main className="w-full max-w-7xl mx-auto px-3 sm:px-4 min-w-0 pb-20 md:pb-0">{children}</main><Footer /><div className="h-16 md:hidden" aria-hidden="true" /><ChatWidget /><ContactButtons /><Marketing /><InstallApp /></body></html>;
}
