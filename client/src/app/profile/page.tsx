"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, token } from "@/lib/api";
import { clearSession } from "@/lib/session";
import { useLang } from "@/lib/i18n";
import { AddressBookManager } from "@/components/SavedAddresses";
import SecuritySettings from "@/components/SecuritySettings";
import ProfileIcon, { ProfileIconKind } from "@/components/ProfileIcon";
import { User, Sparkles, Camera, ChevronDown } from "lucide-react";

export default function Profile() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const [user, setUser] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [hasToken, setHasToken] = useState<boolean | null>(null);
  const [openSection, setOpenSection] = useState<string | null>(null);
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
      setMsg(L("প্রোফাইল ছবি আপডেট হয়েছে", "Profile picture updated"));
    } catch (err: any) { setMsg(err.message); }
    setBusy(false);
  }

  if (hasToken === null) return <div className="pt-16 text-center text-slate-500 animate-pulse">{t("loading")}</div>;
  if (!hasToken) return (
    <div className="pt-10 max-w-md mx-auto text-center bg-white rounded-3xl p-8 shadow-sm">
      <p className="mb-3 grid place-items-center text-purple-300"><User size={64} strokeWidth={1.4} aria-hidden="true" /></p>
      <h1 className="text-2xl font-black mb-2">{L("আমার প্রোফাইল", "My Profile")}</h1>
      <p className="mb-5 text-slate-600">{L("প্রোফাইল, অর্ডারের হিসাব আর ছবি পেতে লগইন করুন। অ্যাকাউন্ট না থাকলে সাইন আপ করুন — এক মিনিটেই হয়ে যাবে।", "Login to see your profile, order history and picture. No account? Sign up — it takes a minute.")}</p>
      <div className="flex flex-col sm:flex-row gap-3 justify-center">
        <Link href="/register" className="grad text-white font-black px-8 py-3.5 rounded-full inline-flex items-center gap-2 text-base shadow"><Sparkles size={17} aria-hidden="true" />{L("সাইন আপ করুন", "Sign Up")}</Link>
        <Link href="/login" className="border-2 border-purple-600 text-purple-700 font-black px-8 py-3.5 rounded-full inline-block text-base">{L("লগইন করুন", "Login")}</Link>
      </div>
      <p className="text-sm text-slate-500 mt-4">{L("পণ্য দেখতে অ্যাকাউন্ট লাগবে না, কিনতে লগইন লাগবে —", "Browsing needs no account; buying needs login —")} <Link href="/shop" className="text-purple-700 font-bold">{t("startShopping")}</Link></p>
    </div>
  );
  const menu: [ProfileIconKind, string, string, string][] = [
    ["orders", L("আমার অর্ডার", "My Orders"), L("কী কিনেছেন দেখুন", "See what you bought"), "/orders"],
    ["wishlist", L("পছন্দের পণ্য", "Wishlist"), L("পছন্দ করে রাখা পণ্য", "Products you saved"), "/wishlist"],
    ["security", L("পাসওয়ার্ড বদলান", "Change Password"), L("এখনকার → নতুন পাসওয়ার্ড", "Current → new password"), "security"],
    ["face", L("Face দিয়ে যাচাই", "Face Check"), L("মুখ দেখিয়ে যাচাই", "Verify with your face"), "face"],
    ["twofa", L("ইমেইল কোড", "Email Code"), L("লগইনে কোড লাগবে", "Code needed at login"), "twofa"],
    ["address", L("ডেলিভারি ঠিকানা", "Delivery Address"), L("বাসা / অফিসের ঠিকানা", "Home / office address"), "address"],
  ];
  const logout = async () => {
    await api("/api/auth/logout", { method: "POST", body: JSON.stringify({ refreshToken: localStorage.getItem("firoza-refresh-token") || "" }) }).catch(() => {});
    clearSession(); location.href = "/login";
  };
  return (
    <div className="pt-6 pb-36 md:pb-24 max-w-3xl mx-auto w-full min-w-0">
      <h1 className="text-3xl font-black mb-5 flex items-center gap-2.5"><User size={30} className="text-purple-700" aria-hidden="true" />{L("আমার প্রোফাইল", "My Profile")}</h1>
      <div className="relative overflow-hidden bg-gradient-to-br from-blue-600 via-purple-600 to-pink-500 text-white rounded-[1.75rem] shadow-xl p-6 sm:p-8 text-center">
        {user?.avatar
          ? <img src={user.avatar} alt={t("profile")} className="w-28 h-28 sm:w-32 sm:h-32 rounded-full object-cover mx-auto border-4 border-white/70 shadow-lg" />
          : <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-white/20 text-white text-5xl font-black flex items-center justify-center mx-auto border-4 border-white/50">{(user?.name || "?")[0]}</div>}
        <h2 className="text-xl sm:text-2xl font-black mt-4 break-words">{user?.name}</h2>
        <p className="text-sm text-white/85 break-all">{user?.email || user?.phone}</p>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={onFile} />
        <button disabled={busy} onClick={() => fileRef.current?.click()} className="bg-white text-purple-800 font-black px-6 py-2.5 rounded-full mt-5 disabled:opacity-40 shadow inline-flex items-center gap-2">
          <Camera size={17} aria-hidden="true" />{busy ? L("আপলোড হচ্ছে...", "Uploading...") : L("প্রোফাইল ছবি বদলান", "Change Profile Picture")}
        </button>
        {msg && <p className="text-sm mt-3 font-bold">{msg}</p>}
      </div>

      <nav aria-label={L("প্রোফাইল মেনু", "Profile menu")} className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 mt-5">
        {menu.map(([icon, title, sub, href]) => {
          const collapsible = !href.startsWith("/");
          const open = openSection === href;
          const inner = (<>
            <ProfileIcon kind={icon} />
            <b className="block mt-3 text-sm sm:text-base leading-snug break-words">{title}</b>
            <span className="block text-xs text-slate-500 mt-0.5 break-words">{sub}</span>
            {collapsible && <ChevronDown size={18} aria-hidden="true"
              className={`mt-2 text-purple-600 transition-transform ${open ? "rotate-180" : ""}`} />}
          </>);
          const cls = `bg-white rounded-3xl shadow-sm border p-4 sm:p-5 min-w-0 text-left hover:shadow-md active:scale-[0.98] transition ${open ? "border-purple-400 ring-2 ring-purple-200" : "border-slate-200/70"}`;
          return collapsible ? (
            <button key={title} type="button" aria-expanded={open} data-no-scroll className={cls}
              onClick={() => {
                const next = open ? null : href;
                setOpenSection(next);
                if (next) {
                  // Audit fix: location.hash assignment = native instant
                  // jump fighting the smooth scrolls. replaceState sets
                  // the hash silently; SecuritySettings scrolls once to
                  // the exact sub-card. Address scrolls to its section.
                  const hash = next === "security" ? "security-password"
                    : next === "face" ? "security-face"
                    : next === "twofa" ? "security-twofa" : "";
                  if (hash) {
                    history.replaceState(null, "", "#" + hash);
                    window.dispatchEvent(new HashChangeEvent("hashchange"));
                  } else {
                    setTimeout(() => document.getElementById("profile-section")
                      ?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
                  }
                }
              }}>{inner}</button>
          ) : (
            <Link key={title} href={href} className={cls}>{inner}</Link>
          );
        })}
        <button type="button" onClick={logout}
          className="bg-red-50 rounded-3xl shadow-sm border border-red-200 p-4 sm:p-5 min-w-0 text-left hover:shadow-md active:scale-[0.98] transition">
          <ProfileIcon kind="logout" />
          <b className="block mt-3 text-sm sm:text-base leading-snug text-red-700">{L("লগআউট", "Logout")}</b>
          <span className="block text-xs text-red-500 mt-0.5">{L("এই ডিভাইস থেকে বেরিয়ে যান", "Sign out of this device")}</span>
        </button>
      </nav>

      {openSection && (
        <div id="profile-section" className="scroll-mt-24">
          {openSection === "address"
            ? <div id="addresses" className="scroll-mt-28"><AddressBookManager /></div>
            : <div id="security" className="scroll-mt-28"><SecuritySettings /></div>}
        </div>
      )}
    </div>
  );
}
