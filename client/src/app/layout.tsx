import "./globals.css";
import type { Metadata } from "next";
import { Header, Footer } from "@/components/ui";
import ChatWidget from "@/components/ChatWidget";
import ContactButtons from "@/components/ContactButtons";
export const metadata: Metadata = {
  title: "Firoza Super Shop — Imported Chocolates, Cosmetics & Grocery",
  description: "100% authentic imported and local products delivered across Bangladesh. Chocolates, cosmetics, skincare, grocery, baby care and more.",
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body><Header /><main className="max-w-7xl mx-auto px-3 sm:px-4">{children}</main><Footer /><ChatWidget /><ContactButtons /></body></html>;
}
