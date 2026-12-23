"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ProductCard, Reveal, getWishlist } from "@/components/ui";
import { api, token } from "@/lib/api";
import { useLang } from "@/lib/i18n";
import { Heart } from "lucide-react";

export default function WishlistPage() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [items, setItems] = useState<any[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const sync = () => setItems(getWishlist());
    sync(); setLoaded(true);
    window.addEventListener("firoza-wishlist", sync);
    // Logged-in (client): merge account wishlist from server into device list.
    if (token()) {
      api("/api/wishlist").then(d => {
        const serverItems = d.data || d.wishlist || d.items || [];
        if (Array.isArray(serverItems) && serverItems.length) {
          const local = getWishlist();
          const merged = [...local];
          for (const it of serverItems) if (!merged.some((x: any) => x._id === it._id)) merged.push(it);
          localStorage.setItem("firoza-wishlist", JSON.stringify(merged));
          window.dispatchEvent(new Event("firoza-wishlist"));
        }
      }).catch(() => {});
    }
    return () => window.removeEventListener("firoza-wishlist", sync);
  }, []);
  return (
    <div className="pt-6">
      <h1 className="text-2xl sm:text-3xl font-black mb-1 inline-flex items-center gap-2"><Heart size={27} className="text-pink-600" fill="currentColor" aria-hidden="true" />{t("wishlist")}</h1>
      <p className="text-slate-500 text-sm mb-5">{L("পছন্দের পণ্য এখানে থাকবে — হার্ট চাপলেই যোগ/বাদ হবে।", "Your favourite products live here — tap the heart to add or remove.")}</p>
      {loaded && items.length === 0 ? (
        <div className="text-center bg-white rounded-3xl p-10 shadow-sm max-w-md mx-auto">
          <p className="mb-3 grid place-items-center text-pink-300"><Heart size={64} strokeWidth={1.4} aria-hidden="true" /></p>
          <p className="font-bold mb-4">{L("পছন্দের তালিকা খালি। পণ্যের হার্ট চাপলেই এখানে আসবে।", "Your wishlist is empty. Tap a product heart and it will appear here.")}</p>
          <Link href="/shop" className="grad text-white font-black px-7 py-3 rounded-full inline-block">{L("কেনাকাটা করুন", "Shop Now")}</Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 min-w-0">
          {items.map((p, i) => <ProductCard key={p._id} p={p} delay={(i % 4) * 0.06} />)}
        </div>
      )}
    </div>
  );
}
