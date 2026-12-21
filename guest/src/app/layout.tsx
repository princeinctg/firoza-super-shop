import "./globals.css";
import type { Metadata, Viewport } from "next";
import { Header, Footer } from "@/components/ui";
import ChatWidget from "@/components/ChatWidget";
import ContactButtons from "@/components/ContactButtons";
import Marketing from "@/components/Marketing";
import InstallApp from "@/components/InstallApp";
export const metadata: Metadata = {
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Firoza Guest", statusBarStyle: "default" },
  icons: { apple: "/pwa-icon/192" },
  title: "ফিরোজা সুপার শপ (অতিথি) — লগইন লাগবে না",
  description: "গেস্ট দোকান — লগইন বা পাসওয়ার্ড ছাড়াই অর্ডার করুন। ১০০% আসল আমদানি করা ও স্থানীয় পণ্য সারা বাংলাদেশে ডেলিভারি।",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="bn" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: "(function(){try{var t=localStorage.getItem('firoza-theme');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark');}catch(e){}})();" }} /></head><body><Header /><main className="w-full max-w-7xl mx-auto px-3 sm:px-4 min-w-0 pb-20 md:pb-0">{children}</main><Footer /><div className="h-16 md:hidden" aria-hidden="true" /><ChatWidget /><ContactButtons /><Marketing /><InstallApp /></body></html>;
}
