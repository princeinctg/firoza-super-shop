"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Reveal } from "@/components/ui";
import { api, API, localizeMessage } from "@/lib/api";
import { setSession } from "@/lib/session";
import { useLang } from "@/lib/i18n";
import { MailCheck } from "lucide-react";
import { isReservedName } from "@/lib/reserved-name";
export default function Register() {
  const { lang, t } = useLang();
  const L = (bn: string, en: string) => (lang === "en" ? en : bn);
  const router = useRouter();
  const pasteOtp = (setter: (v: string) => void) => (e: any) => { const text = e.clipboardData?.getData("text") || ""; const m = text.match(/\d{6}/); const digits = text.replace(/\D/g, "").slice(0, 6); if (m || digits) { e.preventDefault(); setter(m ? m[0] : digits); } };
  const [f, setF] = useState({ name: "", email: "", phone: "", password: "", confirmPassword: "" });
  const [marketingConsent, setMarketingConsent] = useState(false);
  const [updateConsent, setUpdateConsent] = useState(false);
  const [otp, setOtp] = useState("");
  const [step, setStep] = useState(1);
  const [msg, setMsg] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false); // synchronous duplicate-submit guard
  const [loginHref, setLoginHref] = useState("/login");
  useEffect(() => {
    const n = new URLSearchParams(location.search).get("next");
    if (n && n.startsWith("/") && !n.startsWith("//") && !n.includes("\\"))
      setLoginHref(`/login?next=${encodeURIComponent(n)}`);
  }, []);
  useEffect(() => { if (!cooldown) return; const id = setInterval(() => setCooldown(c => Math.max(0, c - 1)), 1000); return () => clearInterval(id); }, [cooldown > 0]);
  async function resend() {
    if (cooldown || busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try {
      const d = await api("/api/auth/resend-otp", { method: "POST", body: JSON.stringify({ email: f.email || undefined, phone: f.email ? undefined : f.phone }) });
      // King 2026-12-28: mail na gele 60s wait na — server drops the
      // undelivered code, so Resend stays tappable immediately.
      setCooldown(d.otpDelivered || d.devOtp ? 60 : 0);
      setMsg(d.otpDelivered ? L("নতুন ওটিপি পাঠানো হয়েছে। ইনবক্সে না পেলে Spam/Promotions ফোল্ডার দেখুন।", "New OTP sent. Check Spam/Promotions if it is not in your inbox.") : L("ওটিপি পাঠানো যায়নি, আবার চেষ্টা করুন।", "OTP could not be sent, please try again."));
    } catch (err: any) { setMsg(err.message); }
    finally { busyRef.current = false; setBusy(false); }
  }
  const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  async function register(e: any) {
    e.preventDefault();
    if (busyRef.current) return;
    if (!updateConsent) { setMsg(L("সাইন আপ করতে অ্যাকাউন্ট আপডেট ও শর্তের বক্সে টিক দিন।", "Please tick the account updates and terms box to sign up.")); return; }
    if (f.password !== f.confirmPassword) { setMsg(L("দুই পাসওয়ার্ড মিলছে না।", "Passwords do not match.")); return; }
    if (isReservedName(f.name)) { setMsg(L("এই নাম ব্যবহার হবে না, আসল নাম ব্যবহার করুন।", "This name cannot be used, please use your real name.")); return; }
    if (!f.email.trim() && !f.phone.trim()) { setMsg(L("ইমেইল অথবা মোবাইল নম্বর দিন।", "Enter your email or mobile number.")); return; }
    busyRef.current = true; setBusy(true);
    try {
      const payload: any = { name: f.name.trim(), password: f.password, confirmPassword: f.confirmPassword, marketingConsent, updateConsent };
      if (f.email.trim()) payload.email = f.email.trim().toLowerCase();
      if (f.phone.trim()) payload.phone = f.phone.trim();
      const d = await api("/api/auth/register", { method: "POST", body: JSON.stringify(payload) });
      setStep(2); setCooldown(d.otpDelivered || d.devOtp ? 60 : 0);
      setMsg(d.otpDelivered ? L("আপনার ইমেইলে ওটিপি পাঠানো হয়েছে। ইনবক্সে না পেলে Spam/Promotions ফোল্ডার দেখুন।", "OTP sent to your email. Check Spam/Promotions if it is not in your inbox.") : d.devOtp ? L(`ডেভ ওটিপি (ইমেইল মাধ্যম চালু নেই): ${d.devOtp}`, `Dev OTP (email provider not configured): ${d.devOtp}`) : (d.otpWarning ? localizeMessage(d.otpWarning) : L("সাইন আপ হয়েছে। ওটিপি দিন।", "Signed up. Enter the OTP.")));
    } catch (err: any) { setMsg(err.message); }
    finally { busyRef.current = false; setBusy(false); }
  }
  async function verify(e: any) {
    e.preventDefault();
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true);
    try {
      const d = await api("/api/auth/verify-otp", { method: "POST", body: JSON.stringify({ email: f.email || undefined, phone: f.email ? undefined : f.phone, code: otp }) });
      if (d.requires2fa) { router.push("/login"); return; } // 2FA account: finish via login
      setSession(d.token, d.user, d.refreshToken);
      router.push((() => { const n = new URLSearchParams(location.search).get("next"); return n && n.startsWith("/") && !n.startsWith("//") && !n.includes("\\") ? n : "/orders"; })());
    } catch (err: any) { setMsg(err.message); }
    finally { busyRef.current = false; setBusy(false); }
  }
  const input = "w-full border rounded-xl px-4 py-3 outline-none focus:border-purple-500";
  return (
    <div className="pt-8 pb-24 md:pb-10 px-1 max-w-md mx-auto">
      <Reveal>
        {step === 1 ? (
          <form onSubmit={register} className="bg-white rounded-3xl shadow p-7 space-y-3">
            <h1 className="text-2xl font-black text-center">{t("createAccount")}</h1>
            <input required minLength={2} maxLength={80} autoComplete="name" value={f.name} onChange={set("name")} placeholder={t("fullName")} aria-label={t("fullName")} className={input} />
            <input type="email" autoComplete="email" value={f.email} onChange={set("email")} placeholder={L("ইমেইল ঠিকানা", "Email address")} aria-label={L("ইমেইল ঠিকানা", "Email address")} className={input} />
            <input type="tel" inputMode="tel" autoComplete="tel" value={f.phone} onChange={set("phone")} placeholder={t("mobileNumber")} aria-label={t("mobileNumber")} className={input} />
            <input required type="password" minLength={6} maxLength={72} autoComplete="new-password" value={f.password} onChange={set("password")} placeholder={L("পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)", "Password (min 6 characters)")} aria-label={L("পাসওয়ার্ড (কমপক্ষে ৬ অক্ষর)", "Password (min 6 characters)")} className={input} />
            <input required type="password" minLength={6} maxLength={72} autoComplete="new-password" value={f.confirmPassword} onChange={set("confirmPassword")} placeholder={L("পাসওয়ার্ড আবার দিন", "Confirm password")} aria-label={L("পাসওয়ার্ড আবার দিন", "Confirm password")} className={input} />
            {msg && <p className="bg-red-50 text-red-600 text-sm rounded-xl p-3">{msg}</p>}
            <label className="flex items-start gap-2 text-sm cursor-pointer">
              <input required type="checkbox" checked={updateConsent} onChange={e => setUpdateConsent(e.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-purple-700" />
              <span>{L("অ্যাকাউন্ট আপডেট (OTP, অর্ডার ও ডেলিভারির খবর) পেতে ও শর্তে সম্মতি দিচ্ছি *", "I agree to receive account updates (OTP, order and delivery news) and accept the terms *")}</span>
            </label>
            <label className="flex items-start gap-2 text-sm cursor-pointer">
              <input type="checkbox" checked={marketingConsent} onChange={e => setMarketingConsent(e.target.checked)} className="mt-1 h-5 w-5 shrink-0 accent-purple-700" />
              <span>{L("আমার পছন্দ অনুযায়ী আকর্ষণীয় অফার ও বিজ্ঞাপন পেতে সম্মতি দিচ্ছি (ঐচ্ছিক)", "I consent to receive attractive offers and ads based on my preferences (optional)")}</span>
            </label>
            <button disabled={busy} className="grad text-white font-black w-full py-3 rounded-full disabled:opacity-60">{L("সাইন আপ করুন ও ওটিপি নিন", "Sign Up & Get OTP")}</button>
            <button type="button" onClick={() => {
                const n = new URLSearchParams(location.search).get("next");
                const next = n && n.startsWith("/") && !n.startsWith("//") && !n.includes("\\") ? n : "/orders";
                const app = (window as any).FirozaNative ? "&app=customer" : "";
                location.href = `${API}/api/auth/google?return_to=${encodeURIComponent(location.origin)}&next=${encodeURIComponent(next)}${app}`;
              }}
              className="w-full border-2 font-bold py-3 rounded-full flex items-center justify-center gap-3 bg-white hover:bg-slate-50">
              <svg aria-hidden="true" viewBox="0 0 48 48" className="h-5 w-5 shrink-0">
                <path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"/>
                <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>
                <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/>
                <path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/>
              </svg>
              <span>{L("Google দিয়ে সাইন আপ করুন", "Sign up with Google")}</span>
            </button>
            <p className="text-center text-sm">{t("alreadyAccount")} <Link href={loginHref} className="text-purple-700 font-bold">{t("login")}</Link></p>
          </form>
        ) : (
          <form onSubmit={verify} className="bg-white rounded-3xl shadow p-7 space-y-3 text-center">
            <p className="grid place-items-center text-purple-600"><MailCheck size={52} strokeWidth={1.4} aria-hidden="true" /></p>
            <h1 className="text-2xl font-black">{L("ওটিপি যাচাই করুন", "Verify OTP")}</h1>
            <p className="text-sm text-slate-500">{L("৬ সংখ্যার কোড, ৫ মিনিটের মধ্যে ব্যবহার করুন। কোড কপি করে এখানে paste করলেই বসে যাবে।", "6-digit code, use within 5 minutes only. Copy the code and paste it here.")}</p>
            {msg && <p className="bg-purple-50 text-purple-800 text-sm rounded-xl p-3">{msg}</p>}
            <input required inputMode="numeric" value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))} onPaste={pasteOtp(setOtp)} placeholder="------" aria-label={L("ওটিপি কোড","OTP code")} maxLength={6} autoComplete="one-time-code"
              className="w-full min-w-0 border-2 rounded-xl px-2 py-3 text-center text-2xl tracking-[0.35em] indent-[0.35em] outline-none focus:border-purple-500" />
            <button disabled={busy} className="grad text-white font-black w-full py-3 rounded-full disabled:opacity-60">{L("যাচাই করে এগিয়ে যান", "Verify & Continue")}</button>
            <p className="text-sm text-slate-500">{L("কোড পাননি?", "Didn't get the code?")}{" "}
              <button type="button" disabled={cooldown > 0 || busy} onClick={resend} className="inline-flex min-h-10 items-center px-1 text-purple-700 font-black disabled:text-slate-400">
                {cooldown > 0 ? L(`${cooldown} সেকেন্ড পর আবার পাঠান`, `Resend in ${cooldown}s`) : L("আবার ওটিপি পাঠান", "Resend OTP")}
              </button></p>
          </form>
        )}
      </Reveal>
    </div>
  );
}
