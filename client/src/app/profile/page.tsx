"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, token } from "@/lib/api";

export default function Profile() {
  const [user, setUser] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const u = JSON.parse(localStorage.getItem("firoza-user") || "null");
      if (u && (u.email === "customer@firoza.shop" || u.name === "Demo Customer")) {
        localStorage.removeItem("firoza-token"); localStorage.removeItem("firoza-user"); location.reload(); return;
      }
    } catch {}
    if (!token()) return;
    api("/api/auth/me").then(d => { setUser(d.user); localStorage.setItem("firoza-user", JSON.stringify(d.user)); }).catch(() => {});
  }, []);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) { setMsg("ছবি ৪MB-এর বেশি হবে না"); return; }
    setBusy(true); setMsg("");
    try {
      const dataUrl: string = await new Promise((res, rej) => {
        const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(file);
      });
      const d = await api("/api/auth/profile/picture", { method: "POST", body: JSON.stringify({ dataUrl }) });
      setUser(d.user);
      localStorage.setItem("firoza-user", JSON.stringify(d.user));
      window.dispatchEvent(new Event("firoza-user"));
      setMsg("✅ প্রোফাইল ছবি আপডেট হয়েছে");
    } catch (err: any) { setMsg(err.message); }
    setBusy(false);
  }

  if (!token()) return (
    <div className="pt-10 max-w-md mx-auto text-center bg-white rounded-3xl p-8 shadow-sm">
      <p className="text-6xl mb-3">👤</p>
      <h1 className="text-2xl font-black mb-2">আমার প্রোফাইল</h1>
      <p className="mb-5 text-slate-600">প্রোফাইল, অর্ডারের হিসাব আর ছবি পেতে লগইন করুন। অ্যাকাউন্ট না থাকলে সাইন আপ করুন — এক মিনিটেই হয়ে যাবে।</p>
      <div className="flex flex-col sm:flex-row gap-3 justify-center">
        <Link href="/register" className="grad text-white font-black px-8 py-3.5 rounded-full inline-block text-base shadow">✨ সাইন আপ করুন</Link>
        <Link href="/login" className="border-2 border-purple-600 text-purple-700 font-black px-8 py-3.5 rounded-full inline-block text-base">লগইন করুন</Link>
      </div>
      <p className="text-sm text-slate-500 mt-4">অ্যাকাউন্ট ছাড়াও অর্ডার করা যায় — <Link href="/shop" className="text-purple-700 font-bold">কেনাকাটা করুন</Link></p>
    </div>
  );
  return (
    <div className="pt-6 max-w-md mx-auto">
      <h1 className="text-3xl font-black mb-5">আমার প্রোফাইল 👤</h1>
      <div className="bg-white rounded-3xl shadow-sm p-6 text-center">
        {user?.avatar
          ? <img src={user.avatar} alt="Profile" className="w-32 h-32 rounded-full object-cover mx-auto border-4 border-purple-200" />
          : <div className="w-32 h-32 rounded-full grad text-white text-5xl font-black flex items-center justify-center mx-auto">{(user?.name || "?")[0]}</div>}
        <h2 className="text-xl font-black mt-4">{user?.name}</h2>
        <p className="text-sm text-slate-500">{user?.email || user?.phone}</p>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={onFile} />
        <button disabled={busy} onClick={() => fileRef.current?.click()} className="grad text-white font-black px-6 py-2.5 rounded-full mt-5 disabled:opacity-40">
          {busy ? "আপলোড হচ্ছে..." : "📷 প্রোফাইল ছবি বদলান"}
        </button>
        {msg && <p className="text-sm mt-3">{msg}</p>}
        <div className="flex justify-center gap-3 mt-5 text-sm font-bold">
          <Link href="/orders" className="text-purple-700">আমার অর্ডার / খরচের হিসাব</Link>
          <Link href="/wishlist" className="text-pink-600">❤️ পছন্দের তালিকা</Link>
          <button className="text-red-600" onClick={() => { localStorage.removeItem("firoza-token"); localStorage.removeItem("firoza-user"); window.dispatchEvent(new Event("firoza-user")); location.href = "/login"; }}>লগআউট</button>
        </div>
      </div>
    </div>
  );
}
