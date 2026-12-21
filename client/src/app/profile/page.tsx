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
    <div className="pt-10 max-w-md mx-auto text-center bg-white rounded-3xl p-8">
      <p className="mb-4">প্রোফাইল ছবি দিতে লগইন করুন</p>
      <Link href="/login" className="grad text-white font-bold px-6 py-3 rounded-full inline-block">লগইন</Link>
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
        </div>
      </div>
    </div>
  );
}
