"use client";
import Link from "next/link";
import { useLang } from "@/lib/i18n";

// Guest panel only (King): no sign up / sign in here.
export default function GuestProfile() {
  const { lang } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  return (
    <div className="pt-10 max-w-md mx-auto text-center bg-white rounded-3xl p-8 shadow-sm">
      <p className="text-6xl mb-3">👤</p>
      <h1 className="text-2xl font-black mb-2">{L("গেস্ট", "Guest")}</h1>
      <p className="mb-5 text-slate-600">{L("এটা গেস্ট প্যানেল — অ্যাকাউন্ট ছাড়াই কেনাকাটা আর অর্ডার করা যায়।", "This is the guest panel — shop and order without an account.")}</p>
      <div className="flex flex-col gap-3">
        <Link href="/shop" className="grad text-white font-black px-8 py-3.5 rounded-full inline-block text-base shadow">{L("🛍️ কেনাকাটা করুন", "🛍️ Shop Now")}</Link>
        <Link href="/track" className="border-2 border-purple-600 text-purple-700 font-black px-8 py-3.5 rounded-full inline-block text-base">{L("📦 অর্ডার ট্র্যাক করুন", "📦 Track Order")}</Link>
        <Link href="/wishlist" className="border-2 border-pink-400 text-pink-600 font-black px-8 py-3.5 rounded-full inline-block text-base">{L("❤️ পছন্দের তালিকা", "❤️ Wishlist")}</Link>
        <Link href="/cart" className="border-2 border-slate-300 text-slate-700 font-black px-8 py-3.5 rounded-full inline-block text-base">{L("🛒 কার্ট দেখুন", "🛒 View Cart")}</Link>
      </div>
    </div>
  );
}
