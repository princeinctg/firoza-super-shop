"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Reveal } from "@/components/ui";
import { api } from "@/lib/api";
import { useLang } from "@/lib/i18n";
export default function Register() {
  const { t } = useLang();
  const router = useRouter();
  const [f, setF] = useState({ name: "", email: "", phone: "", password: "", confirmPassword: "" });
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState(1);
  const [msg, setMsg] = useState("");
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  async function register(e: any) {
    e.preventDefault();
    try {
      const d = await api("/api/auth/register", { method: "POST", body: JSON.stringify({ ...f, marketingConsent }) });
      setStep(2);
      setMsg(d.otpDelivered ? "আপনার ইমেইলে OTP পাঠানো হয়েছে।" : d.devOtp ? `Dev OTP (email provider not configured): ${d.devOtp}` : (d.otpWarning || "সাইন আপ হয়েছে। OTP দিন।"));
    } catch (err: any) { setMsg(err.message); }
  }
  async function verify(e: any) {
    e.preventDefault();
    try {
      const d = await api("/api/auth/verify-otp", { method: "POST", body: JSON.stringify({ email: f.email || undefined, phone: f.email ? undefined : f.phone, code: otp }) });
      localStorage.setItem("firoza-token", d.token);
      localStorage.setItem("firoza-user", JSON.stringify(d.user));
      router.push((() => { const n = new URLSearchParams(location.search).get("next"); return n && n.startsWith("/") && !n.startsWith("//") ? n : "/orders"; })());
    } catch (err: any) { setMsg(err.message); }
  }
  const input = "w-full border rounded-xl px-4 py-3 outline-none focus:border-purple-500";
  return (
    <div className="pt-10 max-w-md mx-auto">
      <Reveal>
        {step === 1 ? (
          <form onSubmit={register} className="bg-white rounded-3xl shadow p-7 space-y-3">
            <h1 className="text-2xl font-black text-center">{t("createAccount")}</h1>
            <input required value={f.name} onChange={set("name")} placeholder={t("fullName")} className={input} />
            <input type="email" value={f.email} onChange={set("email")} placeholder="ইমেইল ঠিকানা" className={input} />
            <input value={f.phone} onChange={set("phone")} placeholder={t("mobileNumber")} className={input} />
            <input required type="password" value={f.password} onChange={set("password")} placeholder="পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)" className={input} />
            <input required type="password" value={f.confirmPassword} onChange={set("confirmPassword")} placeholder="পাসওয়ার্ড আবার দিন" className={input} />
            {msg && <p className="bg-red-50 text-red-600 text-sm rounded-xl p-3">{msg}</p>}
            <label className="flex items-start gap-2 text-sm cursor-pointer">
              <input type="checkbox" checked={marketingConsent} onChange={e => setMarketingConsent(e.target.checked)} className="mt-1 w-4 h-4 accent-purple-700" />
              <span>অফার ও Facebook বিজ্ঞাপনে প্রাসঙ্গিক অফার পেতে রাজি আছি (ঐচ্ছিক)</span>
            </label>
            <button className="grad text-white font-black w-full py-3 rounded-full">সাইন আপ করুন ও OTP নিন</button>
            <p className="text-center text-sm">{t("alreadyAccount")} <Link href="/login" className="text-purple-700 font-bold">{t("login")}</Link></p>
          </form>
        ) : (
          <form onSubmit={verify} className="bg-white rounded-3xl shadow p-7 space-y-3 text-center">
            <p className="text-5xl">📩</p>
            <h1 className="text-2xl font-black">OTP যাচাই করুন</h1>
            <p className="text-sm text-slate-500">৬ সংখ্যার কোড, ৫ মিনিটের মধ্যে ব্যবহার করুন।</p>
            {msg && <p className="bg-purple-50 text-purple-800 text-sm rounded-xl p-3">{msg}</p>}
            <input required value={otp} onChange={e => setOtp(e.target.value)} placeholder="------" maxLength={6} autoComplete="one-time-code"
              className="w-full border-2 rounded-xl px-4 py-3 text-center text-2xl tracking-[0.5em] outline-none focus:border-purple-500" />
            <button className="grad text-white font-black w-full py-3 rounded-full">যাচাই করে এগিয়ে যান</button>
          </form>
        )}
      </Reveal>
    </div>
  );
}
