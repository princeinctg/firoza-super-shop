"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, token } from "@/lib/api";
import { clearSession } from "@/lib/session";
import { useLang } from "@/lib/i18n";
import { AddressBookManager } from "@/components/SavedAddresses";
import SecuritySettings from "@/components/SecuritySettings";

export default function Profile() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [user, setUser] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [hasToken, setHasToken] = useState<boolean | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const u = JSON.parse(localStorage.getItem("firoza-user") || "null");
      if (u && (u.email === "customer@firoza.shop" || u.name === "Demo Customer")) {
        clearSession(); location.reload(); return;
      }
    } catch {}
    setHasToken(!!token());
    if (!token()) return;
    api("/api/auth/me").then(d => { setUser(d.user); localStorage.setItem("firoza-user", JSON.stringify(d.user)); }).catch(() => {});
  }, []);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // same file can be re-picked after an error
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.type)) { setMsg(L("শুধু ছবি দিন (JPG/PNG/WebP/GIF)", "Only image files (JPG/PNG/WebP/GIF)")); return; }
    if (file.size > 4 * 1024 * 1024) { setMsg(L("ছবি ৪ মেগাবাইটের বেশি হবে না", "Image must not exceed 4MB")); return; }
    setBusy(true); setMsg("");
    try {
      const dataUrl: string = await new Promise((res, rej) => {
        const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(file);
      });
      const d = await api("/api/auth/profile/picture", { method: "POST", body: JSON.stringify({ dataUrl }) });
      setUser(d.user);
      localStorage.setItem("firoza-user", JSON.stringify(d.user));
      window.dispatchEvent(new Event("firoza-user"));
      setMsg(L("✅ প্রোফাইল ছবি আপডেট হয়েছে", "✅ Profile picture updated"));
    } catch (err: any) { setMsg(err.message); }
    setBusy(false);
  }

  if (hasToken === null) return <div className="pt-16 text-center text-slate-500 animate-pulse">{t("loading")}</div>;
  if (!hasToken) return (
    <div className="pt-10 max-w-md mx-auto text-center bg-white rounded-3xl p-8 shadow-sm">
      <p className="text-6xl mb-3">👤</p>
      <h1 className="text-2xl font-black mb-2">{L("আমার প্রোফাইল", "My Profile")}</h1>
      <p className="mb-5 text-slate-600">{L("প্রোফাইল, অর্ডারের হিসাব আর ছবি পেতে লগইন করুন। অ্যাকাউন্ট না থাকলে সাইন আপ করুন — এক মিনিটেই হয়ে যাবে।", "Login to see your profile, order history and picture. No account? Sign up — it takes a minute.")}</p>
      <div className="flex flex-col sm:flex-row gap-3 justify-center">
        <Link href="/register" className="grad text-white font-black px-8 py-3.5 rounded-full inline-block text-base shadow">{L("✨ সাইন আপ করুন", "✨ Sign Up")}</Link>
        <Link href="/login" className="border-2 border-purple-600 text-purple-700 font-black px-8 py-3.5 rounded-full inline-block text-base">{L("লগইন করুন", "Login")}</Link>
      </div>
      <p className="text-sm text-slate-500 mt-4">{L("পণ্য দেখতে অ্যাকাউন্ট লাগবে না, কিনতে লগইন লাগবে —", "Browsing needs no account; buying needs login —")} <Link href="/shop" className="text-purple-700 font-bold">{t("startShopping")}</Link></p>
    </div>
  );
  return (
    <div className="pt-6 max-w-2xl mx-auto w-full min-w-0">
      <h1 className="text-3xl font-black mb-5">{L("আমার প্রোফাইল", "My Profile")} 👤</h1>
      <div className="bg-white rounded-3xl shadow-sm p-6 text-center max-w-md mx-auto">
        {user?.avatar
          ? <img src={user.avatar} alt={t("profile")} className="w-32 h-32 rounded-full object-cover mx-auto border-4 border-purple-200" />
          : <div className="w-32 h-32 rounded-full grad text-white text-5xl font-black flex items-center justify-center mx-auto">{(user?.name || "?")[0]}</div>}
        <h2 className="text-xl font-black mt-4">{user?.name}</h2>
        <p className="text-sm text-slate-500">{user?.email || user?.phone}</p>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={onFile} />
        <button disabled={busy} onClick={() => fileRef.current?.click()} className="grad text-white font-black px-6 py-2.5 rounded-full mt-5 disabled:opacity-40">
          {busy ? L("আপলোড হচ্ছে...", "Uploading...") : L("📷 প্রোফাইল ছবি বদলান", "📷 Change Profile Picture")}
        </button>
        {msg && <p className="text-sm mt-3">{msg}</p>}
        <div className="flex justify-center gap-3 mt-5 text-sm font-bold">
          <Link href="/orders" className="text-purple-700">{L("আমার অর্ডার ও খরচের হিসাব", "My Orders & Cost History")}</Link>
          <Link href="/wishlist" className="text-pink-600">❤️ {t("wishlist")}</Link>
          <button className="text-red-600" onClick={async () => { await api("/api/auth/logout", { method: "POST", body: JSON.stringify({ refreshToken: localStorage.getItem("firoza-refresh-token") || "" }) }).catch(() => {}); clearSession(); location.href = "/login"; }}>{L("লগআউট", "Logout")}</button>
        </div>
      </div>
      <SecuritySettings />
      <AddressBookManager />
    </div>
  );
}
