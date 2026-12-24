"use client";
import { motion } from "framer-motion";
import { Phone } from "lucide-react";
import { useLang } from "@/lib/i18n";
import { usePathname } from "next/navigation";

// Numbers come from env only — never hardcode real numbers in code.
// NEXT_PUBLIC_WHATSAPP_NUMBER / NEXT_PUBLIC_CALL_NUMBER (country code + number, digits)
const WA = (process.env.NEXT_PUBLIC_WHATSAPP_NUMBER || "").replace(/[^\d]/g, "");
const CALL = (process.env.NEXT_PUBLIC_CALL_NUMBER || "").replace(/[^\d+]/g, "");

export default function ContactButtons() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const pathname = usePathname();
  if (["/login","/register","/cart","/checkout"].includes(pathname) || pathname.startsWith("/profile")) return null; // clean auth pages (King)
  if (pathname === "/orders" || pathname.startsWith("/orders/")) return null; // King: no corner WhatsApp/call logos overlapping orders
  if (pathname.startsWith("/product/")) return null; // would cover the sticky Chat button
  if (!WA && !CALL) return null;
  return (
    <div className="fixed bottom-24 md:bottom-5 left-3 sm:left-5 z-[60] flex flex-col gap-3">
      {WA && (
        <motion.a
          href={`https://wa.me/${WA}?text=${encodeURIComponent(L("আসসালামু আলাইকুম! Firoza Super Shop থেকে পণ্য সম্পর্কে জানতে চাই।", "Assalamu Alaikum! I want to know about a product from Firoza Super Shop."))}`}
          target="_blank" rel="noopener noreferrer" aria-label={L("হোয়াটসঅ্যাপে চ্যাট করুন", "Chat on WhatsApp")}
          initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.4 }}
          className="flex items-center gap-2 bg-[#25D366] text-white font-bold rounded-full pl-3.5 pr-4 py-3 shadow-2xl hover:scale-105 transition">
          <svg viewBox="0 0 32 32" className="h-6 w-6 shrink-0 fill-white text-white" aria-hidden>
            <path d="M16 3C9.4 3 4 8.3 4 14.9c0 2.6.8 5 2.4 7L4.6 29l7.3-1.9c1.3.7 2.7 1 4.1 1 6.6 0 12-5.3 12-11.9S22.6 3 16 3zm0 21.8c-1.4 0-2.8-.4-4-1.1l-.3-.2-3 .8.8-2.9-.2-.3a9.7 9.7 0 0 1-1.5-5.2C7.8 10.5 11.5 6.9 16 6.9s8.2 3.6 8.2 8-3.7 9.9-8.2 9.9zm4.5-6.9c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a7.5 7.5 0 0 1-3.7-3.2c-.3-.5.3-.5.8-1.6a.5.5 0 0 0 0-.5c-.1-.1-.6-1.4-.8-1.9-.2-.5-.4-.4-.6-.4h-.5c-.2 0-.5.1-.7.3-.9.9-1.1 2.2-.2 4.1a13.6 13.6 0 0 0 5.3 4.7c2 .9 2.4.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2 0-.1-.2-.2-.4-.3z" />
          </svg>
          <span className="hidden sm:inline text-sm">{t("whatsapp")}</span>
        </motion.a>
      )}
      {CALL && (
        <motion.a href={`tel:${CALL}`} aria-label={L("দোকানে কল করুন", "Call the shop")}
          initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.55 }}
          className="flex items-center gap-2 grad text-white font-bold rounded-full pl-3.5 pr-4 py-3 shadow-2xl hover:scale-105 transition">
          <Phone size={22} className="shrink-0 fill-white text-white" strokeWidth={2.2} />
          <span className="hidden sm:inline text-sm">{t("callNow")}</span>
        </motion.a>
      )}
    </div>
  );
}
