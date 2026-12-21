import "./globals.css";
import type { Metadata } from "next";
import Shell from "@/components/Shell";
import InstallApp from "@/components/InstallApp";
import { LangProvider } from "@/lib/i18n";
export const metadata: Metadata = { title: "Firoza Super Shop — Operator", manifest: "/manifest.webmanifest", appleWebApp: { capable: true, title: "Firoza Operator", statusBarStyle: "default" }, icons: { apple: "/pwa-icon/192" } };
// Runs before first paint so a saved dark theme never flashes light, and the
// document language matches the saved choice (default খাঁটি বাংলা).
const bootScript = `(function(){try{var t=localStorage.getItem('firoza-theme');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark');}var l=localStorage.getItem('firoza-lang');document.documentElement.lang=(l==='en')?'en':'bn';}catch(e){}})();`;
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="bn" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: bootScript }} />
      </head>
      <body><LangProvider><Shell>{children}</Shell><InstallApp /></LangProvider></body>
    </html>
  );
}
