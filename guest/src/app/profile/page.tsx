"use client";
import Link from "next/link";

// Guest panel only (King): no sign up / sign in here.
export default function GuestProfile() {
  return (
    <div className="pt-10 max-w-md mx-auto text-center bg-white rounded-3xl p-8 shadow-sm">
      <p className="text-6xl mb-3">👤</p>
      <h1 className="text-2xl font-black mb-2">গেস্ট</h1>
      <p className="mb-5 text-slate-600">এটা গেস্ট প্যানেল — অ্যাকাউন্ট ছাড়াই কেনাকাটা আর অর্ডার করা যায়।</p>
      <div className="flex flex-col gap-3">
        <Link href="/shop" className="grad text-white font-black px-8 py-3.5 rounded-full inline-block text-base shadow">🛍️ কেনাকাটা করুন</Link>
        <Link href="/track" className="border-2 border-purple-600 text-purple-700 font-black px-8 py-3.5 rounded-full inline-block text-base">📦 অর্ডার ট্র্যাক করুন</Link>
        <Link href="/wishlist" className="border-2 border-pink-400 text-pink-600 font-black px-8 py-3.5 rounded-full inline-block text-base">❤️ পছন্দের তালিকা</Link>
        <Link href="/cart" className="border-2 border-slate-300 text-slate-700 font-black px-8 py-3.5 rounded-full inline-block text-base">🛒 কার্ট দেখুন</Link>
      </div>
    </div>
  );
}
